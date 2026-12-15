import { json, type Fetch } from './http';
import type { SpotifyAppConfig } from './auth';

export interface CatalogTrack {
	uri: string;
	id: string;
	title: string;
	artists: string;
	artUrl: string | null;
	durationMs: number;
	albumId: string | null;
}
// 'playlist' is intentionally absent: in development mode only the user's own
// playlists return items (Feb 2026 migration guide), so guests cannot browse them.
export interface CatalogItem {
	kind: 'artist' | 'album';
	id: string;
	name: string;
	subtitle: string;
	artUrl: string | null;
}
export type SearchKind = 'all' | 'track' | 'artist' | 'album';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Raw = any;

const API = 'https://api.spotify.com/v1';
const art = (images: Raw[] | undefined): string | null => images?.[0]?.url ?? null;
const names = (artists: Raw[] | undefined): string => (artists ?? []).map((a) => a.name).join(', ');

function mapTrack(t: Raw, fallbackArt?: string | null, fallbackAlbumId?: string | null): CatalogTrack | null {
	if (!t || t.type !== 'track' || t.is_playable === false || !t.uri || !t.id) return null;
	return {
		uri: t.uri,
		id: t.id,
		title: t.name,
		artists: names(t.artists),
		artUrl: t.album ? art(t.album.images) : (fallbackArt ?? null),
		durationMs: t.duration_ms,
		albumId: t.album?.id ?? fallbackAlbumId ?? null
	};
}

function mapAlbum(a: Raw): CatalogItem {
	const year = a.release_date ? String(a.release_date).slice(0, 4) : '';
	const sub = [year, names(a.artists)].filter(Boolean).join(' · ');
	return { kind: 'album', id: a.id, name: a.name, subtitle: sub, artUrl: art(a.images) };
}

export function createCatalog(
	app: Pick<SpotifyAppConfig, 'clientId' | 'clientSecret'>,
	f: Fetch,
	now: () => number = Date.now,
	market = 'US'
) {
	let cached: { token: Promise<string>; expiresAt: number } | null = null;

	// The in-flight promise is cached so concurrent calls share one token request.
	function token(): Promise<string> {
		if (cached && cached.expiresAt - 60_000 > now()) return cached.token;
		const at = now();
		const p: Promise<string> = json<{ access_token: string; expires_in: number }>(
			f,
			'https://accounts.spotify.com/api/token',
			{
				method: 'POST',
				headers: {
					Authorization:
						'Basic ' + Buffer.from(`${app.clientId}:${app.clientSecret}`).toString('base64'),
					'Content-Type': 'application/x-www-form-urlencoded'
				},
				body: 'grant_type=client_credentials'
			}
		).then(
			(r) => {
				if (cached?.token === p) cached.expiresAt = at + r.expires_in * 1000;
				return r.access_token;
			},
			(e) => {
				if (cached?.token === p) cached = null;
				throw e;
			}
		);
		cached = { token: p, expiresAt: Infinity };
		return p;
	}

	async function get(path: string, params: Record<string, string> = {}): Promise<Raw> {
		const q = new URLSearchParams(params).toString();
		return json(f, `${API}${path}${q ? `?${q}` : ''}`, {
			headers: { Authorization: `Bearer ${await token()}` }
		});
	}

	return {
		async search(q: string, kind: SearchKind = 'all') {
			const type = kind === 'all' ? 'track,artist,album' : kind;
			const res = await get('/search', { q, type, limit: '10', market });
			const tracks = (res.tracks?.items ?? [])
				.map((t: Raw) => mapTrack(t))
				.filter(Boolean) as CatalogTrack[];
			const items: CatalogItem[] = [
				...(res.artists?.items ?? [])
					.filter((a: Raw) => a)
					.map((a: Raw): CatalogItem => ({
						kind: 'artist',
						id: a.id,
						name: a.name,
						subtitle: 'Artist',
						artUrl: art(a.images)
					})),
				...(res.albums?.items ?? []).filter((a: Raw) => a).map(mapAlbum)
			];
			return { tracks, items };
		},

		/** Albums and singles only: top-tracks is unavailable in development mode. */
		async artist(id: string) {
			const [a, albums] = await Promise.all([
				get(`/artists/${id}`),
				get(`/artists/${id}/albums`, { include_groups: 'album,single', limit: '50', market })
			]);
			return {
				name: a.name as string,
				artUrl: art(a.images),
				albums: (albums.items ?? []).filter((x: Raw) => x).map(mapAlbum)
			};
		},

		/** Single-track lookup; null when the track is unplayable. */
		async track(id: string): Promise<CatalogTrack | null> {
			return mapTrack(await get(`/tracks/${id}`, { market }));
		},

		async album(id: string) {
			const a = await get(`/albums/${id}`, { market });
			const cover = art(a.images);
			return {
				name: a.name as string,
				subtitle: mapAlbum(a).subtitle,
				artUrl: cover,
				tracks: (a.tracks?.items ?? [])
					.map((t: Raw) => mapTrack(t, cover, a.id))
					.filter(Boolean) as CatalogTrack[]
			};
		}
	};
}

export type Catalog = ReturnType<typeof createCatalog>;
