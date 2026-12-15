/**
 * Playback-scenario simulation: a fake Spotify that keeps its own queue and clock, driven by the
 * real EngineRunner (and so planTick) over many ticks. Each scenario asserts that every song we
 * queued is heard exactly once and none is lost.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDb } from '../db';
import type { QueueEvent } from '../queue/reducer';
import { RoomHub } from '../rooms';
import { SpotifyError } from '../spotify/http';
import type { PlaybackSnapshot, PlayerApi } from '../spotify/player';
import { EngineRunner } from './runner';

const T0 = 10_000_000;
let t: number;
beforeEach(() => {
	t = T0;
});
afterEach(() => {
	t = T0;
});

const uri = (id: string) => `spotify:track:${id}`;
const MIN = 60_000;

/** Spotify as the engine sees it: a current track, a user queue, a context, a clock. */
class FakeSpotify implements PlayerApi {
	durations = new Map<string, number>();
	cur: { uri: string; pos: number; at: number } | null = null;
	playing = false;
	queued: string[] = [];
	/** Tracks the context (album/autoplay) plays once the queue is empty. */
	context: string[] = [];
	/** Every track start, in order. */
	log: { uri: string; at: number }[] = [];
	/** state() calls left that answer 204 (no playback) although something plays. */
	blips = 0;
	/** The only device is switched off: no playback state, commands fail, nothing plays. */
	offline = false;
	private online() {
		if (this.offline) throw new SpotifyError('no active device', 404, 'no_device');
	}

	dur(u: string) {
		return this.durations.get(u) ?? 3 * MIN;
	}
	progress(now: number) {
		if (!this.cur) return 0;
		return Math.min(this.dur(this.cur.uri), this.cur.pos + (this.playing ? now - this.cur.at : 0));
	}
	private begin(u: string, at: number) {
		this.cur = { uri: u, pos: 0, at };
		this.playing = true;
		this.log.push({ uri: u, at });
	}
	private advanceOne(at: number) {
		const u = this.queued.shift() ?? this.context.shift();
		if (u) this.begin(u, at);
		else if (this.cur) {
			// Ran dry: Spotify stops a little short of the very end.
			this.cur = { uri: this.cur.uri, pos: this.dur(this.cur.uri) - 400, at };
			this.playing = false;
		}
	}
	/** Moves Spotify's clock to `now`, playing through the queue and context. */
	advance(now: number) {
		while (this.cur && this.playing) {
			const end = this.cur.at + this.dur(this.cur.uri) - this.cur.pos;
			if (end > now) break;
			this.advanceOne(end);
		}
	}

	// Host actions in the Spotify app.
	hostPlay(u: string, ms: number, now: number) {
		this.durations.set(u, ms);
		this.begin(u, now);
	}
	hostSeek(posMs: number, now: number) {
		this.cur = { uri: this.cur!.uri, pos: posMs, at: now };
	}
	hostQueue(u: string, ms: number) {
		this.durations.set(u, ms);
		this.queued.push(u);
	}
	hostPlayAlbum(tracks: { uri: string; ms: number }[], now: number) {
		for (const tr of tracks) this.durations.set(tr.uri, tr.ms);
		this.queued = []; // e.g. the host cleared the queue
		this.context = tracks.slice(1).map((tr) => tr.uri);
		this.begin(tracks[0].uri, now);
	}
	hostOffline(now: number) {
		if (this.cur && this.playing) this.hostPause(now);
		this.offline = true;
	}
	hostOnline() {
		this.offline = false;
	}
	hostResume(now: number) {
		if (this.cur) this.cur = { ...this.cur, at: now };
		this.playing = true;
	}
	hostPause(now: number) {
		this.cur = { uri: this.cur!.uri, pos: this.progress(now), at: now };
		this.playing = false;
	}

	// PlayerApi
	async state(): Promise<PlaybackSnapshot | null> {
		if (this.offline) return null;
		if (this.blips > 0) {
			this.blips--;
			return null;
		}
		if (!this.cur) return null;
		return {
			isPlaying: this.playing,
			deviceId: 'dev1',
			deviceName: 'Kitchen',
			trackUri: this.cur.uri,
			progressMs: this.progress(t),
			durationMs: this.dur(this.cur.uri),
			title: 'T',
			artists: 'A',
			artUrl: null
		};
	}
	async upcoming() {
		return [...this.queued, ...this.context];
	}
	async queue(u: string) {
		this.online();
		this.queued.push(u);
	}
	async play(u: string) {
		this.online();
		this.begin(u, t);
	}
	async resume() {
		if (this.cur && !this.playing) this.cur = { ...this.cur, at: t };
		this.playing = true;
	}
	async pause() {
		this.hostPause(t);
	}
	async next() {
		this.online();
		this.advanceOne(t);
	}
	devices = async () => [];
	transfer = async () => {};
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
}

