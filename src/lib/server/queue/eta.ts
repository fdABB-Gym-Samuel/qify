import { computeTags, mergedQueue, pendingShares } from './tags';
import type { MemberId, QueueState, SongId } from './types';

/** Start time (ms from now) of each upcoming song: locked song first, then merged order. */
export function etas(st: QueueState, currentRemainingMs: number): Map<SongId, number> {
	const out = new Map<SongId, number>();
	const order: SongId[] = [];
	if (st.lockedId) order.push(st.lockedId);
	order.push(...mergedQueue(st));
	let t = currentRemainingMs;
	for (const id of order) {
		out.set(id, t);
		t += st.songs[id].durationMs;
	}
	return out;
}

/** ETA of member m's earliest song, or of a zero-length song they would add now. */
export function nextEtaFor(st: QueueState, m: MemberId, currentRemainingMs: number): number {
	const e = etas(st, currentRemainingMs);
	for (const [id, eta] of e) {
		const s = st.songs[id];
		if (s.adderId === m && s.orphanStart === null) return eta;
	}
	const mem = st.members[m];
	const start = Math.max(st.v, mem?.committed ?? st.v) + (mem ? pendingShares(st, m) : 0);
	const tags = computeTags(st);
	let t = currentRemainingMs;
	if (st.lockedId) t += st.songs[st.lockedId].durationMs;
	for (const id of mergedQueue(st)) {
		if (tags.get(id)!.start > start) break;
		t += st.songs[id].durationMs;
	}
	return t;
}
