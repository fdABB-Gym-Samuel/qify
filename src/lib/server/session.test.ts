import { describe, expect, it } from 'vitest';
import { sign, verify } from './session';

describe('session', () => {
	it('round trips', () => {
		expect(verify(sign('r1', 'm1', 's'), 's')).toEqual({ roomId: 'r1', memberId: 'm1' });
	});
	it('rejects tampering, wrong secret and malformed values', () => {
		const c = sign('r1', 'm1', 's');
		expect(verify(c.replace('m1', 'm2'), 's')).toBeNull();
		expect(verify(c.slice(0, -2) + 'xx', 's')).toBeNull();
		expect(verify(c, 'other')).toBeNull();
		expect(verify('garbage', 's')).toBeNull();
		expect(verify('', 's')).toBeNull();
		expect(verify('a.b.c.d', 's')).toBeNull();
	});
});