const flush = async () => {
	for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
};

interface SongSpec {
	id: string;
	by: 'h' | 'g';
	ms?: number;
	uri?: string;
}
type HostEvent = { at: number; run: (s: FakeSpotify, now: number) => void };

function setup(songs: SongSpec[]) {
	const hub = new RoomHub(openDb(':memory:'), () => t);
	const { roomId, memberId } = hub.createRoom('h1', 'Host');
	hub.update(roomId, { deviceId: 'dev1' });
	hub.dispatch(roomId, { type: 'join', memberId: 'g', name: 'Guest', isHost: false });
	const spotify = new FakeSpotify();
	const timers = new FakeTimers();
	const runner = new EngineRunner(hub, () => spotify, () => t, timers);
	const refunds: string[] = [];
	const dispatch = hub.dispatch.bind(hub);
	hub.dispatch = (id: string, ev: QueueEvent) => {
		if (ev.type === 'refundLost') refunds.push(ev.songId);
		return dispatch(id, ev);
	};
	const add = (s: SongSpec) => {
		const u = s.uri ?? uri(s.id);
		spotify.durations.set(u, s.ms ?? 3 * MIN);
		hub.dispatch(roomId, {
			type: 'add',
			song: {
				id: s.id,
				trackUri: u,
				title: s.id,
				artists: 'A',
				artUrl: null,
				durationMs: s.ms ?? 3 * MIN,
				adderId: s.by === 'h' ? memberId : 'g',
				addedAt: t
			}
		});
	};
	for (const s of songs) add(s);
	return { hub, roomId, spotify, timers, runner, refunds, add };
}

type Sim = ReturnType<typeof setup>;

/** Starts the room and runs ticks until `untilMs` after start, applying host events on time. */
async function simulate(sim: Sim, untilMs: number, events: HostEvent[] = []) {
	const { spotify, timers, runner, roomId } = sim;
	await runner.hostCommand(roomId, 'start');
	await flush();
	const pending = [...events].sort((a, b) => a.at - b.at);
	for (let i = 0; i < 100_000 && t < T0 + untilMs; i++) {
		const next = timers.pending.shift();
		if (!next) throw new Error('engine stopped ticking');
		const fireAt = t + next.ms;
		while (pending.length && T0 + pending[0].at <= fireAt) {
			const e = pending.shift()!;
			t = Math.max(t, T0 + e.at);
			spotify.advance(t);
			e.run(spotify, t);
		}
		t = fireAt;
		spotify.advance(t);
		next.fn();
		await flush();
	}
}

/** A start cut off within this long (a stray copy we skipped) is not "heard". */
const GLIMPSE_MS = 5000;

/** Every one of our songs was heard exactly once (by uri count) and ended up played. */
function expectEachOnce(sim: Sim, songs: SongSpec[]) {
	const want = new Map<string, number>();
	for (const s of songs) want.set(s.uri ?? uri(s.id), (want.get(s.uri ?? uri(s.id)) ?? 0) + 1);
	const heard = new Map<string, number>();
	const log = sim.spotify.log;
	log.forEach(({ uri: u, at }, i) => {
		if (!want.has(u) || (i + 1 < log.length && log[i + 1].at - at < GLIMPSE_MS)) return;
		heard.set(u, (heard.get(u) ?? 0) + 1);
	});
	expect(Object.fromEntries(heard)).toEqual(Object.fromEntries(want));
	const q = sim.hub.get(sim.roomId)!.queue;
	// The last one heard stays "playing" until something else plays.
	const statuses = songs.map((s) => q.songs[s.id]?.status);
	expect(statuses.every((st) => st === 'played' || st === 'playing')).toBe(true);
	expect(statuses.filter((st) => st === 'playing').length).toBeLessThanOrEqual(1);
	expect(q.lockedId).toBeNull();
}

const eight = (): SongSpec[] =>
	Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, by: i % 2 ? 'g' : 'h' }) as SongSpec);

/** All songs plus a little silence after the last one. */
const ALL = 8 * 3 * MIN;

