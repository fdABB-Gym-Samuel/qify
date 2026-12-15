import { getContext, setContext } from 'svelte';
import type { RoomView, SongView } from '../types';
import { post } from './api';

const TICK_MS = 250;
const RETRY_MIN_MS = 1_000;
const RETRY_MAX_MS = 15_000;

export type RoomStore = ReturnType<typeof createRoomStore>;

/**
 * Live room state from `GET /r/{code}/events`. Call `connect()` in the browser (it returns a
 * cleanup); until the first event `view` is null. `view` keeps the last good state while
 * disconnected, so the UI never blanks.
 */
export function createRoomStore(code: string) {
	let server = $state<RoomView | null>(null);
	let connected = $state(false);
	let clock = $state(Date.now());
	let startedAt = $state(Infinity);
	let departing = false;
	/** Optimistic likes: songId → liked, until the server agrees or the request fails. */
	const pending = $state<Record<string, boolean>>({});

	const withLike = (s: SongView): SongView => {
		const want = pending[s.id];
		if (want === undefined || want === s.likedByMe) return s;
		return { ...s, likedByMe: want, likeCount: Math.max(0, s.likeCount + (want ? 1 : -1)) };
	};

	const view = $derived.by((): RoomView | null => {
		if (!server) return null;
		if (Object.keys(pending).length === 0) return server;
		return {
			...server,
			now: server.now && { ...server.now, ...withLike(server.now) },
			upNext: server.upNext && withLike(server.upNext),
			later: server.later.map(withLike)
		};
	});

	const progressMs = $derived.by(() => {
		const np = server?.now;
		if (!np) return 0;
		const elapsed = server?.status !== 'paused' ? Math.max(0, clock - np.at) : 0;
		return Math.min(np.durationMs, np.progressMs + elapsed);
	});

	function receive(v: RoomView) {
		// Drop optimistic likes the server has caught up with.
		for (const s of [v.now, v.upNext, ...v.later]) {
			if (s && pending[s.id] === s.likedByMe) delete pending[s.id];
		}
		server = v;
	}

	async function setLiked(song: SongView, liked: boolean): Promise<void> {
		pending[song.id] = liked;
		try {
			await post(code, liked ? 'like' : 'unlike', { songId: song.id });
		} catch (e) {
			delete pending[song.id];
			throw e;
		}
	}

	/** Leaves the room's pages with a full load (after Leave, End, removal or the room ending). */
	function depart(href: string): void {
		if (departing) return;
		departing = true;
		location.assign(href);
	}

	function connect(): () => void {
		let es: EventSource | null = null;
		let retry: ReturnType<typeof setTimeout> | undefined;
		let delay = RETRY_MIN_MS;
		let stopped = false;
		const url = `/r/${code}/events`;

		const open = () => {
			es = new EventSource(url);
			es.addEventListener('room', (e) => {
				connected = true;
				delay = RETRY_MIN_MS;
				receive(JSON.parse((e as MessageEvent<string>).data));
			});
			es.onerror = () => {
				connected = false;
				// The browser retries transient drops itself; a CLOSED source needs us.
				if (es?.readyState === EventSource.CLOSED) schedule();
			};
		};

		// A closed stream may mean the session ended: probe before reopening.
		const schedule = () => {
			es?.close();
			es = null;
			if (stopped) return;
			retry = setTimeout(async () => {
				try {
					const ctl = new AbortController();
					const res = await fetch(url, { redirect: 'manual', signal: ctl.signal });
					ctl.abort();
					if (res.type === 'opaqueredirect') {
						location.assign(`/r/${code}/queue`);
						return;
					}
					if (!stopped) open();
				} catch {
					delay = Math.min(delay * 2, RETRY_MAX_MS);
					schedule();
				}
			}, delay);
		};

		const onOnline = () => {
			if (!es && !stopped) {
				clearTimeout(retry);
				delay = RETRY_MIN_MS;
				open();
			}
		};

		startedAt = Date.now();
		const tick = setInterval(() => (clock = Date.now()), TICK_MS);
		addEventListener('online', onOnline);
		open();

		return () => {
			stopped = true;
			clearTimeout(retry);
			clearInterval(tick);
			removeEventListener('online', onOnline);
			es?.close();
			connected = false;
		};
	}

	return {
		code,
		get view() {
			return view;
		},
		get connected() {
			return connected;
		},
		/** Lost the stream (or it is slow to start). Content stays; show a quiet notice. */
		get reconnecting() {
			return !connected && (server !== null || clock - startedAt > 4_000);
		},
		get progressMs() {
			return progressMs;
		},
		setLiked,
		depart,
		connect
	};
}

const KEY = Symbol('room');

export const provideRoom = (room: RoomStore): RoomStore => setContext(KEY, room);
export const useRoom = (): RoomStore => getContext<RoomStore>(KEY);
