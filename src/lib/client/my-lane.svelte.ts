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

