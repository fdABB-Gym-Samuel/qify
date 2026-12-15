import type { App } from './app';
import { SpotifyError } from './spotify/http';
import type { Catalog, SearchKind } from './spotify/catalog';
import type { AlbumPage, ArtistPage, CatalogItem, CatalogTrack, SearchResult } from '../types';

/*
 * Dev only (imported behind `dev` in hooks, so builds drop it). With QIFY_FAKE_CATALOG=1 the
 * catalog answers from a small built-in library, so Search, Artist, Album and Add work locally
 * without Spotify credentials. Querying "fail" simulates Spotify being unreachable.
 */

const LATENCY_MS = 450;

const cover = (a: string, b: string) =>
	'data:image/svg+xml,' +
	encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/></svg>`
	);
const portrait = (a: string, b: string) =>
	'data:image/svg+xml,' +
	encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><radialGradient id="g" cx=".38" cy=".32" r=".8"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></radialGradient></defs><rect width="64" height="64" fill="url(#g)"/></svg>`
	);

/** Spotify-shaped ids: 22 alphanumerics. */
const id22 = (s: string) => (s.replace(/[^A-Za-z0-9]/g, '') + '0'.repeat(22)).slice(0, 22);

interface FakeAlbum {
	id: string;
	name: string;
	year: string;
	artistId: string;
	art: string;
	tracks: [string, number][];
}

const sleep = () => new Promise((r) => setTimeout(r, LATENCY_MS));
const notFound = () => new SpotifyError('not found', 404);
const matches = (q: string, ...fields: string[]) =>
	q.split(/\s+/).every((w) => fields.some((f) => f.toLowerCase().includes(w)));

