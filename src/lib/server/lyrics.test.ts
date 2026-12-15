import { describe, expect, it } from 'vitest';
import { createLyrics, parseLrc } from './lyrics';
import { fakeFetch, j } from './spotify/helpers';

const song = { title: 'Nikes', artists: 'Frank Ocean', durationMs: 314_000 };

describe('parseLrc', () => {
	it('reads timed lines in order, keeping blank ones as breaks', () => {
		expect(parseLrc('[00:12.50] Hello\n[00:05.00]First\n[01:02.3] \n[ar:Someone]\n')).toEqual([
			{ ms: 5000, text: 'First' },
			{ ms: 12500, text: 'Hello' },
			{ ms: 62300, text: '' }
		]);
	});

	it('repeats a line that has several timestamps', () => {
		expect(parseLrc('[00:01.00][00:03.00]La')).toEqual([
			{ ms: 1000, text: 'La' },
			{ ms: 3000, text: 'La' }
		]);
	});
});

describe('lyrics', () => {
	it('gets synced lyrics by title, first artist and duration', async () => {
		const { fetch, calls } = fakeFetch(() =>
			j({ instrumental: false, plainLyrics: 'Hi', syncedLyrics: '[00:01.00] Hi' })
		);
		const r = await createLyrics(fetch).get({ ...song, artists: 'Frank Ocean, André 3000' });
		expect(r).toEqual({ instrumental: false, plain: 'Hi', synced: [{ ms: 1000, text: 'Hi' }] });
		const u = new URL(calls[0].url);
		expect(u.origin + u.pathname).toBe('https://lrclib.net/api/get');
		expect(u.searchParams.get('track_name')).toBe('Nikes');
		expect(u.searchParams.get('artist_name')).toBe('Frank Ocean');
		expect(u.searchParams.get('duration')).toBe('314');
		expect(calls[0].headers['User-Agent']).toMatch(/^Qify/);
	});

	it('falls back to a search, taking a close-length match with a cleaned-up title', async () => {
		const { fetch, calls } = fakeFetch((c) =>
			c.url.includes('/api/get')
				? j({ code: 404 }, 404)
				: j([
						{ trackName: 'Help', duration: 200, instrumental: false, plainLyrics: 'wrong', syncedLyrics: null },
						{ trackName: 'Help', duration: 141, instrumental: false, plainLyrics: 'plain', syncedLyrics: null },
						{ trackName: 'Help', duration: 140, instrumental: false, plainLyrics: 'p', syncedLyrics: '[00:02.00] Help' }
					])
		);
		const r = await createLyrics(fetch).get({ title: 'Help! - Remastered 2009', artists: 'The Beatles', durationMs: 139_500 });
		expect(r?.synced).toEqual([{ ms: 2000, text: 'Help' }]);
		const q = new URL(calls[1].url).searchParams;
		expect(q.get('track_name')).toBe('Help!');
		expect(q.get('artist_name')).toBe('The Beatles');
	});

	it('returns null when nothing matches, and remembers it', async () => {
		const { fetch, calls } = fakeFetch((c) => (c.url.includes('/api/get') ? j({}, 404) : j([])));
		const lyrics = createLyrics(fetch);
		expect(await lyrics.get(song)).toBeNull();
		expect(await lyrics.get(song)).toBeNull();
		expect(calls).toHaveLength(2);
	});

	it('marks instrumentals', async () => {
		const { fetch } = fakeFetch(() => j({ instrumental: true, plainLyrics: null, syncedLyrics: null }));
		expect(await createLyrics(fetch).get(song)).toEqual({ instrumental: true, plain: null, synced: null });
	});

	it('shares one lookup between concurrent callers and caches the answer', async () => {
		const { fetch, calls } = fakeFetch(() => j({ instrumental: false, plainLyrics: 'x', syncedLyrics: null }));
		const lyrics = createLyrics(fetch);
		await Promise.all([lyrics.get(song), lyrics.get(song)]);
		await lyrics.get(song);
		expect(calls).toHaveLength(1);
	});

	it('does not remember a failure, so the next request tries again', async () => {
		let fail = true;
		const { fetch, calls } = fakeFetch(() => {
			if (fail) throw new Error('down');
			return j({ instrumental: false, plainLyrics: 'x', syncedLyrics: null });
		});
		const lyrics = createLyrics(fetch);
		await expect(lyrics.get(song)).rejects.toThrow();
		fail = false;
		expect((await lyrics.get(song))?.plain).toBe('x');
		expect(calls).toHaveLength(2);
	});
});
