import type { DatabaseSync } from 'node:sqlite';
import { SpotifyError, json, type Fetch } from './http';

export interface Tokens {
	accessToken: string;
	refreshToken: string;
	expiresAt: number;
}

export interface SpotifyAppConfig {
	clientId: string;
	clientSecret: string;
	redirectUri: string;
}

const SCOPES = [
	'user-read-playback-state',
	'user-modify-playback-state',
	'user-read-currently-playing'
].join(' ');

const TOKEN_URL = 'https://accounts.spotify.com/api/token';

export function authorizeUrl(app: SpotifyAppConfig, state: string): string {
	const q = new URLSearchParams({
		client_id: app.clientId,
		response_type: 'code',
		redirect_uri: app.redirectUri,
		scope: SCOPES,
		state
	});
	return `https://accounts.spotify.com/authorize?${q}`;
}

function basic(app: SpotifyAppConfig): string {
	return 'Basic ' + Buffer.from(`${app.clientId}:${app.clientSecret}`).toString('base64');
}

interface TokenResponse {
	access_token: string;
	refresh_token?: string;
	expires_in: number;
}

async function tokenRequest(
	app: SpotifyAppConfig,
	body: Record<string, string>,
	f: Fetch,
	now: () => number
): Promise<TokenResponse & { at: number }> {
	const at = now();
	try {
		const res = await json<TokenResponse>(f, TOKEN_URL, {
			method: 'POST',
			headers: {
				Authorization: basic(app),
				'Content-Type': 'application/x-www-form-urlencoded'
			},
			body: new URLSearchParams(body).toString()
		});
		return { ...res, at };
	} catch (e) {
		// invalid_grant / invalid_client: the stored credentials are no longer usable
		if (e instanceof SpotifyError && (e.status === 400 || e.status === 401))
			throw new SpotifyError('token request rejected', e.status, 'auth');
		throw e;
	}
}

export async function exchangeCode(
	app: SpotifyAppConfig,
	code: string,
	f: Fetch,
	now: () => number = Date.now
): Promise<Tokens> {
	const r = await tokenRequest(
		app,
		{ grant_type: 'authorization_code', code, redirect_uri: app.redirectUri },
		f,
		now
	);
	return {
		accessToken: r.access_token,
		refreshToken: r.refresh_token ?? '',
		expiresAt: r.at + r.expires_in * 1000
	};
}

/** Spotify may omit refresh_token; the old one is kept then. */
export async function refresh(
	app: SpotifyAppConfig,
	refreshToken: string,
	f: Fetch,
	now: () => number = Date.now
): Promise<Tokens> {
	const r = await tokenRequest(app, { grant_type: 'refresh_token', refresh_token: refreshToken }, f, now);
	return {
		accessToken: r.access_token,
		refreshToken: r.refresh_token ?? refreshToken,
		expiresAt: r.at + r.expires_in * 1000
	};
}

export async function getMe(
	accessToken: string,
	f: Fetch
): Promise<{ id: string; display_name: string }> {
	const me = await json<{ id: string; display_name?: string | null }>(
		f,
		'https://api.spotify.com/v1/me',
		{ headers: { Authorization: `Bearer ${accessToken}` } }
	);
	return { id: me.id, display_name: me.display_name || me.id };
}

const SKEW_MS = 60_000;

export class HostTokens {
	constructor(
		private db: DatabaseSync,
		private app: SpotifyAppConfig,
		private fetch: Fetch,
		private now: () => number = Date.now
	) {}

	save(hostId: string, displayName: string, t: Tokens): void {
		this.db
			.prepare(
				`INSERT INTO hosts (spotify_user_id, display_name, access_token, refresh_token, expires_at)
				 VALUES (?, ?, ?, ?, ?)
				 ON CONFLICT(spotify_user_id) DO UPDATE SET display_name = excluded.display_name,
				   access_token = excluded.access_token, refresh_token = excluded.refresh_token,
				   expires_at = excluded.expires_at`
			)
			.run(hostId, displayName, t.accessToken, t.refreshToken, t.expiresAt);
	}

	async accessToken(hostId: string): Promise<string> {
		const row = this.db
			.prepare('SELECT access_token, refresh_token, expires_at FROM hosts WHERE spotify_user_id = ?')
			.get(hostId) as
			| { access_token: string | null; refresh_token: string | null; expires_at: number | null }
			| undefined;
		if (!row?.refresh_token) throw new SpotifyError(`unknown host ${hostId}`, 401, 'auth');
		if (row.access_token && row.expires_at && row.expires_at - SKEW_MS > this.now())
			return row.access_token;
		const t = await refresh(this.app, row.refresh_token, this.fetch, this.now);
		this.db
			.prepare(
				'UPDATE hosts SET access_token = ?, refresh_token = ?, expires_at = ? WHERE spotify_user_id = ?'
			)
			.run(t.accessToken, t.refreshToken, t.expiresAt, hostId);
		return t.accessToken;
	}
}
