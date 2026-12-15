import { describe, expect, it } from 'vitest';
import { formatDuration, formatEta } from './format';

describe('formatDuration', () => {
	it('formats minutes and zero-padded seconds', () => {
		expect(formatDuration(593_000)).toBe('9:53');
		expect(formatDuration(257_000)).toBe('4:17');
		expect(formatDuration(5_000)).toBe('0:05');
	});

	it('drops partial seconds', () => {
		expect(formatDuration(593_999)).toBe('9:53');
	});

	it('shows hours for long tracks', () => {
		expect(formatDuration(3_723_000)).toBe('1:02:03');
	});

	it('treats zero, negative and non-finite values as 0:00', () => {
		expect(formatDuration(0)).toBe('0:00');
		expect(formatDuration(-1_000)).toBe('0:00');
		expect(formatDuration(Number.NaN)).toBe('0:00');
	});
});

describe('formatEta', () => {
	it('says "next" under a minute', () => {
		expect(formatEta(0)).toBe('next');
		expect(formatEta(59_999)).toBe('next');
		expect(formatEta(-5)).toBe('next');
	});

	it('rounds up to whole minutes', () => {
		expect(formatEta(60_000)).toBe('~1 min');
		expect(formatEta(60_001)).toBe('~2 min');
		expect(formatEta(13 * 60_000 + 1)).toBe('~14 min');
		expect(formatEta(14 * 60_000)).toBe('~14 min');
	});

	it('handles fractional milliseconds', () => {
		expect(formatEta(840_000.5)).toBe('~15 min');
	});
});
