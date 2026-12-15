import { render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { RoomView, SongView } from '../../../../lib/types';

const room: { code: string; view: RoomView | null } = { code: 'ABCD', view: null };
vi.mock('../../../../lib/client/room.svelte', () => ({ useRoom: () => room }));
vi.mock('../../../../lib/client/api', () => ({ ApiError: class extends Error {}, post: vi.fn() }));

const { default: Mine } = await import('./+page.svelte');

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

const card = () => screen.queryByRole('region', { name: 'Your next song' });

describe('Mine page', () => {
	it('shows only the empty state when nothing of theirs is queued', () => {
		room.view = view({ me: { id: 'me', isHost: false, nextEtaMs: 0 } });
		render(Mine);
		expect(card()).toBeNull();
		expect(screen.queryByText('Nothing of yours in the queue')).not.toBeNull();
	});

	it('shows when their next song plays, above their songs', () => {
		room.view = view({
			upNext: song('other', { mine: false, locked: true, adder: { id: 'x', name: 'X' } }),
			later: [song('a', { etaMs: 200_000 })],
			me: { id: 'me', isHost: false, nextEtaMs: 200_000 }
		});
		render(Mine);
		expect(card()?.textContent).toContain('Your next song plays in');
		expect(card()?.textContent).toContain('~4 min');
		expect(screen.queryByText('Song a')).not.toBeNull();
		expect(screen.queryByText('Nothing of yours in the queue')).toBeNull();
	});

	it('keeps the card when their only song is locked up next, with no empty list', () => {
		room.view = view({
			upNext: song('n', { locked: true, etaMs: 0 }),
			me: { id: 'me', isHost: false, nextEtaMs: 0 }
		});
		render(Mine);
		expect(card()?.textContent).toContain('Next');
		expect(screen.queryByText('Nothing of yours in the queue')).toBeNull();
		expect(screen.queryByText('In the queue')).toBeNull();
	});
});
