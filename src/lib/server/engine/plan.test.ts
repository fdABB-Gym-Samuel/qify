import { describe, expect, it } from 'vitest';
import { apply, type QueueEvent } from '../queue/reducer';
import { emptyQueue, type QueueState } from '../queue/types';
import type { PlaybackSnapshot } from '../spotify/player';
import {
	initialEngine,
	LOCK_AT_MS,
	LOST_AFTER_MS,
	lostCheckDue,
	nextDelayMs,
	planTick,
	type EngineState
} from './plan';

const NOW = 10_000_000;
const H = 'host';

function add(id: string, durationMs = 180_000, uri = `spotify:track:${id}`): QueueEvent {
	return {
		type: 'add',
		song: {
			id,
			trackUri: uri,
			title: id,
			artists: 'A',
			artUrl: null,
			durationMs,
			adderId: H,
			addedAt: 0
		}
	};
}
const run = (st: QueueState, ...evs: QueueEvent[]) => evs.reduce(apply, st);
const base = () => run(emptyQueue(), { type: 'join', memberId: H, name: 'Host', isHost: true });
const uri = (id: string) => `spotify:track:${id}`;

function snap(
	trackUri: string | null,
	progressMs: number,
	durationMs = 180_000,
	isPlaying = true
): PlaybackSnapshot {
	return {
		isPlaying,
		deviceId: 'dev',
		deviceName: 'Phone',
		trackUri,
		progressMs,
		durationMs,
		title: 't',
		artists: 'a',
		artUrl: null
	};
}
const eng = (p: Partial<EngineState> = {}): EngineState => ({
	...initialEngine(),
	...p
});

function plan(
	queue: QueueState,
	playback: PlaybackSnapshot | null,
	engine: EngineState = eng(),
	status: 'not_started' | 'live' | 'paused' | 'ended' = 'live',
	now = NOW
) {
	return planTick({ status, queue, engine, playback, deviceId: 'dev', now });
}

