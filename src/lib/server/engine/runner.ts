import { QueueError } from '../queue/reducer';
import { mergedQueue } from '../queue/tags';
import type { Room, RoomHub } from '../rooms';
import { SpotifyError } from '../spotify/http';
import type { PlaybackSnapshot, PlayerApi } from '../spotify/player';
import { lostCheckDue, nextDelayMs, planTick, type Action, type EngineState } from './plan';

export interface Timers {
	set(fn: () => void, ms: number): unknown;
	clear(handle: unknown): void;
}

const realTimers: Timers = {
	set: (fn, ms) => setTimeout(fn, ms),
	clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>)
};

/** A live/paused room whose Spotify playback hasn't been playing this long is ended. */
export const AUTO_END_MS = 12 * 60 * 60 * 1000;
const BACKOFF_BASE_MS = 2000,
	BACKOFF_MAX_MS = 60_000;

export type HostCommand = 'start' | 'pause' | 'resume' | 'skip' | { device: string };

export function engineErrorOf(e: unknown): Room['engineError'] | undefined {
	if (!(e instanceof SpotifyError)) return undefined;
	return !e.reason || e.reason === 'http' ? 'network' : e.reason;
}

export class EngineRunner {
	private active = new Set<string>();
	private timers = new Map<string, unknown>();
	private chains = new Map<string, Promise<void>>();
	private failures = new Map<string, number>();

	constructor(
		private hub: RoomHub,
		private playerFor: (roomId: string) => PlayerApi,
		private now: () => number,
		private t: Timers = realTimers
	) {}

	start(roomId: string): void {
		if (this.active.has(roomId)) return;
		this.active.add(roomId);
		this.schedule(roomId, 0);
	}

	stop(roomId: string): void {
		this.active.delete(roomId);
		this.failures.delete(roomId);
		this.clearTimer(roomId);
	}

	/** Tick as soon as possible (after any tick already running). */
	poke(roomId: string): void {
		if (this.active.has(roomId)) this.schedule(roomId, 0);
	}

	/** Runs serialized with the room's ticks. Errors set engineError and are rethrown. */
	hostCommand(roomId: string, cmd: HostCommand): Promise<void> {
		return this.serial(roomId, async () => {
			try {
				await this.command(roomId, cmd);
			} catch (e) {
				const err = engineErrorOf(e);
				if (err) this.hub.update(roomId, { engineError: err });
				throw e;
			}
		}).finally(() => this.poke(roomId));
	}

	private async command(roomId: string, cmd: HostCommand): Promise<void> {
		const room = this.room(roomId);
		const player = this.playerFor(roomId);
		if (typeof cmd === 'object') {
			await player.transfer(cmd.device);
			this.hub.update(roomId, {
				deviceId: cmd.device,
				deviceName: null,
				engineError: null
			});
			return;
		}
		switch (cmd) {
			case 'start': {
				requireStatus(room, 'not_started');
				this.hub.update(roomId, { status: 'live' });
				this.start(roomId);
				const head = room.queue.lockedId ?? mergedQueue(room.queue)[0];
				try {
					if (head) await this.lockAndPlay(roomId, head, room.deviceId);
				} catch (e) {
					// Nothing started: let the host fix the device and press Start again.
					this.hub.update(roomId, { status: 'not_started' });
					throw e;
				}
				break;
			}
			case 'pause':
				requireStatus(room, 'live');
				try {
					await player.pause();
				} catch (e) {
					// Spotify answers 403 (restriction) when it is already paused.
					if (!(e instanceof SpotifyError && e.status === 403 && e.reason === 'http')) throw e;
				}
				this.hub.update(roomId, { status: 'paused' });
				break;
			case 'resume': {
				requireStatus(room, 'paused');
				// Live first: if Spotify has nothing to resume, the engine auto-starts the queue.
				const engine: EngineState = { ...room.engine, expectedStartAt: null };
				this.hub.update(roomId, { status: 'live', engine });
				await player.resume();
				break;
			}
			case 'skip':
				requireStatus(room, 'live', 'paused');
				if (room.queue.lockedId) {
					await player.next();
				} else {
					const head = mergedQueue(room.queue)[0];
					if (head) await this.lockAndPlay(roomId, head, room.deviceId);
					else await player.next();
				}
				break;
		}
		this.hub.update(roomId, { engineError: null });
	}

	private room(roomId: string): Room {
		const room = this.hub.get(roomId);
		if (!room) throw new Error(`room not found: ${roomId}`);
		return room;
	}

	private serial(roomId: string, fn: () => Promise<void>): Promise<void> {
		const prev = this.chains.get(roomId) ?? Promise.resolve();
		const next = prev.then(fn, fn);
		const tail = next.catch(() => {});
		this.chains.set(roomId, tail);
		void tail.then(() => {
			if (this.chains.get(roomId) === tail) this.chains.delete(roomId);
		});
		return next;
	}

	private clearTimer(roomId: string): void {
		const h = this.timers.get(roomId);
		if (h !== undefined) this.t.clear(h);
		this.timers.delete(roomId);
	}

	private schedule(roomId: string, ms: number): void {
		this.clearTimer(roomId);
		const h = this.t.set(() => {
			if (this.timers.get(roomId) !== h) return;
			this.timers.delete(roomId);
			void this.serial(roomId, () => this.tick(roomId));
		}, ms);
		this.timers.set(roomId, h);
	}

