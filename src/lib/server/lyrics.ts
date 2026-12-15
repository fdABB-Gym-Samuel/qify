import type { LyricLine, Lyrics } from '../types';
import { request, type Fetch } from './spotify/http';

const API = 'https://lrclib.net/api';
/** LRCLIB asks clients to name themselves. */
const HEADERS = { 'User-Agent': 'Qify (shared Spotify queue)' };
/** How far apart, in seconds, a search hit's length may be from the song's. */
const LENGTH_SLACK_S = 3;
const MAX_CACHED = 500;

export interface LyricsQuery {
	title: string;
	/** As Spotify joins them: "A, B". */
	artists: string;
	durationMs: number;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Raw = any;

/** `[mm:ss.xx] text` lines, sorted by time. Tags such as `[ar:…]` are skipped. */
export function parseLrc(lrc: string): LyricLine[] {
	const out: LyricLine[] = [];
	for (const raw of lrc.split(/\r?\n/)) {
		const stamps = [...raw.matchAll(/\[(\d+):(\d{1,2}(?:\.\d+)?)\]/g)];
		if (stamps.length === 0) continue;
		const text = raw.replace(/\[[^\]]*\]/g, '').trim();
		for (const m of stamps) out.push({ ms: Math.round((+m[1] * 60 + +m[2]) * 1000), text });
	}
	return out.sort((a, b) => a.ms - b.ms);
}

/** Drops what Spotify adds and lyric sites don't: " - Remastered 2009", "(feat. X)". */
const cleanTitle = (t: string) =>
	t.replace(/\s+-\s+.*$/, '').replace(/\s*[([](feat|ft|with)\.?\s[^)\]]*[)\]]/gi, '').trim() || t;

function toLyrics(r: Raw): Lyrics | null {
	const synced = r.syncedLyrics ? parseLrc(r.syncedLyrics) : [];
	const plain = typeof r.plainLyrics === 'string' && r.plainLyrics.trim() ? r.plainLyrics : null;
	if (!r.instrumental && !plain && synced.length === 0) return null;
	return { instrumental: !!r.instrumental, plain, synced: synced.length ? synced : null };
}

export function createLyrics(f: Fetch) {
	const cache = new Map<string, Promise<Lyrics | null>>();

	async function get(path: string, params: Record<string, string>): Promise<Raw | null> {
		try {
			const res = await request(f, `${API}${path}?${new URLSearchParams(params)}`, { headers: HEADERS });
			return await res.json();
		} catch (e) {
			if ((e as { status?: number }).status === 404) return null;
			throw e;
		}
	}

	async function lookup(q: LyricsQuery): Promise<Lyrics | null> {
		const artist = q.artists.split(', ')[0];
		const seconds = q.durationMs / 1000;
		const exact = await get('/get', {
			track_name: q.title,
			artist_name: artist,
			duration: String(Math.round(seconds))
		});
		const hit = exact && toLyrics(exact);
		if (hit) return hit;

		const found: Raw[] = (await get('/search', { track_name: cleanTitle(q.title), artist_name: artist })) ?? [];
		const best = found
			.filter((r) => Math.abs(r.duration - seconds) <= LENGTH_SLACK_S)
			.map((r) => ({ r, l: toLyrics(r) }))
			.filter((x) => x.l)
			.sort(
				(a, b) =>
					Number(!!b.l!.synced) - Number(!!a.l!.synced) ||
					Math.abs(a.r.duration - seconds) - Math.abs(b.r.duration - seconds)
			)[0];
		return best?.l ?? null;
	}

	return {
		/** The song's lyrics, or null if LRCLIB has none. Throws when LRCLIB can't be reached. */
		get(q: LyricsQuery): Promise<Lyrics | null> {
			const key = `${q.artists}\n${q.title}\n${Math.round(q.durationMs / 1000)}`;
			let p = cache.get(key);
			if (!p) {
				p = lookup(q);
				cache.set(key, p);
				p.catch(() => cache.delete(key));
				if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
			}
			return p;
		}
	};
}

export type LyricsSource = ReturnType<typeof createLyrics>;
