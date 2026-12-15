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
}

export type Action =
	| { type: 'lockAndQueue'; songId: string }
	| { type: 'lockAndPlay'; songId: string; deviceId: string | null }
	| { type: 'dispatch'; event: QueueEvent } // playing | foreign | idle | refundLost
	| { type: 'setStatus'; status: 'live' | 'paused' };

export const LOCK_AT_MS = 30_000,
	LOST_AFTER_MS = 90_000;
/** Below this remaining time, poll every second. */
export const FAST_POLL_MS = 45_000;
/** A same-uri progress drop larger than this counts as the track starting again. */
export const RESTART_DROP_MS = 5000;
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
		lastPlayingAt: null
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
		lastPlayingAt: num(e.lastPlayingAt)
	};
}

/** True when the parts worth persisting differ (lastProgressMs changes every tick and is not). */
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

export function planTick(input: {
	status: Room['status'];
	queue: QueueState;
	engine: EngineState;
	playback: PlaybackSnapshot | null;
	deviceId: string | null;
	now: number;
}): { actions: Action[]; engine: EngineState } {
	const { status, engine: prev, playback: p, deviceId, now } = input;
	const actions: Action[] = [];
	let q = input.queue;
	const engine: EngineState = {
		...prev,
		lastTrackUri: p?.trackUri ?? null,
		lastProgressMs: p?.progressMs ?? 0,
		lastPlayingAt:
			p?.isPlaying && (prev.lastPlayingAt === null || now - prev.lastPlayingAt >= PLAYING_MARK_MS)
				? now
				: (prev.lastPlayingAt ?? now)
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

	if (status !== 'live' && status !== 'paused') return done();

	// 1. Track changes (live or paused: a song can start and be paused between two ticks).
	if (p?.trackUri) {
		const changed = p.trackUri !== prev.lastTrackUri;
		const restarted = !changed && p.progressMs < prev.lastProgressMs - RESTART_DROP_MS;
		const locked = q.lockedId ? q.songs[q.lockedId] : null;
		const playing = q.playingId ? q.songs[q.playingId] : null;
		if (locked && p.trackUri === locked.trackUri && (changed || restarted)) {
			dispatch({ type: 'playing', songId: locked.id });
		} else if (changed && playing && p.trackUri !== playing.trackUri) {
			dispatch({ type: 'foreign' });
		}
	}

	const midTrack =
		!!p && !p.isPlaying && !!p.trackUri && p.progressMs > 0 && p.progressMs < p.durationMs;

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
	if (
		q.lockedId &&
		engine.expectedStartAt !== null &&
		now > engine.expectedStartAt + LOST_AFTER_MS
	) {
		dispatch({ type: 'refundLost', songId: q.lockedId });
		engine.lockedAt = null;
		engine.expectedStartAt = null;
	}

	const head = () => mergedQueue(q)[0] as string | undefined;
	const stopped = !p || !p.isPlaying;
	if (stopped) {
		const target = q.lockedId ?? head();
		const recent =
			q.lockedId !== null && engine.lockedAt !== null && now - engine.lockedAt < RETRY_PLAY_MS;
		if (target && !recent) {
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
		if (q.lockedId && engine.expectedStartAt === null) engine.expectedStartAt = now + remaining;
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
