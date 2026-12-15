import { render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Lyrics from './Lyrics.svelte';

const song = (id: string) => ({ id, title: `Song ${id}`, artists: 'Someone', durationMs: 200_000 });
const answer = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body)));
const settle = async () => {
	for (let i = 0; i < 4; i++) await Promise.resolve();
	await tick();
};

beforeEach(() => {
	Element.prototype.scrollTo = vi.fn();
});
afterEach(() => vi.unstubAllGlobals());

describe('Lyrics', () => {
	it('lights up the line being sung', async () => {
		vi.stubGlobal('fetch', answer({ instrumental: false, plain: 'x', synced: [
			{ ms: 1000, text: 'One' },
			{ ms: 5000, text: '' },
			{ ms: 9000, text: 'Three' }
		] }));
		const r = render(Lyrics, { song: song('a'), progressMs: 6000 });
		await settle();
		expect(screen.getByRole('heading', { name: 'Lyrics' })).toBeTruthy();
		expect(screen.getByText('♪').getAttribute('aria-current')).toBe('true');
		await r.rerender({ song: song('a'), progressMs: 9500 });
		expect(screen.getByText('Three').getAttribute('aria-current')).toBe('true');
	});

	it('shows plain lyrics when there are no timed ones', async () => {
		vi.stubGlobal('fetch', answer({ instrumental: false, plain: 'Line one\nLine two', synced: null }));
		render(Lyrics, { song: song('b'), progressMs: 0 });
		await settle();
		expect(screen.getByText('Line two')).toBeTruthy();
	});

	it('shows nothing when the song has no lyrics', async () => {
		vi.stubGlobal('fetch', answer(null));
		render(Lyrics, { song: song('c'), progressMs: 0 });
		await settle();
		expect(screen.queryByRole('heading', { name: 'Lyrics' })).toBeNull();
	});
});
