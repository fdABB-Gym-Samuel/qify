import type { Handle } from '@sveltejs/kit/hooks';
import { getApp, memberFromCookie, SESSION_COOKIE } from './lib/server/app';

// Boots the app (and resumes engines for live rooms) when the server starts.
export const init = () => {
	getApp();
};

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.member = memberFromCookie(getApp(), event.cookies.get(SESSION_COOKIE));
	return resolve(event);
};
