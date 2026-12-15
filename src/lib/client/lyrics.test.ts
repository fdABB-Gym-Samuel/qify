import { describe, expect, it } from 'vitest';
import { lineAt } from './lyrics';

const lines = [
	{ ms: 1000, text: 'a' },
	{ ms: 3000, text: 'b' },
	{ ms: 3000, text: 'c' },
	{ ms: 8000, text: 'd' }
];

describe('lineAt', () => {
	it('is -1 before the first line', () => {
		expect(lineAt(lines, 0)).toBe(-1);
		expect(lineAt([], 5000)).toBe(-1);
	});
	it('is the last line that has started', () => {
		expect(lineAt(lines, 1000)).toBe(0);
		expect(lineAt(lines, 2999)).toBe(0);
		expect(lineAt(lines, 3000)).toBe(2);
		expect(lineAt(lines, 99_999)).toBe(3);
	});
});
