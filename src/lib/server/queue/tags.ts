import type { MemberId, QueueState, Song, SongId, SortKey } from './types';

export interface Tag {
	start: number;
	finish: number;
	share: number;
}

/** Active adder (unless the song is an orphan) plus active likers. */
export function payers(s: Song, st: QueueState): MemberId[] {
	const out: MemberId[] = [];
	if (s.orphanStart === null && st.members[s.adderId]?.active) out.push(s.adderId);
	for (const id of s.likers) if (st.members[id]?.active) out.push(id);
	return out;
}

export function share(s: Song, st: QueueState): number {
	return s.durationMs / Math.max(1, payers(s, st).length);
}

/** Sum of a member's current shares in queued songs they have liked. */
export function pendingShares(st: QueueState, m: MemberId): number {
	let total = 0;
	for (const s of Object.values(st.songs)) {
		if (s.status === 'queued' && s.likers.includes(m)) total += share(s, st);
	}
	return total;
}

/** Start/finish tags for every queued song, orphans included. */
export function computeTags(st: QueueState): Map<SongId, Tag> {
	const tags = new Map<SongId, Tag>();
	for (const u of Object.values(st.members)) {
		let next = Math.max(u.laneOpenedV ?? st.v, u.committed) + pendingShares(st, u.id);
		for (const id of u.lane) {
			const s = st.songs[id];
			if (!s || s.status !== 'queued') continue;
			const sh = share(s, st);
			tags.set(id, { start: next, finish: next + sh, share: sh });
			next += sh;
		}
	}
	for (const s of Object.values(st.songs)) {
		if (s.status === 'queued' && s.orphanStart !== null) {
			const sh = share(s, st);
			tags.set(s.id, { start: s.orphanStart, finish: s.orphanStart + sh, share: sh });
		}
	}
	return tags;
}

export function compareKeys(a: SortKey, b: SortKey): number {
	return a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0) || a[3] - b[3];
}

const after = (k: SortKey): SortKey => [k[0], k[1], k[2], k[3] + 1];
const later = (a: SortKey, b: SortKey) => (compareKeys(a, b) >= 0 ? a : b);

/**
 * Where each queued song sorts: by start tag (ties by addedAt, then adderId), moved back behind
 * the song it let go first (passAfter). A lane's songs always keep their lane order.
 */
export function sortKeys(st: QueueState): Map<SongId, SortKey> {
	const tags = computeTags(st);
	const keys = new Map<SongId, SortKey>();
	const keyOf = (s: Song, prev: SortKey | null): SortKey => {
		let k: SortKey = [tags.get(s.id)!.start, s.addedAt, s.adderId, 0];
		if (s.passAfter) k = later(k, after(s.passAfter));
		if (prev) k = later(k, after(prev));
		return k;
	};
	for (const u of Object.values(st.members)) {
		let prev: SortKey | null = null;
		for (const id of u.lane) {
			const s = st.songs[id];
			if (!s || !tags.has(id)) continue;
			prev = keyOf(s, prev);
			keys.set(id, prev);
		}
	}
	for (const id of tags.keys()) if (!keys.has(id)) keys.set(id, keyOf(st.songs[id], null));
	return keys;
}

/** Queued songs in play order (see sortKeys); the song id settles any remaining tie. */
export function mergedQueue(st: QueueState): SongId[] {
	const keys = sortKeys(st);
	return [...keys.keys()].sort((a, b) => compareKeys(keys.get(a)!, keys.get(b)!) || (a < b ? -1 : 1));
}
