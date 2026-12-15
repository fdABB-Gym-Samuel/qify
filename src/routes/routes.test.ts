import { mergedQueue } from '../lib/server/queue/tags';
import { isRedirect } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, memberFromCookie, setApp, type App } from '../lib/server/app';
import { openDb } from '../lib/server/db';
import { loadConfig } from '../lib/server/config';
import { SESSION_COOKIE, sign } from '../lib/server/session';
import { GET as health } from './healthz/+server';
import { GET as login } from './auth/login/+server';
import { GET as callback } from './auth/callback/+server';
import { load as joinLoad, actions as joinActions } from './join/[code]/+page.server';
import { load as layoutLoad } from './r/[code]/+layout.server';
import { GET as events } from './r/[code]/events/+server';
import { GET as apiGet, POST as apiPost } from './r/[code]/api/[action]/+server';
import { GET as catalogGet } from './api/catalog/[kind]/+server';
import { GET as lyricsGet } from './api/lyrics/+server';

const cfg = loadConfig({
	ORIGIN: 'http://localhost:5173',
	SPOTIFY_CLIENT_ID: 'cid',
	SPOTIFY_CLIENT_SECRET: 'sec',
	SESSION_SECRET: 'shh'
});

const res = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const fakeFetch: typeof fetch = async (input, init) => {
	const url = String(input instanceof Request ? input.url : input);
	if (url.endsWith('/api/token')) {
		const body = String(init?.body);
		return res(
			body.includes('authorization_code')
				? { access_token: 'AT', refresh_token: 'RT', expires_in: 3600 }
				: { access_token: 'AT', expires_in: 3600 }
		);
	}
	if (url.endsWith('/v1/me')) return res({ id: 'host1', display_name: 'Hosty' });
	if (url.endsWith('/me/player/devices')) return res({ devices: [{ id: 'd1', name: 'Kitchen', is_active: true }] });
	if (url.includes('/me/player')) return new Response(null, { status: 204 });
	if (/\/v1\/tracks\/(\w+)/.test(url)) {
		const id = url.match(/\/v1\/tracks\/(\w+)/)![1];
		if (id === 'Z'.repeat(22)) return res({ error: {} }, 404);
		return res({ type: 'track', id, uri: `spotify:track:${id}`, name: 'Real Title', duration_ms: 200000, is_playable: id !== 'U'.repeat(22), artists: [{ name: 'Real' }], album: { id: 'al', images: [{ url: 'https://img/real' }] } });
	}
	if (url.includes('lrclib.net/api/get')) return res({ instrumental: false, plainLyrics: 'La la', syncedLyrics: '[00:01.00] La la' });
	if (url.includes('/v1/search')) return res({ tracks: { items: [] } });
	return res({}, 404);
};

const noTimers = { set: () => 0, clear: () => {} };
let app: App;
beforeEach(() => {
	app = createApp({ db: openDb(':memory:'), fetch: fakeFetch, now: Date.now, config: cfg, timers: noTimers });
	setApp(app);
});
afterEach(() => {
	setApp(null);
	vi.restoreAllMocks();
});

