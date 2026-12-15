import { describe, expect, it } from 'vitest';
import { openDb } from '../db';
import { HostTokens, authorizeUrl, exchangeCode, getMe, refresh } from './auth';
import { fakeFetch, j } from './helpers';

const app = { clientId: 'id', clientSecret: 'sec', redirectUri: 'http://x/auth/callback' };

describe('auth', () => {
	it('authorizeUrl carries state, redirect and scopes', () => {
		const u = new URL(authorizeUrl(app, 'st'));
		expect(u.searchParams.get('state')).toBe('st');
		expect(u.searchParams.get('redirect_uri')).toBe(app.redirectUri);
		expect(u.searchParams.get('scope')).toContain('user-modify-playback-state');
	});

	it('exchangeCode and refresh keep old refresh token when omitted', async () => {
		const { fetch, calls } = fakeFetch(() => j({ access_token: 'A', expires_in: 100 }));
		expect(await exchangeCode(app, 'code', fetch, () => 1000)).toMatchObject({ accessToken: 'A', expiresAt: 101_000 });
		expect(calls[0].body).toContain('grant_type=authorization_code');
		expect(await refresh(app, 'OLD', fetch, () => 0)).toEqual({ accessToken: 'A', refreshToken: 'OLD', expiresAt: 100_000 });
	});

	it('getMe', async () => {
		const { fetch } = fakeFetch(() => j({ id: 'u', display_name: null }));
		expect(await getMe('tok', fetch)).toEqual({ id: 'u', display_name: 'u' });
	});

	it('HostTokens refreshes when expiring and persists', async () => {
		let now = 0;
		const { fetch, calls } = fakeFetch(() => j({ access_token: 'NEW', expires_in: 3600 }));
		const db = openDb(':memory:');
		const ht = new HostTokens(db, app, fetch, () => now);
		ht.save('h', 'Host', { accessToken: 'OLDA', refreshToken: 'R', expiresAt: 200_000 });
		expect(await ht.accessToken('h')).toBe('OLDA');
		expect(calls.length).toBe(0);
		now = 150_000; // within 60s of expiry
		expect(await ht.accessToken('h')).toBe('NEW');
		const row = db.prepare('SELECT * FROM hosts WHERE spotify_user_id = ?').get('h') as Record<string, unknown>;
		expect(row).toMatchObject({ access_token: 'NEW', refresh_token: 'R', expires_at: 150_000 + 3600_000, display_name: 'Host' });
		expect(await ht.accessToken('h')).toBe('NEW');
		expect(calls.length).toBe(1);
	});
});

describe('auth failures map to reason auth', () => {
	it('token endpoint 400 invalid_grant', async () => {
		const { fetch } = fakeFetch(() => j({ error: 'invalid_grant' }, 400));
		await expect(refresh(app, 'R', fetch)).rejects.toMatchObject({ reason: 'auth' });
	});
	it('unknown host', async () => {
		const { fetch } = fakeFetch(() => j({}));
		const ht = new HostTokens(openDb(':memory:'), app, fetch);
		await expect(ht.accessToken('nobody')).rejects.toMatchObject({ reason: 'auth' });
	});
});
