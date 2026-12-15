import type { DatabaseSync } from 'node:sqlite';
import { config as loadConfig, type Config } from './config';
import { openDb } from './db';
import { EngineRunner, type Timers } from './engine/runner';
import { RoomHub } from './rooms';
import { SESSION_COOKIE, verify } from './session';
import { HostTokens } from './spotify/auth';
import { createLyrics } from './lyrics';
import { createCatalog } from './spotify/catalog';
import type { Fetch } from './spotify/http';
import { spotifyPlayer } from './spotify/player';

export interface AppDeps {
	db: DatabaseSync;
	fetch: Fetch;
	now: () => number;
	config: Config;
	timers?: Timers;
}

export function createApp({ db, fetch: f, now, config, timers }: AppDeps) {
	const hub = new RoomHub(db, now);
	const tokens = new HostTokens(db, config, f, now);
	const catalog = createCatalog(config, f, now, config.market);
	const lyrics = createLyrics(f);
	const runner = new EngineRunner(
		hub,
		(roomId) => {
			const room = hub.get(roomId);
			if (!room) throw new Error(`room not found: ${roomId}`);
			return spotifyPlayer(room.hostSpotifyId, tokens, f);
		},
		now,
		timers
	);
	for (const id of hub.openRoomIds()) runner.start(id);
	return { db, hub, tokens, catalog, lyrics, runner, config, fetch: f, now };
}

export type App = ReturnType<typeof createApp>;

let singleton: App | null = null;

export function getApp(): App {
	if (!singleton) {
		const config = loadConfig();
		singleton = createApp({
			db: openDb(config.dbPath),
			fetch: globalThis.fetch,
			now: Date.now,
			config
		});
	}
	return singleton;
}

/** Test seam: replace (or clear) the singleton. */
export function setApp(app: App | null): void {
	singleton = app;
}

export interface MemberRef {
	roomId: string;
	memberId: string;
}

/** A verified cookie whose room is live and whose member is active; otherwise null. */
export function memberFromCookie(app: App, cookie: string | undefined): MemberRef | null {
	const m = verify(cookie, app.config.sessionSecret);
	if (!m) return null;
	const room = app.hub.get(m.roomId);
	if (!room || room.status === 'ended') return null;
	if (!room.queue.members[m.memberId]?.active) return null;
	return m;
}

export { SESSION_COOKIE };
