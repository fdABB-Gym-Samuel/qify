import type { MemberId, QueueState, Song, SongId } from './types';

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

/** Queued songs by start tag; ties by addedAt, then adderId. */
export function mergedQueue(st: QueueState): SongId[] {
	const tags = computeTags(st);
	return [...tags.keys()].sort((a, b) => {
		const sa = st.songs[a];
		const sb = st.songs[b];
		return (
			tags.get(a)!.start - tags.get(b)!.start ||
			sa.addedAt - sb.addedAt ||
			(sa.adderId < sb.adderId ? -1 : sa.adderId > sb.adderId ? 1 : 0)
		);
	});
}
