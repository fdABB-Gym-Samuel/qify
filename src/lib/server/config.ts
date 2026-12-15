// Kit 3 deprecates $env/dynamic/private (and ships no types for it); the node adapter
// exposes process.env at runtime, so read it directly.
const env = process.env;

export interface Config {
	clientId: string;
	clientSecret: string;
	origin: string;
	redirectUri: string;
	sessionSecret: string;
	dbPath: string;
}

export function config(): Config {
	const origin = (env.ORIGIN ?? 'http://localhost:5173').replace(/\/$/, '');
	return {
		clientId: env.SPOTIFY_CLIENT_ID ?? '',
		clientSecret: env.SPOTIFY_CLIENT_SECRET ?? '',
		origin,
		redirectUri: `${origin}/auth/callback`,
		sessionSecret: env.SESSION_SECRET ?? '',
		dbPath: env.DB_PATH ?? 'qify.db'
	};
}
