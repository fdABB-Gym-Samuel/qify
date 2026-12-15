import { redirect, type Cookies } from '@sveltejs/kit';
import type { App } from './app';
import type { Room } from './rooms';
import { SESSION_COOKIE, sign } from './session';

export const THIRTY_DAYS = 60 * 60 * 24 * 30;
export const OAUTH_STATE_COOKIE = 'qify_oauth_state';

export function setSession(app: App, cookies: Cookies, roomId: string, memberId: string): void {
	cookies.set(SESSION_COOKIE, sign(roomId, memberId, app.config.sessionSecret), {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: app.config.origin.startsWith('https:'),
		maxAge: THIRTY_DAYS
	});
}

/** Resolves `/r/{code}/*` access or throws a redirect (gone, or to the join page). */
export function requireMember(
	app: App,
	code: string,
	locals: App.Locals
): { room: Room; memberId: string; isHost: boolean } {
	const room = app.hub.findByCode(code);
	if (!room || room.status === 'ended') redirect(302, '/?gone=1');
	const m = locals.member;
	if (!m || m.roomId !== room.id) redirect(302, `/join/${room.code}`);
	return { room, memberId: m.memberId, isHost: !!room.queue.members[m.memberId]?.isHost };
}
