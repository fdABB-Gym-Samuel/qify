import ArrowDown from '@lucide/svelte/icons/arrow-down';
import Trash2 from '@lucide/svelte/icons/trash-2';
import type { SongAction } from '../ui/SongMenu.svelte';
import type { SongView } from '../types';
import { ApiError, post } from './api';
import { laneFromView } from './lane';
import { createLaneEdits } from './lane-edits.svelte';
import type { RoomStore } from './room.svelte';
import { toast } from './toast.svelte';

/**
 * My lane with optimistic reorder and remove (Mine and Queue tabs), settled against each new
 * view from the server. Call during component init.
 */
export function useMyLane(room: RoomStore) {
	const serverLane = $derived(room.view ? laneFromView(room.view) : []);
	const edits = createLaneEdits<SongView>({
		serverLane: () => serverLane,
		send: (action, body) => post(room.code, action, body),
		onError(action, e) {
			if (e instanceof ApiError && e.error === 'unauthorized') return;
			const locked = e instanceof ApiError && e.error === 'locked';
			const text =
				action === 'reorder'
					? 'Couldn’t reorder. Try again.'
					: locked
						? 'It’s up next, so it stays.'
						: 'Couldn’t remove that. Try again.';
			toast.show({ kind: 'note', text });
		}
	});
	$effect(() => {
		void serverLane;
		edits.settle();
	});
	return edits;
}


/** Lets the song behind one of mine go first. The new order arrives with the next view. */
export async function letPass(code: string, songId: string): Promise<void> {
	try {
		await post(code, 'pass', { songId });
	} catch (e) {
		if (e instanceof ApiError && e.error === 'unauthorized') return;
		const locked = e instanceof ApiError && e.error === 'locked';
		toast.show({ kind: 'note', text: locked ? 'It’s up next, so it stays.' : 'Couldn’t move that. Try again.' });
	}
}

/** The ⋯ menu for one of my songs. Letting the next song go first needs a song behind it. */
export function songActions(
	room: RoomStore,
	edits: ReturnType<typeof useMyLane>,
	id: string
): SongAction[] {
	const last = room.view?.later.at(-1)?.id === id;
	return [
		...(last
			? []
			: [{ label: 'Let next song go first', icon: ArrowDown, run: () => letPass(room.code, id) }]),
		{ label: 'Remove from queue', icon: Trash2, danger: true, run: () => edits.remove(id) }
	];
}