describe('playback simulation', () => {
	it('baseline: eight songs play once each, in order', async () => {
		const songs = eight();
		const sim = setup(songs);
		await simulate(sim, ALL + MIN);
		expectEachOnce(sim, songs);
		expect(sim.refunds).toEqual([]);
	});

	it('host plays a 5-minute foreign track while a song is locked', async () => {
		const songs = eight();
		const sim = setup(songs);
		await simulate(sim, ALL + 6 * MIN, [
			{ at: 160_000, run: (s, now) => s.hostPlay(uri('foreign'), 5 * MIN, now) }
		]);
		expectEachOnce(sim, songs);
		expect(sim.refunds).toEqual([]);
	});

	it('host seeks back more than 90 s while a song is locked', async () => {
		const songs = eight();
		const sim = setup(songs);
		await simulate(sim, ALL + 4 * MIN, [{ at: 170_000, run: (s, now) => s.hostSeek(20_000, now) }]);
		expectEachOnce(sim, songs);
		expect(sim.refunds).toEqual([]);
	});

	it('a single transient 204 while a song is locked changes nothing', async () => {
		const songs = eight();
		const sim = setup(songs);
		await simulate(sim, ALL + MIN, [{ at: 165_000, run: (s) => (s.blips = 1) }]);
		expectEachOnce(sim, songs);
		expect(sim.refunds).toEqual([]);
	});

	it('Spotify stops at the end when we run dry; a later add starts playback', async () => {
		const songs: SongSpec[] = [
			{ id: 'a', by: 'h' },
			{ id: 'b', by: 'g' }
		];
		const sim = setup(songs);
		const late: SongSpec = { id: 'c', by: 'g' };
		await simulate(sim, 10 * MIN, [
			{
				at: 6 * MIN + 30_000,
				run: () => {
					sim.add(late);
					sim.runner.poke(sim.roomId);
				}
			}
		]);
		expectEachOnce(sim, [...songs, late]);
		expect(sim.hub.get(sim.roomId)!.status).toBe('live');
	});

	it('duplicate uris: the same track queued twice plays twice, not three times', async () => {
		const U = uri('dup');
		const songs: SongSpec[] = [
			{ id: 'a', by: 'h', uri: U },
			{ id: 'b', by: 'g', uri: U },
			{ id: 'c', by: 'h' },
			{ id: 'd', by: 'g', uri: U }
		];
		const sim = setup(songs);
		await simulate(sim, 13 * MIN, [{ at: 330_000, run: (s, now) => s.hostSeek(60_000, now) }]);
		expectEachOnce(sim, songs);
		expect(sim.refunds).toEqual([]);
	});

	it('host-queued tracks in Spotify ahead of ours delay our song without losing it', async () => {
		const songs = eight();
		const sim = setup(songs);
		await simulate(sim, ALL + 9 * MIN, [
			{
				at: 100_000,
				run: (s) => {
					s.hostQueue(uri('h1'), 4 * MIN);
					s.hostQueue(uri('h2'), 4 * MIN);
				}
			}
		]);
		expectEachOnce(sim, songs);
		expect(sim.refunds).toEqual([]);
	});

	it('host clears the queue and plays an album: our song is lost, refunded, and played once later', async () => {
		const songs = eight();
		const sim = setup(songs);
		const album = [1, 2, 3].map((n) => ({ uri: uri(`album${n}`), ms: 3 * MIN }));
		await simulate(sim, ALL + 10 * MIN, [
			{ at: 165_000, run: (s, now) => s.hostPlayAlbum(album, now) }
		]);
		expectEachOnce(sim, songs);
		expect(sim.refunds).toEqual(['s1']);
	});

	it('two transient 204s in a row while a song is locked: no song is heard twice', async () => {
		const songs = eight();
		const sim = setup(songs);
		await simulate(sim, ALL + 2 * MIN, [{ at: 165_000, run: (s) => (s.blips = 2) }]);
		expectEachOnce(sim, songs);
	});

	it('the speaker is switched off while a song is locked: no song is heard twice', async () => {
		const songs = eight();
		const sim = setup(songs);
		// s1 is locked and in Spotify's queue from 150 s; the speaker drops out before s0 ends.
		await simulate(sim, ALL + 3 * MIN, [
			{ at: 160_000, run: (s, now) => s.hostOffline(now) },
			{ at: 200_000, run: (s) => s.hostOnline() },
			{ at: 210_000, run: (s, now) => s.hostResume(now) }
		]);
		expectEachOnce(sim, songs);
	});
});
