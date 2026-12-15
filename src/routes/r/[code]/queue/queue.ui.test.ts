import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { RoomView, SongView } from '../../../../lib/types';

const room: { code: string; view: RoomView | null; progressMs: number; setLiked: () => Promise<void> } = {
	code: 'ABCD',
	view: null,
	progressMs: 0,
	setLiked: async () => {}
};
vi.mock('../../../../lib/client/room.svelte', () => ({ useRoom: () => room }));
const post = vi.fn(async () => ({}));
vi.mock('../../../../lib/client/api', () => ({ ApiError: class extends Error {}, post }));

// jsdom has no Web Animations; the sheet's transitions only need something that finishes.
Element.prototype.animate ??= function () {
	const a = { onfinish: null as null | (() => void), cancel() {}, currentTime: 0 };
	setTimeout(() => a.onfinish?.());
	return a as unknown as Animation;
};

const { default: Queue } = await import('./+page.svelte');

const song = (id: string, over: Partial<SongView> = {}): SongView => ({
	id,
	trackUri: `spotify:track:${id}`,
	title: `Song ${id}`,
	artists: 'Someone',
	artUrl: null,
	durationMs: 200_000,
	adder: { id: 'me', name: 'Me' },
	likeCount: 0,
	likedByMe: false,
	mine: true,
	etaMs: 400_000,
	locked: false,
	orphan: false,
	...over
});
const other = (id: string) => song(id, { mine: false, adder: { id: 'bob', name: 'Bob' } });

const view = (over: Partial<RoomView>): RoomView => ({
	code: 'ABCD',
	status: 'live',
	engineError: null,
	device: null,
	now: null,
	upNext: null,
	later: [],
	members: [{ id: 'me', name: 'Me', isHost: false }],
	me: { id: 'me', isHost: false, nextEtaMs: 0 },
	...over
});

describe('Queue page', () => {
	it('my songs get a grip and a menu; other people’s get a like button', () => {
		room.view = view({ later: [song('a'), other('x')] });
		render(Queue);
		expect(screen.queryByLabelText('Reorder Song a')).not.toBeNull();
		expect(screen.queryByRole('button', { name: 'More for Song a' })).not.toBeNull();
		expect(screen.queryByLabelText('Reorder Song x')).toBeNull();
		expect(screen.queryByRole('button', { name: 'Like Song x' })).not.toBeNull();
		expect(screen.queryByRole('button', { name: 'More for Song x' })).toBeNull();
	});

	it('removes my song from the ⋯ menu', async () => {
		room.view = view({ later: [song('a'), other('x')] });
		render(Queue);
		await fireEvent.click(screen.getByRole('button', { name: 'More for Song a' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Remove from queue' }));
		expect(post).toHaveBeenCalledWith('ABCD', 'remove', { songId: 'a' });
	});

	it('lets the next song go first from the ⋯ menu, unless nothing is behind mine', async () => {
		room.view = view({ later: [song('a'), other('x'), song('b')] });
		render(Queue);
		await fireEvent.click(screen.getByRole('button', { name: 'More for Song b' }));
		expect(screen.queryByRole('button', { name: 'Let next song go first' })).toBeNull();
		await fireEvent.keyDown(window, { key: 'Escape' });
		await fireEvent.click(screen.getByRole('button', { name: 'More for Song a' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Let next song go first' }));
		expect(post).toHaveBeenCalledWith('ABCD', 'pass', { songId: 'a' });
	});

	it('my locked up-next song can be neither moved nor removed', () => {
		room.view = view({ upNext: song('n', { locked: true }), later: [other('x')] });
		render(Queue);
		expect(screen.queryByLabelText('Reorder Song n')).toBeNull();
		expect(screen.queryByRole('button', { name: 'More for Song n' })).toBeNull();
	});
});
