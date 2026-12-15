import type { LyricLine, Lyrics } from '../types';
import { ApiError } from './api';

/** Lyrics per song, kept for the session: a song is often looked at again. */
const cache = new Map<string, Lyrics | null>();

/** `GET /api/lyrics`. Resolves null when there are none; throws `ApiError` otherwise. */
export async function getLyrics(
	song: { title: string; artists: string; durationMs: number },
	signal?: AbortSignal
): Promise<Lyrics | null> {
	const url = `/api/lyrics?${new URLSearchParams({
		title: song.title,
		artists: song.artists,
		durationMs: String(song.durationMs)
	})}`;
	if (cache.has(url)) return cache.get(url)!;
	let res: Response;
	try {
		res = await fetch(url, { signal });
	} catch (e) {
		if (signal?.aborted) throw e;
		throw new ApiError('network');
	}
	if (!res.ok) throw new ApiError('network');
	const data = (await res.json()) as Lyrics | null;
	cache.set(url, data);
	return data;
}

/** Index of the line being sung at `ms` (the last one that has started), or -1 before the first. */
export function lineAt(lines: LyricLine[], ms: number): number {
	let lo = 0;
	let hi = lines.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (lines[mid].ms <= ms) lo = mid + 1;
		else hi = mid;
	}
	return lo - 1;
}
