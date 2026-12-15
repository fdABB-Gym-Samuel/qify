// Dev only: seeds a room with members, songs and likes straight through RoomHub (no Spotify),
// then prints the join URL and a session cookie per member.
//
//   SESSION_SECRET=… DATABASE_PATH=… nix develop -c node --experimental-transform-types scripts/seed.ts
//
// (transform, not strip: RoomHub uses TypeScript parameter properties.) Reads `.env` if present.
// The playing song's progress lives only in server memory, so it is left in `<db>.seed.json`
// for the dev server to pick up (see src/lib/server/dev-seed.ts; never part of a build).

import { registerHooks } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

// The app's imports are extensionless (Vite resolves them); teach Node to try `.ts`.
registerHooks({
	resolve(specifier, context, next) {
		try {
			return next(specifier, context);
		} catch (e) {
			if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]s$/.test(specifier)) {
				return next(`${specifier}.ts`, context);
			}
			throw e;
		}
	}
});

const { openDb } = await import('../src/lib/server/db.ts');
const { RoomHub } = await import('../src/lib/server/rooms.ts');
const { sign, SESSION_COOKIE } = await import('../src/lib/server/session.ts');

if (existsSync('.env')) process.loadEnvFile('.env');
const secret = process.env.SESSION_SECRET;
if (!secret) {
	console.error('SESSION_SECRET is not set (use the same value as the dev server).');
	process.exit(1);
}
const dbPath = process.env.DATABASE_PATH || './qify.db';
const origin = (process.env.ORIGIN || 'http://localhost:5173').replace(/\/$/, '');

/** A gradient cover as a data URI, so the seed needs no network. */
const cover = (a: string, b: string) =>
	'data:image/svg+xml,' +
	encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/></svg>`
	);

const fakeId = () =>
	Array.from(
		{ length: 22 },
		() =>
			'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 58)]
	).join('');

const db = openDb(dbPath);
const hub = new RoomHub(db, Date.now);
const { roomId, code, memberId: samId } = hub.createRoom(`seed-${randomUUID()}`, 'Sam');

const members: Record<string, string> = { Sam: samId };
for (const name of ['Alice', 'Bob', 'Eva', 'Jordan']) {
	const id = randomUUID();
	hub.dispatch(roomId, { type: 'join', memberId: id, name, isHost: false });
	members[name] = id;
}

const add = (by: string, title: string, artists: string, mmss: string, art: string | null) => {
	const [m, s] = mmss.split(':').map(Number);
	const id = randomUUID();
	hub.dispatch(roomId, {
		type: 'add',
		song: {
			id,
			trackUri: `spotify:track:${fakeId()}`,
			title,
			artists,
			artUrl: art,
			durationMs: (m * 60 + s) * 1000,
			adderId: members[by],
			addedAt: Date.now()
		}
	});
	return id;
};
const like = (who: string, songId: string) =>
	hub.dispatch(roomId, { type: 'like', memberId: members[who], songId });

// `--empty`: only the playing song, nothing queued.
const empty = process.argv.includes('--empty');

// Playing: lock the head, then mark it playing.
const playing = add('Sam', 'Midnight City', 'M83', '4:03', cover('#f0a64a', '#7a2a6a'));
hub.dispatch(roomId, { type: 'lock', songId: playing });
hub.dispatch(roomId, { type: 'playing', songId: playing });

if (!empty) {
	const dreams = add('Alice', 'Dreams', 'Fleetwood Mac', '4:17', cover('#3d8be8', '#1a2a6a'));
	const pyramids = add('Bob', 'Pyramids', 'Frank Ocean', '9:53', cover('#e46a2c', '#7a1e3a'));
	const electric = add('Eva', 'Electric Feel', 'MGMT', '3:49', cover('#e83d6a', '#3a124a'));
	add('Jordan', 'Holocene', 'Bon Iver', '5:36', cover('#3de8a3', '#124a3a'));
	add('Alice', 'Tame', 'Pixies', '2:12', null);
	add(
		'Sam',
		'A Song With an Unreasonably Long Title (Extended Club Mix)',
		'Someone, Someone Else',
		'6:41',
		cover('#e8d63d', '#6a4a12')
	);
	add('Bob', 'Nights', 'Frank Ocean', '5:07', 'https://invalid.example/broken.jpg');

	like('Bob', dreams);
	like('Eva', dreams);
	like('Alice', pyramids);
	like('Sam', electric);

	// The next song is handed to Spotify ahead of time: lock the new head as "Up next".
	const view = hub.view(roomId, samId);
	const head = view.later[0];
	if (head) hub.dispatch(roomId, { type: 'lock', songId: head.id });
}

// Now-playing fixture for the dev server (progress ~60%).
const fixtureFile = `${dbPath}.seed.json`;
const fixtures = existsSync(fixtureFile) ? JSON.parse(readFileSync(fixtureFile, 'utf8')) : {};
const p = hub.get(roomId)!.queue.songs[playing];
fixtures[roomId] = {
	trackUri: p.trackUri,
	title: p.title,
	artists: p.artists,
	artUrl: p.artUrl,
	durationMs: p.durationMs,
	progressMs: Math.round(p.durationMs * 0.6)
};
writeFileSync(fixtureFile, JSON.stringify(fixtures, null, '\t'));

console.log(`Room ${code}`);
console.log(`  Join as someone new: ${origin}/join/${code}`);
console.log(`  Or sign in as a seeded member (paste into the browser console on ${origin}):`);
for (const [name, id] of Object.entries(members)) {
	const cookie = sign(roomId, id, secret);
	console.log(`    ${name.padEnd(7)} document.cookie = "${SESSION_COOKIE}=${cookie}; path=/"`);
}
console.log(`  Then open ${origin}/r/${code}/queue`);
