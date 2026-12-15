import { randomInt, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { apply, type QueueEvent } from './queue/reducer';
import { emptyQueue, type QueueState } from './queue/types';
import { buildView } from './view';
import { initialEngine, normalizeEngine, sameDurableEngine, type EngineState } from './engine/plan';
import type { RoomView } from '../types';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export type RoomStatus = RoomView['status'];

export interface NowPlaying {
	trackUri: string;
	title: string;
	artists: string;
	artUrl: string | null;
	durationMs: number;
	progressMs: number;
	at: number;
}

export interface Room {
	id: string;
	code: string;
	hostSpotifyId: string;
	status: RoomStatus;
	deviceId: string | null;
	/** Last device name Spotify reported; in memory only. */
	deviceName: string | null;
	engine: EngineState;
	engineError: RoomView['engineError'];
	queue: QueueState;
	nowPlaying: NowPlaying | null;
}

type Row = {
	id: string;
	code: string;
	host_spotify_id: string;
	status: RoomStatus;
	device_id: string | null;
	engine_json: string;
	queue_json: string;
};

type Sub = { memberId: string; push: (v: RoomView) => void };

export class RoomHub {
	private rooms = new Map<string, Room>();
	private subs = new Map<string, Set<Sub>>();

	constructor(
		private db: DatabaseSync,
		private now: () => number
	) {}

	createRoom(hostSpotifyId: string, hostName: string) {
		const row = this.db
			.prepare("SELECT id FROM rooms WHERE host_spotify_id = ? AND status != 'ended'")
			.get(hostSpotifyId) as { id: string } | undefined;
		if (row) {
			const room = this.get(row.id)!;
			const host = Object.values(room.queue.members).find((m) => m.isHost);
			if (host) return { roomId: room.id, code: room.code, memberId: host.id };
		}
		this.db
			.prepare(
				`INSERT INTO hosts (spotify_user_id, display_name) VALUES (?, ?)
				 ON CONFLICT(spotify_user_id) DO UPDATE SET display_name = excluded.display_name`
			)
			.run(hostSpotifyId, hostName);
		const memberId = randomUUID();
		const room: Room = {
			id: randomUUID(),
			code: this.newCode(),
			hostSpotifyId,
			status: 'not_started',
			deviceId: null,
			deviceName: null,
			engine: initialEngine(),
			engineError: null,
			queue: apply(emptyQueue(), { type: 'join', memberId, name: hostName, isHost: true }),
			nowPlaying: null
		};
		this.rooms.set(room.id, room);
		this.save(room);
		return { roomId: room.id, code: room.code, memberId };
	}

	findByCode(code: string): Room | null {
		const row = this.db.prepare('SELECT id FROM rooms WHERE code = ?').get(code.toUpperCase()) as
			| { id: string }
			| undefined;
		return row ? this.get(row.id) : null;
	}

	get(roomId: string): Room | null {
		const cached = this.rooms.get(roomId);
		if (cached) return cached;
		const row = this.db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId) as unknown as
			| Row
			| undefined;
		if (!row) return null;
		const room: Room = {
			id: row.id,
			code: row.code,
			hostSpotifyId: row.host_spotify_id,
			status: row.status,
			deviceId: row.device_id,
			deviceName: null,
			engine: normalizeEngine(JSON.parse(row.engine_json)),
			engineError: null,
			queue: JSON.parse(row.queue_json),
			nowPlaying: null
		};
		this.rooms.set(room.id, room);
		return room;
	}

	dispatch(roomId: string, ev: QueueEvent): void {
		const room = this.must(roomId);
		room.queue = apply(room.queue, ev); // throws QueueError, leaving state untouched
		this.save(room);
		this.broadcast(room);
	}

	update(
		roomId: string,
		patch: Partial<
			Pick<Room, 'status' | 'deviceId' | 'deviceName' | 'engine' | 'engineError' | 'nowPlaying'>
		>
	): void {
		const room = this.must(roomId);
		// Engine ticks call this every 1–3 s; only touch the DB when something durable changed.
		const persist = (Object.keys(patch) as (keyof typeof patch)[]).some((k) => {
			if (k === 'nowPlaying' || k === 'engineError' || k === 'deviceName') return false;
			if (k === 'engine') return !sameDurableEngine(room.engine, patch.engine!);
			return true;
		});
		Object.assign(room, patch);
		if (persist) this.save(room);
		this.broadcast(room);
	}

	view(roomId: string, memberId: string): RoomView {
		return buildView(this.must(roomId), memberId, this.now());
	}

	subscribe(roomId: string, memberId: string, push: (v: RoomView) => void): () => void {
		const sub: Sub = { memberId, push };
		let set = this.subs.get(roomId);
		if (!set) this.subs.set(roomId, (set = new Set()));
		set.add(sub);
		return () => {
			set.delete(sub);
		};
	}

	/** Rooms the engine watches: every room that has not ended. */
	openRoomIds(): string[] {
		const rows = this.db
			.prepare("SELECT id FROM rooms WHERE status <> 'ended'")
			.all() as { id: string }[];
		return rows.map((r) => r.id);
	}

	private must(roomId: string): Room {
		const room = this.get(roomId);
		if (!room) throw new Error(`room not found: ${roomId}`);
		return room;
	}

	private newCode(): string {
		for (;;) {
			let code = '';
			for (let i = 0; i < 4; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
			if (!this.db.prepare('SELECT 1 FROM rooms WHERE code = ?').get(code)) return code;
		}
	}

	private save(room: Room): void {
		this.db.exec('BEGIN');
		try {
			this.db
				.prepare(
					`INSERT INTO rooms (id, code, host_spotify_id, status, device_id, engine_json, queue_json, updated_at)
					 VALUES (?, ?, ?, ?, ?, ?, ?, ?)
					 ON CONFLICT(id) DO UPDATE SET status = excluded.status, device_id = excluded.device_id,
					   engine_json = excluded.engine_json, queue_json = excluded.queue_json,
					   updated_at = excluded.updated_at`
				)
				.run(
					room.id,
					room.code,
					room.hostSpotifyId,
					room.status,
					room.deviceId,
					JSON.stringify(room.engine),
					JSON.stringify(room.queue),
					this.now()
				);
			this.db.exec('COMMIT');
		} catch (e) {
			this.db.exec('ROLLBACK');
			throw e;
		}
	}

	private broadcast(room: Room): void {
		const set = this.subs.get(room.id);
		for (const sub of [...(set ?? [])]) {
			try {
				sub.push(buildView(room, sub.memberId, this.now()));
			} catch {
				// A dead subscriber (e.g. closed SSE stream) must not fail the mutation or starve others.
				set?.delete(sub);
			}
		}
	}
}
