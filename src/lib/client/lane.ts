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
