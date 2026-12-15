import { apply, type QueueEvent } from '../queue/reducer';
import { mergedQueue } from '../queue/tags';
import type { QueueState } from '../queue/types';
import type { Room } from '../rooms';
import type { PlaybackSnapshot } from '../spotify/player';

export interface EngineState {
	/** When the current lockedId was locked by the engine. */
	lockedAt: number | null;
	/** When the locked song should start playing; basis for lost detection. */
	expectedStartAt: number | null;
	/** Track and progress seen on the previous tick, to detect track changes. */
	lastTrackUri: string | null;
	lastProgressMs: number;
	/** Last time Spotify was seen playing (coarse, see PLAYING_MARK_MS); drives auto-end. */
	lastPlayingAt: number | null;
	/** Consecutive ticks Spotify reported nothing playing; a single blip must not auto-start. */
	stoppedTicks: number;
}

export type Action =
	| { type: 'lockAndQueue'; songId: string }
	| { type: 'lockAndPlay'; songId: string; deviceId: string | null }
	| { type: 'dispatch'; event: QueueEvent } // playing | foreign | idle | refundLost
	| { type: 'setStatus'; status: 'live' | 'paused' }
	/** Skip what is playing: a stray copy of our song that already played. */
	| { type: 'skip' };

export const LOCK_AT_MS = 30_000,
	LOST_AFTER_MS = 90_000;
/** Below this remaining time, poll every second. */
export const FAST_POLL_MS = 45_000;
/**
 * A same-uri progress drop larger than RESTART_DROP_MS, landing within the first
 * RESTART_WITHIN_MS, counts as the track starting again (a drop to later is a seek back).
 */
export const RESTART_DROP_MS = 5000,
	RESTART_WITHIN_MS = 15_000;
/** A track stopped this close to its end ran out rather than being paused. */
export const END_TOLERANCE_MS = 3000;
/** Don't re-issue play for a song we just told Spotify to play. */
export const RETRY_PLAY_MS = 10_000;
/** lastPlayingAt is refreshed at most this often, so it doesn't force a DB write every tick. */
export const PLAYING_MARK_MS = 60_000;

export function initialEngine(): EngineState {
	return {
		lockedAt: null,
		expectedStartAt: null,
		lastTrackUri: null,
		lastProgressMs: 0,
		lastPlayingAt: null,
		stoppedTicks: 0
	};
}

/** Fills defaults for a stored engine (e.g. `{}` from the DB). */
export function normalizeEngine(raw: unknown): EngineState {
	const e = (raw && typeof raw === 'object' ? raw : {}) as Partial<
		Record<keyof EngineState, unknown>
	>;
	const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
	return {
		lockedAt: num(e.lockedAt),
		expectedStartAt: num(e.expectedStartAt),
		lastTrackUri: typeof e.lastTrackUri === 'string' ? e.lastTrackUri : null,
		lastProgressMs: num(e.lastProgressMs) ?? 0,
		lastPlayingAt: num(e.lastPlayingAt),
		stoppedTicks: num(e.stoppedTicks) ?? 0
	};
}

/** True when the durable parts are equal (lastProgressMs and stoppedTicks change per tick). */
export function sameDurableEngine(a: EngineState, b: EngineState): boolean {
	return (
		a.lockedAt === b.lockedAt &&
		a.expectedStartAt === b.expectedStartAt &&
		a.lastTrackUri === b.lastTrackUri &&
		a.lastPlayingAt === b.lastPlayingAt
	);
}

const remainingOf = (p: PlaybackSnapshot) => Math.max(0, p.durationMs - p.progressMs);


export function nextDelayMs(p: PlaybackSnapshot | null): 1000 | 3000 {
	return p && p.isPlaying && p.trackUri && remainingOf(p) < FAST_POLL_MS ? 1000 : 3000;
}

/**
 * True when the locked song is overdue by LOST_AFTER_MS. The runner then reads Spotify's queue
 * (`upcoming` for planTick): a song still queued there is waiting, not lost.
 */
export function lostCheckDue(
	status: Room['status'],
	queue: QueueState,
	engine: EngineState,
	now: number
): boolean {
	return (
		status === 'live' &&
		queue.lockedId !== null &&
		engine.expectedStartAt !== null &&
		now > engine.expectedStartAt + LOST_AFTER_MS
	);
}

