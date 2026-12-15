import { createHmac, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'qify_session';

function mac(payload: string, secret: string): string {
	return createHmac('sha256', secret).update(payload).digest('base64url');
}

export function sign(roomId: string, memberId: string, secret: string): string {
	const payload = `${roomId}.${memberId}`;
	return `${payload}.${mac(payload, secret)}`;
}

export function verify(
	cookie: string | undefined | null,
	secret: string
): { roomId: string; memberId: string } | null {
	if (!cookie) return null;
	const parts = cookie.split('.');
	if (parts.length !== 3) return null;
	const [roomId, memberId, sig] = parts;
	if (!roomId || !memberId || !sig) return null;
	const expected = Buffer.from(mac(`${roomId}.${memberId}`, secret));
	const got = Buffer.from(sig);
	if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
	return { roomId, memberId };
}
