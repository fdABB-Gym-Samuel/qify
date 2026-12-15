import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDb } from '../db';
import { mergedQueue } from '../queue/tags';
import type { QueueEvent } from '../queue/reducer';
import { RoomHub } from '../rooms';
import { SpotifyError } from '../spotify/http';
import type { PlaybackSnapshot, PlayerApi } from '../spotify/player';
import { AUTO_END_MS, EngineRunner } from './runner';

let dir: string;
let t: number;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'qify-engine-'));
	t = 10_000_000;
});
afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
	vi.restoreAllMocks();
});

const uri = (id: string) => `spotify:track:${id}`;
const addEv = (id: string, adderId: string, durationMs = 180_000): QueueEvent => ({
	type: 'add',
	song: {
		id,
		trackUri: uri(id),
		title: id,
		artists: 'A',
		artUrl: null,
		durationMs,
		adderId,
		addedAt: t
	}
});

function snap(trackUri: string | null, progressMs: number, isPlaying = true): PlaybackSnapshot {
	return {
		isPlaying,
		deviceId: 'dev1',
		deviceName: 'Kitchen',
		trackUri,
		progressMs,
		durationMs: 180_000,
		title: 'T',
		artists: 'Ar',
		artUrl: null
	};
}

class FakePlayer implements PlayerApi {
	calls: unknown[][] = [];
	snapshot: PlaybackSnapshot | null = null;
	fail: Partial<Record<keyof PlayerApi, Error>> = {};
	private go(name: keyof PlayerApi, ...args: unknown[]) {
		this.calls.push([name, ...args]);
		const err = this.fail[name];
		if (err) return Promise.reject(err);
		return Promise.resolve();
	}
	async state() {
		await this.go('state');
		return this.snapshot;
	}
	upcomingUris: string[] = [];
	async upcoming() {
		await this.go('upcoming');
		return this.upcomingUris;
	}
	queue = (u: string) => this.go('queue', u);
	play = (u: string, d: string | null) => this.go('play', u, d);
	resume = () => this.go('resume');
	pause = () => this.go('pause');
	next = () => this.go('next');
	devices = async () => [];
	transfer = (d: string) => this.go('transfer', d);
	actions() {
		return this.calls.filter((c) => c[0] !== 'state' && c[0] !== 'upcoming');
	}
}

class FakeTimers {
	pending: { id: number; fn: () => void; ms: number }[] = [];
	private seq = 0;
	set = (fn: () => void, ms: number) => {
		const id = ++this.seq;
		this.pending.push({ id, fn, ms });
		return id;
	};
	clear = (h: unknown) => {
		this.pending = this.pending.filter((p) => p.id !== h);
	};
	async fire() {
		const next = this.pending.shift();
		if (!next) throw new Error('no timer pending');
		next.fn();
		await flush();
	}
}

const flush = async () => {
	for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};

function setup(status: 'not_started' | 'live' = 'live') {
	const hub = new RoomHub(openDb(join(dir, 'q.db')), () => t);
	const { roomId, memberId } = hub.createRoom('h1', 'Host');
	if (status === 'live') hub.update(roomId, { status: 'live', deviceId: 'dev1' });
	else hub.update(roomId, { deviceId: 'dev1' });
	const player = new FakePlayer();
	const timers = new FakeTimers();
	const runner = new EngineRunner(
		hub,
		() => player,
		() => t,
		timers
	);
	return { hub, roomId, memberId, player, timers, runner };
}

