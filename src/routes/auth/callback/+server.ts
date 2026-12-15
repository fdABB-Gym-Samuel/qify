import { redirect } from '@sveltejs/kit';
import { getApp } from '../../../lib/server/app';
import { OAUTH_STATE_COOKIE, setSession } from '../../../lib/server/guard';
import { exchangeCode, getMe } from '../../../lib/server/spotify/auth';

export const GET = async ({ url, cookies }) => {
	const app = getApp();
	const expected = cookies.get(OAUTH_STATE_COOKIE);
	cookies.delete(OAUTH_STATE_COOKIE, { path: '/' });
	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');
	if (!code || !state || !expected || state !== expected) redirect(302, '/?error=auth');

	let created;
	try {
		const tokens = await exchangeCode(app.config, code, app.fetch, app.now);
		const me = await getMe(tokens.accessToken, app.fetch);
		app.tokens.save(me.id, me.display_name, tokens);
		created = app.hub.createRoom(me.id, me.display_name);
		// Watch Spotify from the start: music the host plays there makes the room live.
		app.runner.start(created.roomId);
	} catch (e) {
		console.error('auth callback failed', e);
		redirect(302, '/?error=auth');
	}
	setSession(app, cookies, created.roomId, created.memberId);
	redirect(302, `/r/${created.code}/queue`);
};
