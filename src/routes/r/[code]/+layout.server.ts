import { getApp } from '../../../lib/server/app';
import { requireMember } from '../../../lib/server/guard';

export const load = ({ params, locals }) => {
	const app = getApp();
	const { room, memberId, isHost } = requireMember(app, params.code, locals);
	return { code: room.code, memberId, isHost };
};
