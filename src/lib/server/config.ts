import { existsSync } from 'node:fs';

export interface Config {
	clientId: string;
	clientSecret: string;
	origin: string;
	redirectUri: string;
	sessionSecret: string;
	dbPath: string;
	market: string;
}

/** Pure: builds config from an env map. Throws a clear error for missing required vars. */
export function loadConfig(env: Record<string, string | undefined>): Config {
	const required = (name: string): string => {
		const v = env[name];
		if (!v) throw new Error(`Missing required environment variable ${name}`);
		return v;
	};
	const origin = required('ORIGIN').replace(/\/$/, '');
	return {
		clientId: required('SPOTIFY_CLIENT_ID'),
		clientSecret: required('SPOTIFY_CLIENT_SECRET'),
		origin,
		redirectUri: `${origin}/auth/callback`,
		sessionSecret: required('SESSION_SECRET'),
		dbPath: env.DATABASE_PATH || './qify.db',
		market: env.SPOTIFY_MARKET || 'US'
	};
}

let envLoaded = false;

// Kit 3 deprecates $env/dynamic/private (and ships no types for it); the node adapter
// exposes process.env at runtime, so read it directly. `vite dev` does not load .env
// into process.env, so do it once outside production.
export function config(): Config {
	if (!envLoaded) {
		envLoaded = true;
		if (process.env.NODE_ENV !== 'production' && existsSync('.env')) process.loadEnvFile('.env');
	}
	return loadConfig(process.env);
}