export function planTick(input: {
	status: Room['status'];
	queue: QueueState;
	engine: EngineState;
	playback: PlaybackSnapshot | null;
	deviceId: string | null;
	now: number;
	/** Track uris in Spotify's queue; read only when lostCheckDue. */
	upcoming?: string[];
}): { actions: Action[]; engine: EngineState } {
	const { status, engine: prev, playback: p, deviceId, now } = input;
	const actions: Action[] = [];
	let q = input.queue;
	const stopped = !p || !p.isPlaying;
	const engine: EngineState = {
		...prev,
		lastTrackUri: p?.trackUri ?? null,
		lastProgressMs: p?.progressMs ?? 0,
		lastPlayingAt:
			p?.isPlaying && (prev.lastPlayingAt === null || now - prev.lastPlayingAt >= PLAYING_MARK_MS)
				? now
				: (prev.lastPlayingAt ?? now),
		stoppedTicks: stopped ? prev.stoppedTicks + 1 : 0
	};
	const done = () => {
		if (q.lockedId === null) {
			engine.lockedAt = null;
			engine.expectedStartAt = null;
		}
		return { actions, engine };
	};
	const dispatch = (event: QueueEvent) => {
		q = apply(q, event);
		actions.push({ type: 'dispatch', event });
	};

	// Not started: the host started music in Spotify itself. Adopt it; touch nothing.
	if (status === 'not_started') {
		if (p?.isPlaying && p.trackUri) actions.push({ type: 'setStatus', status: 'live' });
		return done();
	}
	if (status !== 'live' && status !== 'paused') return done();

	// 1. Track changes (live or paused: a song can start and be paused between two ticks).
	if (p?.trackUri) {
		const changed = p.trackUri !== prev.lastTrackUri;
		const restarted =
			!changed &&
			p.progressMs < prev.lastProgressMs - RESTART_DROP_MS &&
			p.progressMs < RESTART_WITHIN_MS;
		const locked = q.lockedId ? q.songs[q.lockedId] : null;
		const playing = q.playingId ? q.songs[q.playingId] : null;
		// The song ran to its end and starts over: a copy left in Spotify's queue (it has no way to
		// remove one), e.g. after we had to start the song directly. Not a seek or a press on Back.
		const replay =
			restarted && prev.lastProgressMs >= p.durationMs - END_TOLERANCE_MS && p.isPlaying;
		if (locked && p.trackUri === locked.trackUri && (changed || restarted)) {
			dispatch({ type: 'playing', songId: locked.id });
		} else if (replay && playing && p.trackUri === playing.trackUri) {
			dispatch({ type: 'foreign' });
			actions.push({ type: 'skip' });
			return done();
		} else if (changed && playing && p.trackUri !== playing.trackUri) {
			dispatch({ type: 'foreign' });
		} else if (restarted && playing && locked) {
			// Our song again while a different one is locked: a stray copy in Spotify's queue.
			dispatch({ type: 'foreign' });
		}
	}

	const midTrack =
		!!p &&
		!p.isPlaying &&
		!!p.trackUri &&
		p.progressMs > 0 &&
		p.progressMs < p.durationMs - END_TOLERANCE_MS;

	// 2. Status transitions.
	if (status === 'paused') {
		if (!p?.isPlaying) return done();
		actions.push({ type: 'setStatus', status: 'live' });
		// Time spent paused must not count towards losing the locked song.
		if (q.lockedId) engine.expectedStartAt = now + remainingOf(p);
	} else if (midTrack) {
		actions.push({ type: 'setStatus', status: 'paused' });
		return done();
	}

	// 3. Live.
	if (lostCheckDue('live', q, engine, now)) {
		const lockedUri = q.songs[q.lockedId!].trackUri;
		if (input.upcoming?.includes(lockedUri)) {
			// Still in Spotify's queue behind other tracks: it plays after the current one.
			engine.expectedStartAt = now + (p && !stopped && p.trackUri ? remainingOf(p) : 0);
		} else {
			dispatch({ type: 'refundLost', songId: q.lockedId! });
			engine.lockedAt = null;
			engine.expectedStartAt = null;
		}
	}

	const head = () => mergedQueue(q)[0] as string | undefined;
	if (stopped) {
		const target = q.lockedId ?? head();
		const recent =
			q.lockedId !== null && engine.lockedAt !== null && now - engine.lockedAt < RETRY_PLAY_MS;
		// One "nothing playing" poll can be a blip; act on the second in a row.
		if (target && !recent && engine.stoppedTicks >= 2) {
			actions.push({ type: 'lockAndPlay', songId: target, deviceId });
			engine.lockedAt = now;
			engine.expectedStartAt = now;
			// Whatever Spotify reports next (even the same uri) is the start of this song.
			engine.lastTrackUri = null;
			engine.lastProgressMs = 0;
			return { actions, engine };
		}
	} else if (p.trackUri) {
		const remaining = remainingOf(p);
		// Something else plays before the locked song is due (host override, seek back): the
		// locked song follows it, so it is due when this track ends.
		if (q.lockedId && (engine.expectedStartAt === null || now < engine.expectedStartAt)) {
			engine.expectedStartAt = Math.max(engine.expectedStartAt ?? 0, now + remaining);
		}
		const next = head();
		if (!q.lockedId && next && remaining <= LOCK_AT_MS) {
			actions.push({ type: 'lockAndQueue', songId: next });
			engine.lockedAt = now;
			engine.expectedStartAt = now + remaining;
			return { actions, engine };
		}
	}

	// Idle: nothing of ours left to play and our last song is over. Only when it moves V.
	const playing = q.playingId ? q.songs[q.playingId] : null;
	const ourSongOver = !playing || stopped || p?.trackUri !== playing.trackUri;
	if (!q.lockedId && !head() && ourSongOver && apply(q, { type: 'idle' }).v !== q.v) {
		dispatch({ type: 'idle' });
	}
	return done();
}
