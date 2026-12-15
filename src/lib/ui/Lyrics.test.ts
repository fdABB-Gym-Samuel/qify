import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const nav = vi.hoisted(() => ({ state: {} as { lyrics?: boolean } }));
vi.mock('$app/state', () => ({
	page: {
		get state() {
			return nav.state;
		}
	}
}));
vi.mock('$app/navigation', () => ({ pushState: vi.fn((_url: string, s: { lyrics?: boolean }) => (nav.state = s)) }));

const { default: Lyrics } = await import('./Lyrics.svelte');

const song = (id: string) => ({ id, title: `Song ${id}`, artists: 'Someone', artUrl: null, durationMs: 200_000 });
const answer = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body)));
const settle = async () => {
	for (let i = 0; i < 4; i++) await Promise.resolve();
	await tick();
};

beforeEach(() => {
	Element.prototype.scrollTo = vi.fn();
});
afterEach(() => {
	vi.unstubAllGlobals();
	nav.state = {};
});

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

	it('opens full screen from the card', async () => {
		vi.stubGlobal('fetch', answer({ instrumental: false, plain: 'Line one', synced: null }));
		render(Lyrics, { song: song('d'), progressMs: 0 });
		await settle();
		expect(screen.queryByRole('dialog')).toBeNull();
		await fireEvent.click(screen.getByRole('button', { name: 'Full screen lyrics' }));
		const { pushState } = await import('$app/navigation');
		expect(pushState).toHaveBeenCalledWith('', { lyrics: true });
	});
});
