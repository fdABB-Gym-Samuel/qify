import { fail, redirect } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { getApp } from '../../../lib/server/app';
import { setSession } from '../../../lib/server/guard';
import { SESSION_COOKIE, verify } from '../../../lib/server/session';

function liveRoom(code: string) {
	const room = getApp().hub.findByCode(code);
	if (!room || room.status === 'ended') redirect(302, '/?gone=1');
	return room;
}

export const load = ({ params }) => ({ code: liveRoom(params.code).code });

export const actions = {
	default: async ({ request, params, cookies }) => {
		const app = getApp();
		const room = liveRoom(params.code);
		const name = String((await request.formData()).get('name') ?? '').trim();
		if (name.length < 1 || name.length > 24)
			return fail(400, { error: 'Name must be 1 to 24 characters', name });

		// A cookie that already belongs to this room rejoins as the same member (restores `committed`).
		const prev = verify(cookies.get(SESSION_COOKIE), app.config.sessionSecret);
		const existing = prev?.roomId === room.id ? room.queue.members[prev.memberId] : undefined;
		const memberId = existing?.id ?? randomUUID();
		app.hub.dispatch(room.id, {
			type: 'join',
			memberId,
			name,
			isHost: existing?.isHost ?? false
		});
		app.runner.poke(room.id);
		setSession(app, cookies, room.id, memberId);
		redirect(302, `/r/${room.code}/queue`);
	}
};