	private async tick(roomId: string): Promise<void> {
		if (!this.active.has(roomId)) return;
		let delay: number;
		try {
			delay = await this.tickOnce(roomId);
			this.failures.delete(roomId);
		} catch (e) {
			const n = (this.failures.get(roomId) ?? 0) + 1;
			this.failures.set(roomId, n);
			delay = Math.min(BACKOFF_BASE_MS * 2 ** (n - 1), BACKOFF_MAX_MS);
			const err = engineErrorOf(e);
			if (err) {
				if (e instanceof SpotifyError && e.reason === 'rate_limited' && e.retryAfterMs)
					delay = e.retryAfterMs;
				try {
					this.hub.update(roomId, { engineError: err });
				} catch (e2) {
					console.error(`engine ${roomId}: failed to record error`, e2);
				}
			} else {
				console.error(`engine ${roomId}: tick failed`, e);
			}
		}
		// A timer set by poke() during the tick wins; otherwise schedule the next tick.
		if (this.active.has(roomId) && !this.timers.has(roomId)) this.schedule(roomId, delay);
	}

	/** Returns the delay until the next tick. */
	private async tickOnce(roomId: string): Promise<number> {
		const before = this.hub.get(roomId);
		if (!before || before.status === 'ended') {
			this.stop(roomId);
			return 0;
		}
		const player = this.playerFor(roomId);
		const p = await player.state();
		const due = this.room(roomId);
		// An overdue locked song may still be waiting in Spotify's queue behind other tracks.
		const upcoming = lostCheckDue(due.status, due.queue, due.engine, this.now())
			? await player.upcoming()
			: undefined;
		const room = this.room(roomId); // re-read: the queue may have changed while we waited
		const now = this.now();
		const plan = planTick({
			status: room.status,
			queue: room.queue,
			engine: room.engine,
			playback: p,
			deviceId: room.deviceId,
			now,
			upcoming
		});

		let failure: unknown = null;
		try {
			for (const a of plan.actions) await this.exec(roomId, a, player);
		} catch (e) {
			failure = e;
		}

		const after = this.room(roomId);
		let engine = plan.engine;
		if (after.queue.lockedId === null)
			engine = { ...engine, lockedAt: null, expectedStartAt: null };
		const deviceId = p?.deviceId ?? after.deviceId;
		this.hub.update(roomId, {
			engine,
			nowPlaying: nowPlayingOf(p, now),
			deviceName: p?.deviceName ?? after.deviceName,
			...(deviceId !== after.deviceId ? { deviceId } : {}),
			...(failure ? {} : { engineError: null })
		});
		if (failure) throw failure;

		if (
			this.room(roomId).status !== 'not_started' &&
			engine.lastPlayingAt !== null &&
			now - engine.lastPlayingAt >= AUTO_END_MS
		) {
			this.hub.update(roomId, { status: 'ended' });
			this.stop(roomId);
			return 0;
		}
		return nextDelayMs(p);
	}

	private async exec(roomId: string, a: Action, player: PlayerApi): Promise<void> {
		switch (a.type) {
			case 'dispatch':
				this.hub.dispatch(roomId, a.event);
				return;
			case 'setStatus':
				this.hub.update(roomId, { status: a.status });
				return;
			case 'skip':
				await player.next();
				return;
			case 'lockAndQueue': {
				this.hub.dispatch(roomId, { type: 'lock', songId: a.songId });
				const uri = this.room(roomId).queue.songs[a.songId].trackUri;
				try {
					// A copy we queued earlier may still be waiting there (the song was refunded meanwhile,
					// e.g. while the speaker was off): Spotify has no way to remove it, so use it.
					if (!(await player.upcoming()).includes(uri)) await player.queue(uri);
				} catch (e) {
					this.hub.dispatch(roomId, { type: 'refundLost', songId: a.songId });
					throw e;
				}
				return;
			}
			case 'lockAndPlay':
				await this.lockAndPlay(roomId, a.songId, a.deviceId, player);
				return;
		}
	}

	/** Locks `songId` (unless it already is) and starts it on the device; refunds on failure. */
	private async lockAndPlay(
		roomId: string,
		songId: string,
		deviceId: string | null,
		player = this.playerFor(roomId)
	): Promise<void> {
		if (this.room(roomId).queue.lockedId !== songId) {
			this.hub.dispatch(roomId, { type: 'lock', songId });
		}
		const room = this.room(roomId);
		const now = this.now();
		this.hub.update(roomId, {
			engine: {
				...room.engine,
				lockedAt: now,
				expectedStartAt: now,
				lastTrackUri: null,
				lastProgressMs: 0
			}
		});
		try {
			await player.play(room.queue.songs[songId].trackUri, deviceId);
		} catch (e) {
			this.hub.dispatch(roomId, { type: 'refundLost', songId });
			throw e;
		}
	}
}

function nowPlayingOf(p: PlaybackSnapshot | null, now: number): Room['nowPlaying'] {
	if (!p?.trackUri) return null;
	return {
		trackUri: p.trackUri,
		title: p.title,
		artists: p.artists,
		artUrl: p.artUrl,
		durationMs: p.durationMs,
		progressMs: p.progressMs,
		at: now
	};
}

/** Host commands only make sense in some room states; the UI hides the others. */
function requireStatus(room: Room, ...allowed: Room['status'][]): void {
	if (!allowed.includes(room.status)) throw new QueueError('locked', `room is ${room.status}`);
}
