import { existsSync, readFileSync } from 'node:fs';
import type { App } from './app';
import type { NowPlaying } from './rooms';

const applied = new Set<string>();

/**
 * Dev only (imported behind `dev` in hooks, so builds drop it). Now-playing state lives in
 * memory and normally comes from Spotify; `scripts/seed.ts` leaves it in `<db>.seed.json`,
 * and this applies it once per seeded room.
 */
export function applySeedNowPlaying(app: App): void {
	const file = `${app.config.dbPath}.seed.json`;
	if (!existsSync(file)) return;
	const fixtures = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Omit<NowPlaying, 'at'>>;
	for (const [roomId, np] of Object.entries(fixtures)) {
		if (applied.has(roomId)) continue;
		const room = app.hub.get(roomId);
		if (!room) continue;
		applied.add(roomId);
		if (!room.nowPlaying) app.hub.update(roomId, { nowPlaying: { ...np, at: app.now() } });
	}
}
