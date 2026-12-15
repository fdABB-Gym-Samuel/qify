import { redirect } from '@sveltejs/kit';
import { randomBytes } from 'node:crypto';
import { getApp } from '../../../lib/server/app';
import { OAUTH_STATE_COOKIE } from '../../../lib/server/guard';
import { authorizeUrl } from '../../../lib/server/spotify/auth';


export const GET = ({ cookies }) => {
	const app = getApp();
	const state = randomBytes(16).toString('base64url');
	cookies.set(OAUTH_STATE_COOKIE, state, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: app.config.origin.startsWith('https:'),
		maxAge: 600
	});
	redirect(302, authorizeUrl(app.config, state), { external: true });
};
