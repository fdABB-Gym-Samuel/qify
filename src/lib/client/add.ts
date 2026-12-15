import type { CatalogTrack } from '../types';
import { ApiError, post } from './api';
import { toast } from './toast.svelte';

/**
 * Adds a track to the room and shows the "Added" toast. Resolves to the new song's id (for
 * Undo), or null if the add failed, in which case a short note says so.
 */
export async function addTrack(code: string, track: CatalogTrack): Promise<string | null> {
	try {
		const { songId } = (await post(code, 'add', { uri: track.uri })) as { songId: string };
		toast.show({ kind: 'added', songId, artUrl: track.artUrl });
		return songId;
	} catch (e) {
		// A lost session is already sending us to the join page.
		if (!(e instanceof ApiError && e.error === 'unauthorized')) {
			toast.show({ kind: 'note', text: "Couldn’t add that. Try again." });
		}
		return null;
	}
}
