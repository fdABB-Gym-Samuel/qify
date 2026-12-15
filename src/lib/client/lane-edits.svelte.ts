import { SvelteSet } from 'svelte/reactivity';

const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * Optimistic edits to my lane (Mine tab): reorder and remove show at once and settle against
 * the server's view. Call `settle()` whenever the server lane changes (from an `$effect`).
 *
 * - A reorder keeps its order until the server's lane agrees, or until the first view after
 *   the request succeeded. A failure rolls back to the server's order, unless a newer reorder
 *   has started since.
 * - A removed song stays in `lane` (marked by `isRemoving`, so it can fold away) until the
 *   server drops it; a failure brings it back.
 */
export function createLaneEdits<T extends { id: string }>(opts: {
	/** My lane as the server last sent it. */
	serverLane: () => T[];
	send: (action: 'reorder' | 'remove', body: Record<string, unknown>) => Promise<unknown>;
	/** A request failed (after its rollback). */
	onError: (action: 'reorder' | 'remove', error: unknown) => void;
}) {
	const removing = new SvelteSet<string>();
	/** A reorder the server has not confirmed yet: song ids in the new order. */
	let order = $state<string[] | null>(null);
	/** The request for `order` succeeded; the next view from the server settles it. */
	let orderSent = false;
	let orderSeq = 0;

	const serverIds = () => opts.serverLane().map((s) => s.id);

	const lane = $derived.by((): T[] => {
		const songs = [...opts.serverLane()];
		if (!order) return songs;
		const rank = new Map(order.map((id, i) => [id, i]));
		const at = (s: T) => rank.get(s.id) ?? order!.length;
		return songs.sort((a, b) => at(a) - at(b));
	});

	function settle(): void {
		const ids = serverIds();
		for (const id of removing) if (!ids.includes(id)) removing.delete(id);
		if (order) {
			const want = order.filter((id) => ids.includes(id));
			if (orderSent || sameIds(want, ids)) {
				order = null;
				orderSent = false;
			}
		}
	}

	async function reorder(ids: string[]): Promise<void> {
		if (sameIds(ids, lane.map((s) => s.id))) return;
		const seq = ++orderSeq;
		order = ids;
		orderSent = false;
		try {
			// A song being removed keeps its place on screen, but it has already left the lane.
			await opts.send('reorder', { lane: ids.filter((id) => !removing.has(id)) });
			if (seq !== orderSeq || !order) return;
			// The new view may already be here; if not, the next one settles it.
			if (sameIds(ids, serverIds())) order = null;
			else orderSent = true;
		} catch (e) {
			if (seq !== orderSeq) return;
			order = null;
			opts.onError('reorder', e);
		}
	}

	async function remove(id: string): Promise<void> {
		removing.add(id);
		try {
			await opts.send('remove', { songId: id });
		} catch (e) {
			removing.delete(id);
			opts.onError('remove', e);
		}
	}

	return {
		/** My lane as it should look now: the server's songs in the pending order, if any. */
		get lane() {
			return lane;
		},
		isRemoving: (id: string) => removing.has(id),
		settle,
		reorder,
		remove
	};
}
