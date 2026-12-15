import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDb } from './db';
import { RoomHub } from './rooms';
import type { QueueEvent } from './queue/reducer';

let dir: string;
let path: string;
let t: number;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'qify-'));
	path = join(dir, 'q.db');
	t = 1_000_000;
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const mk = () => new RoomHub(openDb(path), () => t);
const addEv = (id: string, adderId: string, durationMs = 100_000): QueueEvent => ({
	type: 'add',
	song: {
		id,
		trackUri: `spotify:track:${id}`,
		title: id,
		artists: 'A',
		artUrl: null,
		durationMs,
		adderId,
		addedAt: t
	}
});

describe('RoomHub', () => {
	it('createRoom twice returns the same room, 4-char code', () => {
		const hub = mk();
		const a = hub.createRoom('h1', 'Host');
		const b = hub.createRoom('h1', 'Host');
		expect(b).toEqual(a);
		expect(a.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$/);
		expect(hub.findByCode(a.code)?.id).toBe(a.roomId);
		expect(hub.createRoom('h2', 'Other').roomId).not.toBe(a.roomId);
	});

	it('persists dispatch across a new hub on the same file, incl. lockedId', () => {
		const hub = mk();
		const { roomId, memberId } = hub.createRoom('h1', 'Host');
		hub.dispatch(roomId, addEv('s1', memberId));
		hub.dispatch(roomId, { type: 'lock', songId: 's1' });
		hub.update(roomId, { status: 'live', deviceId: 'dev' });
		const hub2 = mk();
		const room = hub2.get(roomId)!;
		expect(room.queue.songs['s1'].title).toBe('s1');
		expect(room.queue.lockedId).toBe('s1');
		expect(room.status).toBe('live');
		expect(room.deviceId).toBe('dev');
		expect(hub2.openRoomIds()).toEqual([roomId]);
		hub2.update(roomId, { status: 'not_started' });
		expect(hub2.openRoomIds()).toEqual([roomId]);
		hub2.update(roomId, { status: 'ended' });
		expect(hub2.openRoomIds()).toEqual([]);
	});

	it('rethrows QueueError and leaves state unchanged', () => {
		const hub = mk();
		const { roomId, memberId } = hub.createRoom('h1', 'Host');
		expect(() => hub.dispatch(roomId, { type: 'remove', memberId, songId: 'nope' })).toThrow();
		expect(hub.get(roomId)!.queue.songs).toEqual({});
	});

	it('subscribe receives views after dispatch and stops after unsubscribe', () => {
		const hub = mk();
		const { roomId, memberId } = hub.createRoom('h1', 'Host');
		const got: number[] = [];
		const off = hub.subscribe(roomId, memberId, (v) => got.push(v.later.length));
		hub.dispatch(roomId, addEv('s1', memberId));
		expect(got).toEqual([1]);
		off();
		hub.dispatch(roomId, addEv('s2', memberId));
		expect(got).toEqual([1]);
	});

	it('a throwing subscriber is dropped and does not break dispatch or other subscribers', () => {
		const hub = mk();
		const { roomId, memberId } = hub.createRoom('h1', 'Host');
		let bad = 0;
		const got: number[] = [];
		hub.subscribe(roomId, memberId, () => {
			bad++;
			throw new Error('closed');
		});
		hub.subscribe(roomId, memberId, (v) => got.push(v.later.length));
		expect(() => hub.dispatch(roomId, addEv('s1', memberId))).not.toThrow();
		expect(() => hub.dispatch(roomId, addEv('s2', memberId))).not.toThrow();
		expect(bad).toBe(1);
		expect(got).toEqual([1, 2]);
		expect(hub.get(roomId)!.queue.songs['s1']).toBeDefined();
	});

	it('personalizes view: mine, likedByMe, nextEtaMs, active members only', () => {
		const hub = mk();
		const { roomId, memberId: host } = hub.createRoom('h1', 'Host');
		hub.dispatch(roomId, { type: 'join', memberId: 'g1', name: 'Guest', isHost: false });
		hub.dispatch(roomId, { type: 'join', memberId: 'g2', name: 'Gone', isHost: false });
		hub.dispatch(roomId, { type: 'leave', memberId: 'g2' });
		hub.dispatch(roomId, addEv('s1', host, 100_000));
		hub.dispatch(roomId, { type: 'like', memberId: 'g1', songId: 's1' });
		const hv = hub.view(roomId, host);
		const gv = hub.view(roomId, 'g1');
		expect(hv.later[0].mine).toBe(true);
		expect(gv.later[0].mine).toBe(false);
		expect(hv.later[0].likedByMe).toBe(false);
		expect(gv.later[0].likedByMe).toBe(true);
		expect(hv.later[0].likeCount).toBe(1);
		expect(hv.later[0].adder).toEqual({ id: host, name: 'Host' });
		expect(hv.me).toMatchObject({ id: host, isHost: true, nextEtaMs: 0 });
		expect(gv.me.isHost).toBe(false);
		expect(gv.me.nextEtaMs).toBe(100_000);
		expect(hv.members.map((m: { name: string }) => m.name).sort()).toEqual(['Guest', 'Host']);
	});

	it('view of a foreign track has adder null; own track shows adder; remaining uses clock', () => {
		const hub = mk();
		const { roomId, memberId } = hub.createRoom('h1', 'Host');
		hub.dispatch(roomId, addEv('s1', memberId, 100_000));
		hub.update(roomId, {
			nowPlaying: {
				trackUri: 'spotify:track:x',
				title: 'X',
				artists: 'Z',
				artUrl: null,
				durationMs: 60_000,
				progressMs: 10_000,
				at: t
			}
		});
		const v = hub.view(roomId, memberId);
		expect(v.now).toMatchObject({ id: 'foreign', adder: null, likeCount: 0, locked: false, etaMs: 0, progressMs: 10_000, at: t });
		expect(v.later[0].etaMs).toBe(50_000);
		t += 20_000;
		expect(hub.view(roomId, memberId).later[0].etaMs).toBe(30_000);
		t += 100_000;
		expect(hub.view(roomId, memberId).later[0].etaMs).toBe(0);

		hub.dispatch(roomId, { type: 'lock', songId: 's1' });
		hub.dispatch(roomId, { type: 'playing', songId: 's1' });
		hub.update(roomId, {
			nowPlaying: {
				trackUri: 'spotify:track:s1',
				title: 's1',
				artists: 'A',
				artUrl: null,
				durationMs: 100_000,
				progressMs: 0,
				at: t
			}
		});
		const v2 = hub.view(roomId, memberId);
		expect(v2.now?.id).toBe('s1');
		expect(v2.now?.adder?.name).toBe('Host');
		expect(v2.upNext).toBeNull();
	});

	it('update skips the DB write for in-memory-only patches but still broadcasts', () => {
		const hub = mk();
		const { roomId, memberId } = hub.createRoom('h1', 'Host');
		const other = openDb(path);
		const stamp = () =>
			(
				other.prepare('SELECT updated_at FROM rooms WHERE id = ?').get(roomId) as {
					updated_at: number;
				}
			).updated_at;
		const got: (string | null)[] = [];
		hub.subscribe(roomId, memberId, (v) => got.push(v.engineError));
		const before = stamp();
		t += 1000;
		hub.update(roomId, { engineError: 'auth', nowPlaying: null, deviceName: 'Phone' });
		const e = hub.get(roomId)!.engine;
		hub.update(roomId, { engine: { ...e, lastProgressMs: e.lastProgressMs + 3000 } });
		expect(stamp()).toBe(before);
		expect(got).toEqual(['auth', 'auth']);
		hub.update(roomId, { engine: { ...e, lastTrackUri: 'spotify:track:x' } });
		expect(stamp()).toBe(t);
		t += 1000;
		hub.update(roomId, { status: 'live' });
		expect(stamp()).toBe(t);
	});

	it('normalizes an empty engine from the DB', () => {
		const hub = mk();
		const { roomId } = hub.createRoom('h1', 'Host');
		openDb(path).prepare("UPDATE rooms SET engine_json = '{}' WHERE id = ?").run(roomId);
		expect(mk().get(roomId)!.engine).toEqual({
			lockedAt: null,
			expectedStartAt: null,
			lastTrackUri: null,
			lastProgressMs: 0,
			lastPlayingAt: null,
			stoppedTicks: 0
		});
	});

	it('upNext is the locked song', () => {
		const hub = mk();
		const { roomId, memberId } = hub.createRoom('h1', 'Host');
		hub.dispatch(roomId, addEv('s1', memberId));
		hub.dispatch(roomId, { type: 'lock', songId: 's1' });
		const v = hub.view(roomId, memberId);
		expect(v.upNext).toMatchObject({ id: 's1', locked: true });
		expect(v.later).toEqual([]);
	});

	it('marks a song whose adder left (kept for its likers) as an orphan, even after they rejoin', () => {
		const hub = mk();
		const { roomId, memberId: host } = hub.createRoom('h1', 'Host');
		hub.dispatch(roomId, { type: 'join', memberId: 'g1', name: 'Guest', isHost: false });
		hub.dispatch(roomId, addEv('s1', 'g1'));
		hub.dispatch(roomId, addEv('s2', host));
		hub.dispatch(roomId, { type: 'like', memberId: host, songId: 's1' });
		expect(hub.view(roomId, 'g1').later.find((s) => s.id === 's1')).toMatchObject({ mine: true, orphan: false });

		hub.dispatch(roomId, { type: 'leave', memberId: 'g1' });
		hub.dispatch(roomId, { type: 'join', memberId: 'g1', name: 'Guest', isHost: false });
		hub.dispatch(roomId, addEv('s3', 'g1'));
		const later = hub.view(roomId, 'g1').later;
		expect(later.find((s) => s.id === 's1')).toMatchObject({ mine: true, orphan: true });
		expect(later.find((s) => s.id === 's3')).toMatchObject({ mine: true, orphan: false });
	});
});