describe('planTick', () => {
	it('not_started goes live when Spotify starts playing, without touching playback', () => {
		const q = run(base(), add('s1'));
		// Even with the head song due: going live is all this tick does.
		const r = plan(q, snap(uri('x'), 170_000), eng(), 'not_started');
		expect(r.actions).toEqual([{ type: 'setStatus', status: 'live' }]);
		expect(r.engine.lastTrackUri).toBe(uri('x'));
	});

	it('not_started stays put while nothing plays', () => {
		const q = run(base(), add('s1'));
		expect(plan(q, null, eng(), 'not_started').actions).toEqual([]);
		const paused = { ...snap(uri('x'), 60_000), isPlaying: false };
		expect(plan(q, paused, eng(), 'not_started').actions).toEqual([]);
		expect(plan(q, null, eng({ stoppedTicks: 5 }), 'not_started').actions).toEqual([]);
	});

	it('locks head at ≤30s remaining', () => {
		const q = run(base(), add('s1'));
		const e = eng({ lastTrackUri: uri('x'), lastProgressMs: 140_000 });
		expect(plan(q, snap(uri('x'), 180_000 - 31_000), e).actions).toEqual([]);
		const r = plan(q, snap(uri('x'), 180_000 - LOCK_AT_MS), e);
		expect(r.actions).toEqual([{ type: 'lockAndQueue', songId: 's1' }]);
		expect(r.engine.lockedAt).toBe(NOW);
		expect(r.engine.expectedStartAt).toBe(NOW + 30_000);
	});

	it('short track locks immediately; a 40-minute track does not', () => {
		const q = run(base(), add('s1'));
		const e = eng({ lastTrackUri: uri('x') });
		expect(plan(q, snap(uri('x'), 0, 20_000), e).actions).toEqual([
			{ type: 'lockAndQueue', songId: 's1' }
		]);
		expect(plan(q, snap(uri('x'), 0, 40 * 60_000), e).actions).toEqual([]);
	});

	it('already locked → no second lock', () => {
		const q = run(base(), add('s1'), add('s2'), { type: 'lock', songId: 's1' });
		const e = eng({
			lastTrackUri: uri('x'),
			lockedAt: NOW - 5000,
			expectedStartAt: NOW + 20_000
		});
		expect(plan(q, snap(uri('x'), 170_000), e).actions).toEqual([]);
	});

	it('locked uri starts → dispatch playing', () => {
		const q = run(base(), add('s1'), { type: 'lock', songId: 's1' });
		const e = eng({
			lastTrackUri: uri('x'),
			lockedAt: NOW - 30_000,
			expectedStartAt: NOW
		});
		const r = plan(q, snap(uri('s1'), 1000), e);
		expect(r.actions).toEqual([{ type: 'dispatch', event: { type: 'playing', songId: 's1' } }]);
		expect(r.engine.lockedAt).toBeNull();
		expect(r.engine.expectedStartAt).toBeNull();
		expect(r.engine.lastTrackUri).toBe(uri('s1'));
	});

	it('playing a short locked song locks the next head in the same tick', () => {
		const q = run(base(), add('s1', 20_000), add('s2'), {
			type: 'lock',
			songId: 's1'
		});
		const e = eng({
			lastTrackUri: uri('x'),
			lockedAt: NOW - 30_000,
			expectedStartAt: NOW
		});
		expect(plan(q, snap(uri('s1'), 0, 20_000), e).actions).toEqual([
			{ type: 'dispatch', event: { type: 'playing', songId: 's1' } },
			{ type: 'lockAndQueue', songId: 's2' }
		]);
	});

	it('same uri twice: a restart counts, normal progress does not', () => {
		const U = uri('same');
		let q = run(base(), add('a', 180_000, U), add('b', 180_000, U));
		q = run(q, { type: 'lock', songId: 'a' }, { type: 'playing', songId: 'a' });
		q = run(q, { type: 'lock', songId: 'b' });
		const e = eng({
			lastTrackUri: U,
			lastProgressMs: 175_000,
			lockedAt: NOW - 30_000,
			expectedStartAt: NOW
		});
		expect(plan(q, snap(U, 2000), e).actions).toEqual([
			{ type: 'dispatch', event: { type: 'playing', songId: 'b' } }
		]);
		expect(plan(q, snap(U, 178_000), e).actions).toEqual([]);
	});

	it('foreign track → dispatch foreign once', () => {
		let q = run(
			base(),
			add('s1'),
			{ type: 'lock', songId: 's1' },
			{ type: 'playing', songId: 's1' }
		);
		q = run(q, add('s2'));
		const e = eng({ lastTrackUri: uri('s1'), lastProgressMs: 179_000 });
		const r1 = plan(q, snap(uri('x'), 1000), e);
		expect(r1.actions).toEqual([{ type: 'dispatch', event: { type: 'foreign' } }]);
		const q2 = apply(q, { type: 'foreign' });
		expect(plan(q2, snap(uri('x'), 4000), r1.engine).actions).toEqual([]);
	});

	it('seeking back in our playing song is not a change', () => {
		const q = run(
			base(),
			add('s1'),
			{ type: 'lock', songId: 's1' },
			{ type: 'playing', songId: 's1' }
		);
		const e = eng({ lastTrackUri: uri('s1'), lastProgressMs: 100_000 });
		expect(plan(q, snap(uri('s1'), 10_000), e).actions).toEqual([]);
	});

	it('stopped (second poll in a row) with queue → lockAndPlay on deviceId', () => {
		const q = run(base(), add('s1'));
		const e = eng({ lastTrackUri: uri('x'), lastProgressMs: 179_000, stoppedTicks: 1 });
		const want = [{ type: 'lockAndPlay', songId: 's1', deviceId: 'dev' }];
		const r = plan(q, null, e);
		expect(r.actions).toEqual(want);
		expect(r.engine).toMatchObject({
			lockedAt: NOW,
			expectedStartAt: NOW,
			lastTrackUri: null
		});
		expect(plan(q, snap(uri('x'), 0, 180_000, false), e).actions).toEqual(want);
		expect(plan(q, snap(null, 0, 0, false), e).actions).toEqual(want);
	});

	it('stopped with a locked song plays it, but not again within the retry window', () => {
		const q = run(base(), add('s1'), { type: 'lock', songId: 's1' });
		const stopped = snap(uri('x'), 0, 180_000, false);
		const old = eng({ lockedAt: NOW - 40_000, expectedStartAt: NOW - 10_000, stoppedTicks: 1 });
		expect(plan(q, stopped, old).actions).toEqual([
			{ type: 'lockAndPlay', songId: 's1', deviceId: 'dev' }
		]);
		const recent = eng({ lockedAt: NOW - 2000, expectedStartAt: NOW - 2000, stoppedTicks: 1 });
		expect(plan(q, stopped, recent).actions).toEqual([]);
	});

	it('paused mid-track → paused; playing again → live; nothing locks while paused', () => {
		const q = run(base(), add('s1'));
		const e = eng({ lastTrackUri: uri('x'), lastProgressMs: 50_000 });
		expect(plan(q, snap(uri('x'), 50_000, 180_000, false), e).actions).toEqual([
			{ type: 'setStatus', status: 'paused' }
		]);
		expect(plan(q, snap(uri('x'), 170_000, 180_000, false), e, 'paused').actions).toEqual([]);
		expect(plan(q, null, e, 'paused').actions).toEqual([]);
		expect(plan(q, snap(uri('x'), 50_000), e, 'paused').actions).toEqual([
			{ type: 'setStatus', status: 'live' }
		]);
	});

	it('resuming with a locked song restarts the lost window', () => {
		const q = run(base(), add('s1'), { type: 'lock', songId: 's1' });
		const e = eng({
			lastTrackUri: uri('x'),
			lockedAt: NOW - 600_000,
			expectedStartAt: NOW - 580_000
		});
		const r = plan(q, snap(uri('x'), 170_000), e, 'paused');
		expect(r.actions).toEqual([{ type: 'setStatus', status: 'live' }]);
		expect(r.engine.expectedStartAt).toBe(NOW + 10_000);
	});

	it('idle: queue empty and our song finished, or a foreign track plays', () => {
		const q = run(
			base(),
			add('s1'),
			{ type: 'lock', songId: 's1' },
			{ type: 'playing', songId: 's1' }
		);
		const e = eng({ lastTrackUri: uri('s1'), lastProgressMs: 179_000 });
		const idle = { type: 'dispatch', event: { type: 'idle' } };
		expect(plan(q, snap(uri('s1'), 0, 180_000, false), e).actions).toEqual([idle]);
		expect(plan(q, snap(uri('x'), 1000), e).actions).toEqual([
			{ type: 'dispatch', event: { type: 'foreign' } },
			idle
		]);
		// Still playing our song: not idle.
		expect(plan(q, snap(uri('s1'), 100_000), { ...e, lastProgressMs: 97_000 }).actions).toEqual([]);
		// Once V caught up, idle is not repeated.
		const after = apply(apply(q, { type: 'foreign' }), { type: 'idle' });
		expect(plan(after, snap(uri('x'), 4000), eng({ lastTrackUri: uri('x') })).actions).toEqual([]);
	});

	it('lost: a locked song not started by expectedStartAt + LOST_AFTER_MS → refundLost', () => {
		const q = run(base(), add('s1'), { type: 'lock', songId: 's1' });
		const T = NOW - LOST_AFTER_MS;
		const e = eng({ lastTrackUri: uri('x'), lockedAt: T - 30_000 });
		expect(plan(q, snap(uri('x'), 60_000), { ...e, expectedStartAt: T + 1000 }).actions).toEqual(
			[]
		);
		const r = plan(q, snap(uri('x'), 60_000), {
			...e,
			expectedStartAt: T - 1000
		});
		expect(r.actions).toEqual([{ type: 'dispatch', event: { type: 'refundLost', songId: 's1' } }]);
		expect(r.engine.lockedAt).toBeNull();
	});

	it('a single not-playing poll does nothing; the second in a row auto-starts', () => {
		const q = run(base(), add('s1'));
		const e = eng({ lastTrackUri: uri('x'), lastProgressMs: 100_000 });
		const r1 = plan(q, null, e);
		expect(r1.actions).toEqual([]);
		expect(r1.engine.stoppedTicks).toBe(1);
		expect(plan(q, null, r1.engine).actions).toEqual([
			{ type: 'lockAndPlay', songId: 's1', deviceId: 'dev' }
		]);
		// Playing again resets the count.
		expect(plan(q, snap(uri('x'), 103_000), r1.engine).engine.stoppedTicks).toBe(0);
	});

	it('a track stopped within the last 3 s is nothing playing, not a pause', () => {
		const q = run(base(), add('s1'));
		const e = eng({ lastTrackUri: uri('x'), lastProgressMs: 179_000, stoppedTicks: 1 });
		expect(plan(q, snap(uri('x'), 179_600, 180_000, false), e).actions).toEqual([
			{ type: 'lockAndPlay', songId: 's1', deviceId: 'dev' }
		]);
		expect(plan(q, snap(uri('x'), 176_000, 180_000, false), e).actions).toEqual([
			{ type: 'setStatus', status: 'paused' }
		]);
	});

	it('a track playing before the locked song is due pushes the deadline to its end', () => {
		const q = run(base(), add('s1'), { type: 'lock', songId: 's1' });
		const e = eng({
			lastTrackUri: uri('x'),
			lastProgressMs: 160_000,
			lockedAt: NOW - 10_000,
			expectedStartAt: NOW + 20_000
		});
		// Host plays a 5-minute track over ours: the locked song now follows it.
		const r = plan(q, snap(uri('f'), 0, 300_000), e);
		expect(r.engine.expectedStartAt).toBe(NOW + 300_000);
		// Host seeks back: same.
		expect(plan(q, snap(uri('x'), 20_000), e).engine.expectedStartAt).toBe(NOW + 160_000);
		// A track that starts once our song is already due does not push it.
		const due = { ...e, expectedStartAt: NOW - 1000 };
		expect(plan(q, snap(uri('a2'), 1000), due).engine.expectedStartAt).toBe(NOW - 1000);
	});

	it('lost check: a locked song still in Spotify\'s queue waits for the current track', () => {
		const q = run(base(), add('s1'), { type: 'lock', songId: 's1' });
		const e = eng({
			lastTrackUri: uri('h'),
			lastProgressMs: 60_000,
			lockedAt: NOW - 200_000,
			expectedStartAt: NOW - LOST_AFTER_MS - 1000
		});
		expect(lostCheckDue('live', q, e, NOW)).toBe(true);
		expect(lostCheckDue('live', q, { ...e, expectedStartAt: NOW - 1000 }, NOW)).toBe(false);
		expect(lostCheckDue('paused', q, e, NOW)).toBe(false);
		const r = planTick({
			status: 'live',
			queue: q,
			engine: e,
			playback: snap(uri('h'), 63_000),
			deviceId: 'dev',
			now: NOW,
			upcoming: [uri('h2'), uri('s1')]
		});
		expect(r.actions).toEqual([]);
		expect(r.engine.expectedStartAt).toBe(NOW + 117_000);
		const lost = planTick({
			status: 'live',
			queue: q,
			engine: e,
			playback: snap(uri('h'), 63_000),
			deviceId: 'dev',
			now: NOW,
			upcoming: [uri('h2')]
		});
		expect(lost.actions).toEqual([
			{ type: 'dispatch', event: { type: 'refundLost', songId: 's1' } }
		]);
	});

	it('a stray copy of the just-played song while another is locked is foreign', () => {
		let q = run(base(), add('b'), add('c'));
		q = run(q, { type: 'lock', songId: 'b' }, { type: 'playing', songId: 'b' });
		q = run(q, { type: 'lock', songId: 'c' });
		const e = eng({
			lastTrackUri: uri('b'),
			lastProgressMs: 179_000,
			lockedAt: NOW - 30_000,
			expectedStartAt: NOW
		});
		const r = plan(q, snap(uri('b'), 1000), e);
		expect(r.actions).toEqual([
			{ type: 'dispatch', event: { type: 'foreign' } },
			{ type: 'skip' }
		]);
		// Seeking back within it is not a restart.
		expect(plan(q, snap(uri('b'), 60_000), e).actions).toEqual([]);
	});

	it('tracks lastPlayingAt while Spotify plays', () => {
		const q = base();
		expect(plan(q, null, eng()).engine.lastPlayingAt).toBe(NOW);
		const e = eng({ lastPlayingAt: NOW - 3_600_000 });
		expect(plan(q, null, e).engine.lastPlayingAt).toBe(NOW - 3_600_000);
		expect(plan(q, snap(uri('x'), 1000), e).engine.lastPlayingAt).toBe(NOW);
	});
});

describe('nextDelayMs', () => {
	it('polls fast near the end of a playing track', () => {
		expect(nextDelayMs(snap(uri('x'), 180_000 - 44_000))).toBe(1000);
		expect(nextDelayMs(snap(uri('x'), 180_000 - 46_000))).toBe(3000);
		expect(nextDelayMs(snap(uri('x'), 180_000 - 44_000, 180_000, false))).toBe(3000);
		expect(nextDelayMs(null)).toBe(3000);
	});
});
