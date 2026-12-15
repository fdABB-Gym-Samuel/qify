import { describe, expect, it } from 'vitest';
import { openDb } from '../db';
import { HostTokens } from './auth';
import { SpotifyError } from './http';
import { fakeFetch, j, type Responder } from './helpers';
import { spotifyPlayer } from './player';

function setup(respond: Responder) {
	const { fetch, calls } = fakeFetch((c) => (c.url.includes('/api/token') ? j({ access_token: 'T', expires_in: 3600 }) : respond(c)));
	const db = openDb(':memory:');
	const ht = new HostTokens(db, { clientId: 'i', clientSecret: 's', redirectUri: 'r' }, fetch, () => 0);
	ht.save('h', 'H', { accessToken: 'T', refreshToken: 'R', expiresAt: 10 ** 9 });
	return { p: spotifyPlayer('h', ht, fetch), calls };
}

describe('player', () => {
	it('state maps 204 to null', async () => {
		expect(await setup(() => new Response(null, { status: 204 })).p.state()).toBeNull();
	});

	it('state maps a snapshot', async () => {
		const { p } = setup(() =>
			j({ is_playing: true, progress_ms: 5, device: { id: 'd', name: 'Spk' },
				item: { uri: 'u', duration_ms: 99, name: 'N', artists: [{ name: 'A' }], album: { images: [{ url: 'i' }] } } })
		);
		expect(await p.state()).toEqual({ isPlaying: true, deviceId: 'd', deviceName: 'Spk', trackUri: 'u', progressMs: 5, durationMs: 99, title: 'N', artists: 'A', artUrl: 'i' });
	});

	it('play sends PUT with uris and device_id', async () => {
		const { p, calls } = setup(() => new Response(null, { status: 204 }));
		await p.play('spotify:track:1', 'dev');
		const c = calls[0];
		expect(c.method).toBe('PUT');
		expect(new URL(c.url).pathname).toBe('/v1/me/player/play');
		expect(new URL(c.url).searchParams.get('device_id')).toBe('dev');
		expect(JSON.parse(c.body!)).toEqual({ uris: ['spotify:track:1'] });
		expect(c.headers.Authorization).toBe('Bearer T');
	});

	it('queue, pause, next, transfer, devices use right endpoints', async () => {
		const { p, calls } = setup((c) => (c.url.endsWith('/devices') ? j({ devices: [{ id: 'a', name: 'A', is_active: true }, { id: null, name: 'x', is_active: false }] }) : new Response(null, { status: 204 })));
		await p.queue('spotify:track:1');
		await p.pause();
		await p.resume();
		await p.next();
		await p.transfer('d');
		expect(await p.devices()).toEqual([{ id: 'a', name: 'A', active: true }]);
		expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
			'POST /v1/me/player/queue', 'PUT /v1/me/player/pause', 'PUT /v1/me/player/play',
			'POST /v1/me/player/next', 'PUT /v1/me/player', 'GET /v1/me/player/devices'
		]);
		expect(new URL(calls[0].url).searchParams.get('uri')).toBe('spotify:track:1');
		expect(JSON.parse(calls[4].body!)).toEqual({ device_ids: ['d'], play: false });
	});

	it('upcoming reads the queue uris; 204 is empty', async () => {
		const { p, calls } = setup(() => j({ currently_playing: { uri: 'c' }, queue: [{ uri: 'a' }, { uri: 'b' }] }));
		expect(await p.upcoming()).toEqual(['a', 'b']);
		expect(`${calls[0].method} ${new URL(calls[0].url).pathname}`).toBe('GET /v1/me/player/queue');
		expect(await setup(() => new Response(null, { status: 204 })).p.upcoming()).toEqual([]);
	});

	it('maps errors', async () => {
		const err = async (res: Response | Error) => {
			const { p } = setup(() => { if (res instanceof Error) throw res; return res; });
			return p.next().then(() => null, (e: SpotifyError) => e);
		};
		expect(await err(j({}, 429, { 'Retry-After': '2' }))).toMatchObject({ reason: 'rate_limited', retryAfterMs: 2000, status: 429 });
		expect(await err(j({}, 401))).toMatchObject({ reason: 'auth' });
		expect(await err(j({ error: { reason: 'PREMIUM_REQUIRED' } }, 403))).toMatchObject({ reason: 'premium_required' });
		expect(await err(j({ error: { reason: 'NO_ACTIVE_DEVICE' } }, 404))).toMatchObject({ reason: 'no_device' });
		expect(await err(new TypeError('boom'))).toMatchObject({ reason: 'network' });
	});
});
