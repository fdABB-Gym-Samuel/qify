import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

const base = {
	ORIGIN: 'https://q.example/',
	SPOTIFY_CLIENT_ID: 'id',
	SPOTIFY_CLIENT_SECRET: 'sec',
	SESSION_SECRET: 's'
};

describe('config', () => {
	it('applies defaults and derives redirectUri', () => {
		expect(loadConfig(base)).toMatchObject({
			dbPath: './qify.db',
			market: 'US',
			redirectUri: 'https://q.example/auth/callback'
		});
	});
	it('reads DATABASE_PATH and SPOTIFY_MARKET', () => {
		expect(loadConfig({ ...base, DATABASE_PATH: '/x.db', SPOTIFY_MARKET: 'DE' })).toMatchObject({
			dbPath: '/x.db',
			market: 'DE'
		});
	});
	it.each(['ORIGIN', 'SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET', 'SESSION_SECRET'])(
		'throws when %s is empty or missing',
		(name) => {
			expect(() => loadConfig({ ...base, [name]: '' })).toThrow(name);
			const { [name as keyof typeof base]: _omit, ...rest } = base;
			expect(() => loadConfig(rest)).toThrow(name);
		}
	);
});
