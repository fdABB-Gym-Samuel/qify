import { describe, expect, it } from 'vitest';
import { createCatalog } from './catalog';
import { fakeFetch, j } from './helpers';

const app = { clientId: 'id', clientSecret: 'sec' };
const tok = { access_token: 'APP', expires_in: 3600 };
const trk = (id: string, extra: object = {}) => ({
	type: 'track', id, uri: `spotify:track:${id}`, name: `T${id}`, duration_ms: 1000,
	artists: [{ name: 'A' }, { name: 'B' }], album: { id: 'al', images: [{ url: 'img' }] }, ...extra
});

describe('catalog', () => {
	it('search filters unplayable', async () => {
		const { fetch, calls } = fakeFetch((c) =>
			c.url.includes('/api/token')
				? j(tok)
				: j({
						tracks: {
							items: [
								trk('1'),
								trk('2', { is_playable: false }),
								trk('3', { type: 'episode' }),
								null,
								trk('4', { is_playable: true })
							]
						},
						artists: { items: [null, { id: 'ar', name: 'Art', images: [] }] },
						albums: { items: [{ id: 'al', name: 'Alb', release_date: '2020-01-01', artists: [{ name: 'A' }], images: [{ url: 'x' }] }] }
					})
		);
		const r = await createCatalog(app, fetch).search('q', 'all');
		expect(r.tracks.map((t) => t.id)).toEqual(['1', '4']);
		expect(r.tracks[0]).toMatchObject({ artists: 'A, B', artUrl: 'img', albumId: 'al', durationMs: 1000 });
		expect(r.items.map((i) => [i.kind, i.id])).toEqual([['artist', 'ar'], ['album', 'al']]);
		const s = calls.find((c) => c.url.includes('/search'))!;
		expect(new URL(s.url).searchParams.get('limit')).toBe('10');
		expect(s.headers.Authorization).toBe('Bearer APP');
	});

	it('artist returns albums+singles', async () => {
		const { fetch, calls } = fakeFetch((c) => {
			if (c.url.includes('/api/token')) return j(tok);
			if (c.url.includes('/albums')) return j({ items: [{ id: 'a1', name: 'One', artists: [{ name: 'X' }], images: [] }] });
			return j({ name: 'X', images: [{ url: 'pic' }] });
		});
		const r = await createCatalog(app, fetch).artist('ar');
		expect(r).toMatchObject({ name: 'X', artUrl: 'pic' });
		expect(r.albums[0]).toMatchObject({ kind: 'album', id: 'a1', artUrl: null });
		const al = calls.find((c) => c.url.includes('/artists/ar/albums'))!;
		expect(new URL(al.url).searchParams.get('include_groups')).toBe('album,single');
		expect(calls.some((c) => c.url.includes('top-tracks'))).toBe(false);
	});

	it('album maps tracks with album art', async () => {
		const { fetch } = fakeFetch((c) =>
			c.url.includes('/api/token')
				? j(tok)
				: j({ id: 'al', name: 'Alb', release_date: '1999', artists: [{ name: 'A' }], images: [{ url: 'cov' }],
						tracks: { items: [{ type: 'track', id: 't', uri: 'spotify:track:t', name: 'N', duration_ms: 5, artists: [{ name: 'A' }] }] } })
		);
		const r = await createCatalog(app, fetch).album('al');
		expect(r.subtitle).toBe('1999 · A');
		expect(r.tracks[0]).toMatchObject({ artUrl: 'cov', albumId: 'al' });
	});

	it('client token cached until expiry', async () => {
		let t = 0;
		const { fetch, calls } = fakeFetch((c) => (c.url.includes('/api/token') ? j(tok) : j({ name: 'X', images: [], items: [] })));
		const cat = createCatalog(app, fetch, () => t);
		await cat.artist('a');
		await cat.artist('a');
		const tokenCalls = () => calls.filter((c) => c.url.includes('/api/token')).length;
		expect(tokenCalls()).toBe(1);
		t = 3600_000;
		await cat.artist('a');
		expect(tokenCalls()).toBe(2);
	});
});

describe('catalog market', () => {
	it('passes market on search, album and artist albums', async () => {
		const { fetch, calls } = fakeFetch((c) =>
			c.url.includes('/api/token') ? j(tok) : j({ name: 'X', images: [], items: [], tracks: { items: [] } })
		);
		const cat = createCatalog(app, fetch, () => 0, 'DE');
		await cat.search('q', 'track');
		await cat.album('al');
		await cat.artist('ar');
		const api = calls.filter((c) => !c.url.includes('/api/token') && !/\/artists\/ar$/.test(c.url.split('?')[0]));
		expect(api.length).toBe(3);
		for (const c of api) expect(new URL(c.url).searchParams.get('market')).toBe('DE');
	});
});

describe('catalog.track', () => {
	it('looks up a single track with market and maps it', async () => {
		const { fetch, calls } = fakeFetch((c) => (c.url.includes('/api/token') ? j(tok) : j(trk('9'))));
		const t = await createCatalog(app, fetch, Date.now, 'DE').track('9');
		expect(t).toMatchObject({ uri: 'spotify:track:9', durationMs: 1000, artUrl: 'img', title: 'T9' });
		const c = calls.find((x) => x.url.includes('/tracks/9'))!;
		expect(new URL(c.url).searchParams.get('market')).toBe('DE');
	});
	it('returns null for unplayable tracks', async () => {
		const { fetch } = fakeFetch((c) =>
			c.url.includes('/api/token') ? j(tok) : j(trk('9', { is_playable: false }))
		);
		expect(await createCatalog(app, fetch).track('9')).toBeNull();
	});
});
