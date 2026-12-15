import { DatabaseSync } from 'node:sqlite';

export function openDb(path: string): DatabaseSync {
	const db = new DatabaseSync(path);
	db.exec('PRAGMA journal_mode = WAL');
	db.exec(`
		CREATE TABLE IF NOT EXISTS hosts (
			spotify_user_id TEXT PRIMARY KEY,
			display_name TEXT NOT NULL,
			access_token TEXT,
			refresh_token TEXT,
			expires_at INTEGER
		);
		CREATE TABLE IF NOT EXISTS rooms (
			id TEXT PRIMARY KEY,
			code TEXT NOT NULL UNIQUE,
			host_spotify_id TEXT NOT NULL,
			status TEXT NOT NULL CHECK (status IN ('not_started','live','paused','ended')),
			device_id TEXT,
			engine_json TEXT NOT NULL DEFAULT '{}',
			queue_json TEXT NOT NULL,
			updated_at INTEGER NOT NULL
		);
	`);
	return db;
}
