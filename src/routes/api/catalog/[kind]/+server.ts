import { json } from '@sveltejs/kit';
import { getApp } from '../../../../lib/server/app';
import { SpotifyError } from '../../../../lib/server/spotify/http';
import type { SearchKind } from '../../../../lib/server/spotify/catalog';

const err = (code: string, status: number) => json({ error: code }, { status });
const SEARCH_KINDS = ['all', 'track', 'artist', 'album'];

export const GET = async ({ params, url, locals }) => {
	const app = getApp();
	const m = locals.member;
	const room = m && app.hub.get(m.roomId);
	if (!m || !room || room.status === 'ended') return err('forbidden', 403);

	try {
		switch (params.kind) {
			case 'search': {
				const q = url.searchParams.get('q')?.trim();
				const kind = url.searchParams.get('kind') ?? 'all';
				if (!q || q.length > 200 || !SEARCH_KINDS.includes(kind)) return err('invalid', 400);
				return json(await app.catalog.search(q, kind as SearchKind));
			}
			case 'artist':
			case 'album': {
				const id = url.searchParams.get('id') ?? '';
				if (!/^[A-Za-z0-9]{1,64}$/.test(id)) return err('invalid', 400);
				return json(
					params.kind === 'artist' ? await app.catalog.artist(id) : await app.catalog.album(id)
				);
			}
		}
		return err('not_found', 404);
	} catch (e) {
		if (e instanceof SpotifyError) {
			const r = !e.reason || e.reason === 'http' ? 'network' : e.reason;
			return err(r, 502);
		}
		throw e;
	}
};