describe('EngineRunner', () => {
	it('lockAndQueue: dispatches lock, then queues the uri', async () => {
		const { hub, roomId, memberId, player, timers, runner } = setup();
		hub.dispatch(roomId, addEv('s1', memberId));
		player.snapshot = snap(uri('x'), 160_000);
		runner.start(roomId);
		await timers.fire();
		expect(hub.get(roomId)!.queue.lockedId).toBe('s1');
		expect(player.actions()).toEqual([['queue', uri('s1')]]);
		expect(hub.get(roomId)!.engine).toMatchObject({
			lockedAt: t,
			expectedStartAt: t + 20_000
		});
		expect(timers.pending.map((p) => p.ms)).toEqual([1000]);
	});

	it('lockAndQueue: a failing queue call refunds and sets engineError', async () => {
		const { hub, roomId, memberId, player, timers, runner } = setup();
		hub.dispatch(roomId, addEv('s1', memberId));
		player.snapshot = snap(uri('x'), 160_000);
		player.fail.queue = new SpotifyError('no active device', 404, 'no_device');
		runner.start(roomId);
		await timers.fire();
		const room = hub.get(roomId)!;
		expect(room.queue.lockedId).toBeNull();
		expect(mergedQueue(room.queue)).toEqual(['s1']);
		expect(room.engineError).toBe('no_device');
		expect(timers.pending).toHaveLength(1);
	});

	it('rate_limited backs off by retryAfterMs; auth sets engineError; success clears it', async () => {
		const { hub, roomId, player, timers, runner } = setup();
		player.fail.state = new SpotifyError('rate limited', 429, 'rate_limited', 7000);
		runner.start(roomId);
		await timers.fire();
		expect(hub.get(roomId)!.engineError).toBe('rate_limited');
		expect(timers.pending.map((p) => p.ms)).toEqual([7000]);

		player.fail.state = new SpotifyError('unauthorized', 401, 'auth');
		await timers.fire();
		expect(hub.get(roomId)!.engineError).toBe('auth');

		player.fail.state = new SpotifyError('spotify 500', 500, 'http');
		await timers.fire();
		expect(hub.get(roomId)!.engineError).toBe('network');

		delete player.fail.state;
		await timers.fire();
		expect(hub.get(roomId)!.engineError).toBeNull();
		expect(timers.pending.map((p) => p.ms)).toEqual([3000]);
	});

	it('unexpected errors are logged and the room is rescheduled', async () => {
		const { roomId, player, timers, runner } = setup();
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		player.fail.state = new Error('boom');
		runner.start(roomId);
		await timers.fire();
		expect(log).toHaveBeenCalled();
		expect(timers.pending).toHaveLength(1);
	});

	it('hostCommand skip: next() when locked, otherwise lock and play the head', async () => {
		const { hub, roomId, memberId, player, runner } = setup();
		hub.dispatch(roomId, addEv('s1', memberId));
		hub.dispatch(roomId, addEv('s2', memberId));
		await runner.hostCommand(roomId, 'skip');
		expect(hub.get(roomId)!.queue.lockedId).toBe('s1');
		expect(player.actions()).toEqual([['play', uri('s1'), 'dev1']]);
		expect(hub.get(roomId)!.engine).toMatchObject({
			lockedAt: t,
			expectedStartAt: t
		});

		player.calls = [];
		await runner.hostCommand(roomId, 'skip');
		expect(player.actions()).toEqual([['next']]);
		expect(hub.get(roomId)!.queue.lockedId).toBe('s1');
	});

	it('hostCommand start: status live and lock-and-play the head', async () => {
		const { hub, roomId, memberId, player, timers, runner } = setup('not_started');
		hub.dispatch(roomId, addEv('s1', memberId));
		await runner.hostCommand(roomId, 'start');
		const room = hub.get(roomId)!;
		expect(room.status).toBe('live');
		expect(room.queue.lockedId).toBe('s1');
		expect(player.actions()).toEqual([['play', uri('s1'), 'dev1']]);
		// The runner is running for the room now: a tick sees the song start.
		player.snapshot = snap(uri('s1'), 500);
		await timers.fire();
		expect(hub.get(roomId)!.queue.playingId).toBe('s1');
	});

	it('hostCommand pause/resume/device', async () => {
		const { hub, roomId, player, runner } = setup();
		await runner.hostCommand(roomId, 'pause');
		expect(hub.get(roomId)!.status).toBe('paused');
		await runner.hostCommand(roomId, 'resume');
		expect(hub.get(roomId)!.status).toBe('live');
		await runner.hostCommand(roomId, { device: 'dev2' });
		expect(hub.get(roomId)!.deviceId).toBe('dev2');
		expect(player.actions()).toEqual([['pause'], ['resume'], ['transfer', 'dev2']]);
	});

	it('hostCommand errors set engineError and reject', async () => {
		const { hub, roomId, player, runner } = setup();
		player.fail.pause = new SpotifyError('premium', 403, 'premium_required');
		await expect(runner.hostCommand(roomId, 'pause')).rejects.toThrow();
		expect(hub.get(roomId)!.engineError).toBe('premium_required');
	});

	it('each tick updates nowPlaying, deviceId and deviceName from the snapshot', async () => {
		const { hub, roomId, memberId, player, timers, runner } = setup();
		player.snapshot = { ...snap(uri('x'), 42_000), deviceId: 'dev9' };
		runner.start(roomId);
		await timers.fire();
		const room = hub.get(roomId)!;
		expect(room.nowPlaying).toEqual({
			trackUri: uri('x'),
			title: 'T',
			artists: 'Ar',
			artUrl: null,
			durationMs: 180_000,
			progressMs: 42_000,
			at: t
		});
		expect(room.deviceId).toBe('dev9');
		expect(room.deviceName).toBe('Kitchen');
		expect(hub.view(roomId, memberId).device).toEqual({
			id: 'dev9',
			name: 'Kitchen'
		});

		player.snapshot = null;
		await timers.fire();
		expect(hub.get(roomId)!.nowPlaying).toBeNull();
		expect(hub.get(roomId)!.deviceId).toBe('dev9');
	});

	it('poke ticks now; one timer per room', async () => {
		const { hub, roomId, memberId, player, timers, runner } = setup();
		runner.start(roomId);
		runner.start(roomId);
		expect(timers.pending).toHaveLength(1);
		await timers.fire();
		expect(timers.pending.map((p) => p.ms)).toEqual([3000]);
		hub.dispatch(roomId, addEv('s1', memberId));
		runner.poke(roomId);
		expect(timers.pending.map((p) => p.ms)).toEqual([0]);
		await timers.fire();
		expect(player.actions()).toEqual([['play', uri('s1'), 'dev1']]);
		runner.stop(roomId);
		expect(timers.pending).toEqual([]);
		runner.poke(roomId);
		expect(timers.pending).toEqual([]);
	});

	it('auto-ends a room after 12 h without playback and stops', async () => {
		const { hub, roomId, timers, runner } = setup();
		runner.start(roomId);
		await timers.fire();
		t += AUTO_END_MS - 1;
		await timers.fire();
		expect(hub.get(roomId)!.status).toBe('live');
		t += 1;
		await timers.fire();
		expect(hub.get(roomId)!.status).toBe('ended');
		expect(timers.pending).toEqual([]);
	});

	it('reads Spotify\'s queue when locking and when the locked song is overdue, and keeps it if still queued', async () => {
		const { hub, roomId, memberId, player, timers, runner } = setup();
		hub.dispatch(roomId, addEv('s1', memberId));
		player.snapshot = snap(uri('x'), 160_000);
		runner.start(roomId);
		await timers.fire(); // locks s1, due in 20 s
		expect(player.calls.filter((c) => c[0] === 'upcoming')).toHaveLength(1);
		await timers.fire(); // an ordinary tick does not read it
		expect(player.calls.filter((c) => c[0] === 'upcoming')).toHaveLength(1);
		t += 20_000 + 91_000;
		player.snapshot = snap(uri('h'), 60_000); // a track the host queued in Spotify
		player.upcomingUris = [uri('s1')];
		await timers.fire();
		expect(player.calls.filter((c) => c[0] === 'upcoming')).toHaveLength(2);
		expect(hub.get(roomId)!.queue.lockedId).toBe('s1');
		expect(hub.get(roomId)!.engine.expectedStartAt).toBe(t + 120_000);
	});

	it('does not queue a second copy of a song already waiting in Spotify\'s queue', async () => {
		const { hub, roomId, memberId, player, timers, runner } = setup();
		hub.dispatch(roomId, addEv('s1', memberId));
		player.snapshot = snap(uri('x'), 160_000);
		player.upcomingUris = [uri('s1')]; // left there before s1 was refunded
		runner.start(roomId);
		await timers.fire();
		expect(hub.get(roomId)!.queue.lockedId).toBe('s1');
		expect(player.calls.filter((c) => c[0] === 'queue')).toEqual([]);
	});

	it('a not-started room goes live when the host plays music in Spotify, then queues our song', async () => {
		const { hub, roomId, memberId, player, timers, runner } = setup('not_started');
		hub.dispatch(roomId, addEv('s1', memberId));
		runner.start(roomId);
		await timers.fire(); // nothing playing yet
		expect(hub.get(roomId)!.status).toBe('not_started');
		player.snapshot = snap(uri('x'), 100_000);
		await timers.fire();
		const room = hub.get(roomId)!;
		expect(room.status).toBe('live');
		expect(room.nowPlaying?.trackUri).toBe(uri('x'));
		expect(player.actions()).toEqual([]);
		player.snapshot = snap(uri('x'), 160_000);
		await timers.fire();
		expect(player.actions()).toEqual([['queue', uri('s1')]]);
	});

	it('a not-started room never auto-ends', async () => {
		const { hub, roomId, timers, runner } = setup('not_started');
		runner.start(roomId);
		await timers.fire();
		t += AUTO_END_MS + 1;
		await timers.fire();
		expect(hub.get(roomId)!.status).toBe('not_started');
	});

	it('hostCommand start failure puts the room back to not_started and keeps watching', async () => {
		const { hub, roomId, memberId, player, timers, runner } = setup('not_started');
		hub.dispatch(roomId, addEv('s1', memberId));
		player.fail.play = new SpotifyError('no active device', 404, 'no_device');
		await expect(runner.hostCommand(roomId, 'start')).rejects.toThrow();
		const room = hub.get(roomId)!;
		expect(room.status).toBe('not_started');
		expect(room.queue.lockedId).toBeNull();
		expect(mergedQueue(room.queue)).toEqual(['s1']);
		expect(room.engineError).toBe('no_device');
		expect(timers.pending).toHaveLength(1);
	});

	it('host commands are refused in the wrong room state', async () => {
		const { hub, roomId, memberId, player, runner } = setup('not_started');
		hub.dispatch(roomId, addEv('s1', memberId));
		const refused = (cmd: 'start' | 'pause' | 'resume' | 'skip') =>
			expect(runner.hostCommand(roomId, cmd)).rejects.toMatchObject({ code: 'locked' });
		await refused('pause');
		await refused('resume');
		await refused('skip');
		expect(hub.get(roomId)!.status).toBe('not_started');
		await runner.hostCommand(roomId, 'start');
		await refused('start');
		await refused('resume');
		await runner.hostCommand(roomId, 'pause');
		await refused('pause');
		expect(player.actions()).toEqual([['play', uri('s1'), 'dev1'], ['pause']]);
	});

	it('pause when Spotify is already paused counts as paused', async () => {
		const { hub, roomId, player, runner } = setup();
		player.fail.pause = new SpotifyError('spotify 403', 403, 'http');
		await runner.hostCommand(roomId, 'pause');
		expect(hub.get(roomId)!.status).toBe('paused');
		expect(hub.get(roomId)!.engineError).toBeNull();
	});
});