function cookies(initial: Record<string, string> = {}) {
	const jar = { ...initial };
	return {
		jar,
		get: (n: string) => jar[n],
		set: (n: string, v: string) => void (jar[n] = v),
		delete: (n: string) => void delete jar[n]
	};
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function ev(opts: {
	params?: Record<string, string>;
	url?: string;
	cookie?: string;
	body?: unknown;
	method?: string;
	form?: Record<string, string>;
	jar?: ReturnType<typeof cookies>;
}): any {
	const jar = opts.jar ?? cookies(opts.cookie ? { [SESSION_COOKIE]: opts.cookie } : {});
	const init: RequestInit = { method: opts.method ?? 'GET' };
	if (opts.body !== undefined) init.body = JSON.stringify(opts.body);
	if (opts.form) init.body = new URLSearchParams(opts.form);
	return {
		params: opts.params ?? {},
		url: new URL(opts.url ?? 'http://localhost:5173/'),
		request: new Request(opts.url ?? 'http://localhost:5173/', init),
		cookies: jar,
		locals: { member: memberFromCookie(app, jar.get(SESSION_COOKIE)) }
	};
}

async function redirectOf(fn: () => unknown): Promise<{ status: number; location: string }> {
	try {
		await fn();
	} catch (e) {
		if (isRedirect(e)) return e;
		throw e;
	}
	throw new Error('expected redirect');
}

const tid = (c = "a") => `spotify:track:${c.repeat(22)}`;

function newRoom() {
	const r = app.hub.createRoom('host1', 'Hosty');
	return { ...r, cookie: sign(r.roomId, r.memberId, cfg.sessionSecret) };
}
async function guestJoin(code: string, name = 'Guest', cookie?: string) {
	const jar = cookies(cookie ? { [SESSION_COOKIE]: cookie } : {});
	const r = await redirectOf(() =>
		(joinActions.default as any)(ev({ params: { code }, form: { name }, method: 'POST', jar }))
	);
	return { jar, cookie: jar.get(SESSION_COOKIE)!, location: r.location };
}
const post = (code: string, action: string, cookie: string, body: unknown = {}) =>
	(apiPost as any)(ev({ params: { code, action }, cookie, body, method: 'POST' })) as Promise<Response>;

describe('routes', () => {
	it('healthz', async () => {
		const r = (health as any)();
		expect(r.status).toBe(200);
		expect(await r.text()).toBe('ok');
	});

	it('r/* without a valid cookie redirects to join; ended room goes to /?gone=1', async () => {
		const { code, cookie, roomId } = newRoom();
		const none = await redirectOf(() => (layoutLoad as any)(ev({ params: { code } })));
		expect(none).toMatchObject({ status: 302, location: `/join/${code}` });
		const bad = await redirectOf(() => (layoutLoad as any)(ev({ params: { code }, cookie: cookie.slice(0, -2) + 'xx' })));
		expect(bad.location).toBe(`/join/${code}`);
		expect((layoutLoad as any)(ev({ params: { code }, cookie }))).toMatchObject({ code, isHost: true });
		app.hub.update(roomId, { status: 'ended' });
		const gone = await redirectOf(() => (layoutLoad as any)(ev({ params: { code }, cookie })));
		expect(gone).toMatchObject({ status: 302, location: '/?gone=1' });
		const unknown = await redirectOf(() => (layoutLoad as any)(ev({ params: { code: 'ZZZZ' } })));
		expect(unknown.location).toBe('/?gone=1');
		await redirectOf(() => (joinLoad as any)(ev({ params: { code } })));
	});

	it('join validates name, then add and cross-member remove is forbidden', async () => {
		const { code, cookie } = newRoom();
		const r = await (joinActions.default as any)(ev({ params: { code }, form: { name: '  ' }, method: 'POST' }));
		expect(r.status).toBe(400);
		const g = await guestJoin(code, ' Bob ');
		expect(g.location).toBe(`/r/${code}/queue`);
		const added = await post(code, 'add', cookie, { uri: tid() });
		expect(added.status).toBe(200);
		const { songId } = await added.json();
		expect(Object.keys(app.hub.findByCode(code)!.queue.songs)).toEqual([songId]);
		const rm = await post(code, 'remove', g.cookie, { songId });
		expect(rm.status).toBe(403);
		expect(await rm.json()).toEqual({ error: 'forbidden' });
		expect((await post(code, 'remove', cookie, { songId })).status).toBe(204);
	});

	it('pass lets the next song go first; only the adder may, and not with nothing behind', async () => {
		const { code, cookie } = newRoom();
		const g = await guestJoin(code, 'Bob');
		const mine = (await (await post(code, 'add', cookie, { uri: tid('a') })).json()).songId;
		const theirs = (await (await post(code, 'add', g.cookie, { uri: tid('b') })).json()).songId;
		expect((await post(code, 'pass', g.cookie, { songId: mine })).status).toBe(403);
		expect((await post(code, 'pass', g.cookie, { songId: theirs })).status).toBe(400);
		expect((await post(code, 'pass', cookie, {})).status).toBe(400);
		expect((await post(code, 'pass', cookie, { songId: mine })).status).toBe(204);
		expect(mergedQueue(app.hub.findByCode(code)!.queue)).toEqual([theirs, mine]);
	});

	it('add trusts only the uri: spoofed fields are ignored, bad uris and unplayable tracks rejected', async () => {
		const { code, cookie, roomId } = newRoom();
		const spoof = { uri: tid(), title: 'Evil', durationMs: 1, artUrl: 'javascript:x', artists: 'X' };
		const added = await post(code, 'add', cookie, spoof);
		expect(added.status).toBe(200);
		const s = Object.values(app.hub.get(roomId)!.queue.songs)[0];
		expect(await added.json()).toEqual({ songId: s.id });
		expect(s).toMatchObject({ title: 'Real Title', durationMs: 200000, artists: 'Real', artUrl: 'https://img/real', trackUri: tid() });
		for (const body of [{}, { uri: 'spotify:album:' + 'a'.repeat(22) }, { uri: 'spotify:track:short' }, { track: { uri: tid() } }])
			expect((await post(code, 'add', cookie, body)).status).toBe(400);
		for (const c of ['U', 'Z']) {
			const r = await post(code, 'add', cookie, { uri: tid(c) });
			expect(r.status).toBe(400);
			expect(await r.json()).toEqual({ error: 'invalid' });
		}
		expect(Object.keys(app.hub.get(roomId)!.queue.songs)).toHaveLength(1);
	});

	it('a cookie for room A gets no access to room B', async () => {
		const a = newRoom();
		app.hub.createRoom('host2', 'Other');
		const b = app.db.prepare("SELECT code FROM rooms WHERE host_spotify_id = 'host2'").get() as { code: string };
		const r = await redirectOf(() => (layoutLoad as any)(ev({ params: { code: b.code }, cookie: a.cookie })));
		expect(r.location).toBe(`/join/${b.code}`);
		const p = await redirectOf(() => post(b.code, 'add', a.cookie, { uri: tid() }));
		expect(p.location).toBe(`/join/${b.code}`);
		const e = await redirectOf(() => (events as any)(ev({ params: { code: b.code }, cookie: a.cookie })));
		expect(e.location).toBe(`/join/${b.code}`);
	});

	it('kick and host commands by a non-host are 403', async () => {
		const { code } = newRoom();
		const g = await guestJoin(code);
		for (const a of ['kick', 'start', 'end', 'devices']) expect((await post(code, a, g.cookie, { memberId: 'x' })).status).toBe(403);
	});

	it('host kick, start, devices, end', async () => {
		const { code, cookie, roomId } = newRoom();
		app.tokens.save('host1', 'Hosty', { accessToken: 'AT', refreshToken: 'RT', expiresAt: Date.now() + 3_600_000 });
		const g = await guestJoin(code);
		const gid = g.cookie.split('.')[1];
		expect((await post(code, 'kick', cookie, { memberId: gid })).status).toBe(204);
		expect(app.hub.get(roomId)!.queue.members[gid].active).toBe(false);
		const after = await redirectOf(() => post(code, 'add', g.cookie, { uri: tid() }));
		expect(after.location).toBe(`/join/${code}`);
		await redirectOf(() => (layoutLoad as any)(ev({ params: { code }, cookie: g.cookie })));
		expect((await guestJoin(code, 'Back', g.cookie)).cookie).toBe(g.cookie);
		expect((await post(code, 'add', g.cookie, { uri: tid() })).status).toBe(200);
		expect((await post(code, 'start', cookie)).status).toBe(204);
		expect(app.hub.get(roomId)!.status).toBe('live');
		const d = await (apiGet as any)(ev({ params: { code, action: 'devices' }, cookie }));
		expect(await d.json()).toEqual([{ id: 'd1', name: 'Kitchen', active: true }]);
		expect((await post(code, 'end', cookie)).status).toBe(204);
		expect(app.hub.get(roomId)!.status).toBe('ended');
	});

	it('host command failure maps SpotifyError.reason to 502', async () => {
		const f: typeof fetch = async (input, init) => {
			const url = String(input);
			if (url.includes('/me/player') && init?.method === 'PUT' && !url.includes('/devices'))
				return res({ error: { reason: 'NO_ACTIVE_DEVICE' } }, 404);
			return fakeFetch(input, init);
		};
		app = createApp({ db: openDb(':memory:'), fetch: f, now: Date.now, config: cfg, timers: noTimers });
		setApp(app);
		const { code, cookie } = newRoom();
		app.tokens.save('host1', 'Hosty', { accessToken: 'AT', refreshToken: 'RT', expiresAt: Date.now() + 3_600_000 });
		await post(code, 'add', cookie, { uri: tid() });
		const r = await post(code, 'start', cookie);
		expect(r.status).toBe(502);
		expect(await r.json()).toEqual({ error: 'no_device' });
	});

	it('host commands in the wrong room state are 409', async () => {
		const { code, cookie, roomId } = newRoom();
		app.tokens.save('host1', 'Hosty', { accessToken: 'AT', refreshToken: 'RT', expiresAt: Date.now() + 3_600_000 });
		const r = await post(code, 'resume', cookie);
		expect(r.status).toBe(409);
		expect(await r.json()).toEqual({ error: 'locked' });
		expect(app.hub.get(roomId)!.status).toBe('not_started');
		expect((await post(code, 'start', cookie)).status).toBe(204);
		expect((await post(code, 'start', cookie)).status).toBe(409);
	});

	it('leave then join with the same cookie keeps memberId and committed', async () => {
		const { code, roomId } = newRoom();
		const g = await guestJoin(code);
		const gid = g.cookie.split('.')[1];
		app.hub.dispatch(roomId, { type: 'idle' });
		const before = app.hub.get(roomId)!.queue.members[gid].committed;
		expect((await post(code, 'leave', g.cookie)).status).toBe(204);
		expect(app.hub.get(roomId)!.queue.members[gid].active).toBe(false);
		const again = await guestJoin(code, 'Guest2', g.cookie);
		expect(again.cookie).toBe(g.cookie);
		const m = app.hub.get(roomId)!.queue.members[gid];
		expect(m).toMatchObject({ active: true, committed: before, name: 'Guest2' });
	});

	it('events stream starts with event: room', async () => {
		const { code, cookie } = newRoom();
		const r: Response = (events as any)(ev({ params: { code }, cookie }));
		expect(r.headers.get('content-type')).toBe('text/event-stream');
		const reader = r.body!.getReader();
		const first = new TextDecoder().decode((await reader.read()).value);
		expect(first.startsWith('event: room\ndata: ')).toBe(true);
		app.hub.dispatch(app.hub.findByCode(code)!.id, { type: 'idle' });
		await reader.cancel();
	});

	it('catalog requires a member', async () => {
		const { cookie } = newRoom();
		const denied = await (catalogGet as any)(ev({ params: { kind: 'search' }, url: 'http://x/api/catalog/search?q=a' }));
		expect(denied.status).toBe(403);
		const ok = await (catalogGet as any)(ev({ params: { kind: 'search' }, url: 'http://x/api/catalog/search?q=a', cookie }));
		expect(ok.status).toBe(200);
		const bad = await (catalogGet as any)(ev({ params: { kind: 'album' }, url: 'http://x/?id=../x', cookie }));
		expect(bad.status).toBe(400);
	});

	it('lyrics requires a member and a well-formed song', async () => {
		const { cookie } = newRoom();
		const url = 'http://x/api/lyrics?title=Song&artists=Real&durationMs=200000';
		expect((await (lyricsGet as any)(ev({ url }))).status).toBe(403);
		const ok = await (lyricsGet as any)(ev({ url, cookie }));
		expect(ok.status).toBe(200);
		expect(await ok.json()).toEqual({ instrumental: false, plain: 'La la', synced: [{ ms: 1000, text: 'La la' }] });
		const bad = await (lyricsGet as any)(ev({ url: 'http://x/api/lyrics?title=Song&artists=Real&durationMs=abc', cookie }));
		expect(bad.status).toBe(400);
	});

	it('login redirects to Spotify with state cookie; callback creates room and sets cookie', async () => {
		const jar = cookies();
		const l = await redirectOf(() => (login as any)(ev({ jar })));
		expect(l.location).toContain('https://accounts.spotify.com/authorize');
		const state = jar.get('qify_oauth_state')!;
		expect(new URL(l.location).searchParams.get('state')).toBe(state);

		const bad = await redirectOf(() =>
			(callback as any)(ev({ jar: cookies({ qify_oauth_state: 'other' }), url: `http://x/auth/callback?code=c&state=${state}` }))
		);
		expect(bad.location).toBe('/?error=auth');

		const started = vi.spyOn(app.runner, 'start');
		const cb = await redirectOf(() => (callback as any)(ev({ jar, url: `http://x/auth/callback?code=c&state=${state}` })));
		const room = app.db.prepare('SELECT code, host_spotify_id FROM rooms').get() as any;
		expect(room.host_spotify_id).toBe('host1');
		expect(cb).toMatchObject({ status: 302, location: `/r/${room.code}/queue` });
		expect(jar.get(SESSION_COOKIE)).toBeTruthy();
		expect(memberFromCookie(app, jar.get(SESSION_COOKIE))).not.toBeNull();
		expect(app.db.prepare('SELECT refresh_token FROM hosts').get()).toEqual({ refresh_token: 'RT' });
		// The engine watches the new room at once (it only goes live when music plays).
		expect(started).toHaveBeenCalledOnce();
	});
});