export function fakeCatalog(): Catalog {
	// Built here, not at module level, so nothing of it survives into a build.
	const ARTISTS: { id: string; name: string; art: string }[] = [
		{ id: id22('frankocean'), name: 'Frank Ocean', art: portrait('#f0c27a', '#8a4b2a') },
		{ id: id22('daftpunk'), name: 'Daft Punk', art: portrait('#e0b43a', '#4a2a0a') },
		{ id: id22('kavinsky'), name: 'Kavinsky', art: portrait('#5a86f0', '#141a4a') }
	];

	const ALBUMS: FakeAlbum[] = [
		{
			id: id22('blonde'),
			name: 'Blonde',
			year: '2016',
			artistId: ARTISTS[0].id,
			art: cover('#ece6da', '#b9ae98'),
			tracks: [
				['Nikes', 314_000],
				['Ivy', 249_000],
				['Pink + White', 184_000],
				['Be Yourself', 86_000],
				['Solo', 257_000],
				['Skyline To', 184_000],
				['Self Control', 249_000],
				['Good Guy', 66_000],
				['Nights', 307_000],
				['Solo (Reprise)', 78_000],
				['Pretty Sweet', 158_000],
				['Facebook Story', 68_000],
				['Close To You', 85_000],
				['White Ferrari', 248_000],
				['Seigfried', 334_000],
				['Godspeed', 177_000],
				['Futura Free', 564_000]
			]
		},
		{
			id: id22('channelorange'),
			name: 'channel ORANGE',
			year: '2012',
			artistId: ARTISTS[0].id,
			art: cover('#e46a2c', '#7a1e3a'),
			tracks: [
				['Thinkin Bout You', 200_000],
				['Sierra Leone', 148_000],
				['Sweet Life', 262_000],
				['Super Rich Kids', 304_000],
				['Pilot Jones', 184_000],
				['Crack Rock', 224_000],
				['Pyramids', 593_000],
				['Lost', 234_000],
				['Bad Religion', 175_000],
				['Pink Matter', 268_000],
				['Forrest Gump', 194_000]
			]
		},
		{
			id: id22('nostalgiaultra'),
			name: 'nostalgia, ULTRA.',
			year: '2011',
			artistId: ARTISTS[0].id,
			art: cover('#d8d0c0', '#6f8a7a'),
			tracks: [
				['Novacane', 302_000],
				['Swim Good', 257_000],
				['Songs For Women', 309_000]
			]
		},
		{
			id: id22('chanel'),
			name: 'Chanel',
			year: '2017',
			artistId: ARTISTS[0].id,
			art: cover('#202020', '#5a5a5a'),
			tracks: [['Chanel', 211_000]]
		},
		{
			id: id22('ram'),
			name: 'Random Access Memories',
			year: '2013',
			artistId: ARTISTS[1].id,
			art: cover('#2a2a2a', '#0a0a0a'),
			tracks: [
				['Give Life Back to Music', 274_000],
				['Instant Crush', 337_000],
				['Get Lucky', 369_000]
			]
		},
		{
			id: id22('discovery'),
			name: 'Discovery',
			year: '2001',
			artistId: ARTISTS[1].id,
			art: cover('#3a6ee0', '#e05a9a'),
			tracks: [
				['One More Time', 320_000],
				['Digital Love', 301_000],
				['Harder, Better, Faster, Stronger', 224_000]
			]
		},
		{
			id: id22('outrun'),
			name: 'OutRun',
			year: '2013',
			artistId: ARTISTS[2].id,
			art: cover('#3a6ee0', '#1a2a6a'),
			tracks: [
				['Nightcall', 258_000],
				['Odd Look', 252_000]
			]
		}
	];

	const artistOf = (a: FakeAlbum) => ARTISTS.find((x) => x.id === a.artistId)!;

	const tracksOf = (a: FakeAlbum): CatalogTrack[] =>
		a.tracks.map(([title, durationMs], i) => {
			const id = id22(`t${a.id.slice(0, 8)}${i}x${title}`);
			return {
				uri: `spotify:track:${id}`,
				id,
				title,
				artists: artistOf(a).name,
				artUrl: a.art,
				durationMs,
				albumId: a.id
			};
		});

	const albumItem = (a: FakeAlbum): CatalogItem => ({
		kind: 'album',
		id: a.id,
		name: a.name,
		subtitle: `${a.year} · ${artistOf(a).name}`,
		artUrl: a.art
	});

	const ALL_TRACKS = ALBUMS.flatMap(tracksOf);

	return {
		async search(q: string, kind: SearchKind = 'all'): Promise<SearchResult> {
			await sleep();
			const query = q.toLowerCase().trim();
			if (query === 'fail') throw new SpotifyError('unreachable', 503, 'network');
			const tracks =
				kind === 'all' || kind === 'track'
					? ALL_TRACKS.filter((t) => matches(query, t.title, t.artists)).slice(0, 10)
					: [];
			const artists: CatalogItem[] =
				kind === 'all' || kind === 'artist'
					? ARTISTS.filter((a) => matches(query, a.name)).map((a) => ({
							kind: 'artist',
							id: a.id,
							name: a.name,
							subtitle: 'Artist',
							artUrl: a.art
						}))
					: [];
			const albums =
				kind === 'all' || kind === 'album'
					? ALBUMS.filter((a) => matches(query, a.name, artistOf(a).name)).map(albumItem)
					: [];
			return { tracks, items: [...artists, ...albums].slice(0, 10) };
		},
		async artist(id: string): Promise<ArtistPage> {
			await sleep();
			const a = ARTISTS.find((x) => x.id === id);
			if (!a) throw notFound();
			return {
				name: a.name,
				artUrl: a.art,
				albums: ALBUMS.filter((x) => x.artistId === id).map(albumItem)
			};
		},
		async album(id: string): Promise<AlbumPage> {
			await sleep();
			const a = ALBUMS.find((x) => x.id === id);
			if (!a) throw notFound();
			return { name: a.name, subtitle: albumItem(a).subtitle, artUrl: a.art, tracks: tracksOf(a) };
		},
		async track(id: string): Promise<CatalogTrack | null> {
			const t = ALL_TRACKS.find((x) => x.id === id);
			if (!t) throw notFound();
			return t;
		}
	};
}

let installed = false;

/** Swaps in the fake catalog once, when QIFY_FAKE_CATALOG=1. */
export function useFakeCatalog(app: App): void {
	if (installed || process.env.QIFY_FAKE_CATALOG !== '1') return;
	installed = true;
	app.catalog = fakeCatalog();
}
