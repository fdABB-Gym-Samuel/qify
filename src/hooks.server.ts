import type { Handle } from '@sveltejs/kit/hooks';
import { dev } from '$app/env';
import { getApp, memberFromCookie, SESSION_COOKIE } from './lib/server/app';
import { useFakeCatalog } from './lib/server/dev-catalog';
import { applySeedNowPlaying } from './lib/server/dev-seed';

// Boots the app (and resumes engines for live rooms) when the server starts.
export const init = () => {
	getApp();
};

export const handle: Handle = async ({ event, resolve }) => {
	const app = getApp();
	// Dev only; `dev` is a build-time constant, so builds drop this and both modules.
	if (dev) {
		applySeedNowPlaying(app);
		useFakeCatalog(app);
	}
	event.locals.member = memberFromCookie(app, event.cookies.get(SESSION_COOKIE));
	return resolve(event);
};
