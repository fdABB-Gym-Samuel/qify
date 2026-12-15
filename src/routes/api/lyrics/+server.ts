import { json } from '@sveltejs/kit';
import { getApp } from '../../../lib/server/app';

const err = (code: string, status: number) => json({ error: code }, { status });
const MAX_TEXT = 300;
const MAX_DURATION_MS = 6 * 60 * 60 * 1000;

/** `GET /api/lyrics?title=&artists=&durationMs=`: the song's lyrics, or `null` if there are none. */
export const GET = async ({ url, locals }) => {
	const app = getApp();
	const m = locals.member;
	const room = m && app.hub.get(m.roomId);
	if (!m || !room || room.status === 'ended') return err('forbidden', 403);

	const title = url.searchParams.get('title')?.trim() ?? '';
	const artists = url.searchParams.get('artists')?.trim() ?? '';
	const durationMs = Number(url.searchParams.get('durationMs'));
	if (
		!title ||
		!artists ||
		title.length > MAX_TEXT ||
		artists.length > MAX_TEXT ||
		!Number.isInteger(durationMs) ||
		durationMs <= 0 ||
		durationMs > MAX_DURATION_MS
	) {
		return err('invalid', 400);
	}
	let lyrics;
	try {
		lyrics = await app.lyrics.get({ title, artists, durationMs });
	} catch {
		return err('network', 502);
	}
	return json(lyrics, { headers: { 'Cache-Control': 'private, max-age=86400' } });
};
