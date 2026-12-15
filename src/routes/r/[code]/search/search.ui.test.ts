import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CatalogTrack, SearchResult } from '../../../../lib/types';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/r/ABCD/search?q=first&kind=all') } }));
vi.mock('../../../../lib/client/room.svelte', () => ({ useRoom: () => ({ code: 'ABCD', view: null }) }));
vi.mock('../../../../lib/client/add', () => ({ addTrack: vi.fn() }));

type Pending = { q: string; resolve: (r: SearchResult) => void; reject: (e: unknown) => void };
const calls: Pending[] = [];
vi.mock('../../../../lib/client/catalog', () => ({
	peekCatalog: () => undefined,
	// Never aborts by itself, like a cached answer or a response that beat the abort.
	getCatalog: (_f: unknown, _kind: string, params: { q: string }) =>
		new Promise<SearchResult>((resolve, reject) => calls.push({ q: params.q, resolve, reject }))
}));

const { default: Search } = await import('./+page.svelte');

const track = (title: string): CatalogTrack => ({
	uri: `spotify:track:${title}`,
	id: title,
	title,
	artists: 'Someone',
	artUrl: null,
	durationMs: 180_000,
	albumId: null
});
const results = (title: string): SearchResult => ({ tracks: [track(title)], items: [] });
const settle = async () => {
	await Promise.resolve();
	await tick();
};

afterEach(() => {
	calls.length = 0;
	vi.useRealTimers();
});

describe('Search page', () => {
	it('ignores an older search that answers after a newer one', async () => {
		vi.useFakeTimers();
		render(Search);
		await tick();
		expect(calls.map((c) => c.q)).toEqual(['first']);

		await fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'second' } });
		await vi.advanceTimersByTimeAsync(300);
		expect(calls.map((c) => c.q)).toEqual(['first', 'second']);

		calls[1].resolve(results('Second song'));
		await settle();
		calls[0].resolve(results('First song'));
		await settle();

		expect(screen.queryByText('Second song')).not.toBeNull();
		expect(screen.queryByText('First song')).toBeNull();
	});

	it('ignores an older search that fails after a newer one answered', async () => {
		vi.useFakeTimers();
		render(Search);
		await tick();
		await fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'second' } });
		await vi.advanceTimersByTimeAsync(300);

		calls[1].resolve(results('Second song'));
		await settle();
		calls[0].reject(new Error('network'));
		await settle();

		expect(screen.queryByText('Second song')).not.toBeNull();
		expect(screen.queryByText('Couldn’t search right now')).toBeNull();
	});

	it('shows artists and albums under All, after a few songs', async () => {
		render(Search);
		await tick();
		const item = (kind: 'artist' | 'album', name: string) => ({ kind, id: name, name, subtitle: '', artUrl: null });
		calls[0].resolve({
			tracks: ['s1', 's2', 's3', 's4', 's5', 's6', 's7'].map(track),
			items: [item('artist', 'Band'), item('album', 'Record One'), item('album', 'Record Two')]
		});
		await settle();

		expect(screen.getByRole('heading', { name: 'Albums' })).toBeTruthy();
		expect(screen.getByRole('heading', { name: 'Artists' })).toBeTruthy();
		expect(screen.getByText('Record One')).toBeTruthy();
		expect(screen.getByText('Record Two')).toBeTruthy();
		expect(screen.getByText('Band')).toBeTruthy();
		expect(screen.queryByText('s5')).not.toBeNull();
		expect(screen.queryByText('s6')).toBeNull();
	});
});
