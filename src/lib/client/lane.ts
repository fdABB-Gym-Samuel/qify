import type { RoomView, SongView } from '../types';

/**
 * My lane as the Mine tab shows it: my queued songs that can still be moved or removed, in
 * the order they will play. The locked "up next" song has left the lane, and so has any song
 * kept for its likers after I left the room (an orphan), so neither is here.
 */
export function laneFromView(view: RoomView): SongView[] {
	const nextId = view.upNext?.id;
	return view.later.filter((s) => s.mine && !s.locked && !s.orphan && s.id !== nextId);
}

/**
 * The merged queue with my songs shown in my lane's (pending) order: a reorder only changes
 * which of my songs fills each of my slots. Each slot keeps its own ETA.
 */
export function withMyOrder(later: SongView[], lane: SongView[]): SongView[] {
	const mine = new Set(lane.map((s) => s.id));
	let k = 0;
	return later.map((s) =>
		mine.has(s.id) && k < lane.length ? { ...lane[k++], etaMs: s.etaMs } : s
	);
}
