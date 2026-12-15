import { computeTags, mergedQueue, pendingShares, sortKeys } from './tags';
import type { MemberId, QueueState, Song, SongId } from './types';

export type QueueEvent =
	| { type: 'join'; memberId: MemberId; name: string; isHost: boolean }
	| { type: 'leave'; memberId: MemberId } // explicit leave or host removal
	| {
			type: 'add';
			song: Omit<Song, 'status' | 'likers' | 'orphanStart' | 'frozen' | 'lockSnapshot' | 'passAfter'>;
	  }
	| { type: 'remove'; memberId: MemberId; songId: SongId }
	| { type: 'reorder'; memberId: MemberId; lane: SongId[] }
	| { type: 'like' | 'unlike'; memberId: MemberId; songId: SongId }
	| { type: 'pass'; memberId: MemberId; songId: SongId } // let the next song go first
	| { type: 'lock'; songId: SongId }
	| { type: 'playing'; songId: SongId }
	| { type: 'foreign' }
	| { type: 'idle' }
	| { type: 'refundLost'; songId: SongId };

export type QueueErrorCode = 'not_found' | 'forbidden' | 'locked' | 'invalid';

export class QueueError extends Error {
	constructor(
		public code: QueueErrorCode,
		message: string = code
	) {
		super(message);
		this.name = 'QueueError';
	}
}

/** Returns a new state; never mutates `st`. Throws QueueError. */
export function apply(st: QueueState, ev: QueueEvent): QueueState {
	const next = structuredClone(st);
	switch (ev.type) {
		case 'join':
			return join(next, ev);
		case 'leave':
			return leave(next, ev.memberId);
		case 'add':
			return add(next, ev.song);
		case 'remove':
			return remove(next, ev.memberId, ev.songId);
		case 'reorder':
			return reorder(next, ev.memberId, ev.lane);
		case 'like':
		case 'unlike':
			return like(next, ev.memberId, ev.songId, ev.type === 'like');
		case 'pass':
			return pass(next, ev.memberId, ev.songId);
		case 'lock':
			return lock(next, ev.songId);
		case 'playing':
			return playing(next, ev.songId);
		case 'foreign':
			return foreign(next);
		case 'idle':
			return idle(next);
		case 'refundLost':
			return refundLost(next, ev.songId);
	}
}

function member(st: QueueState, id: MemberId) {
	const m = st.members[id];
	if (!m) throw new QueueError('not_found', `member ${id}`);
	return m;
}

function song(st: QueueState, id: SongId) {
	const s = st.songs[id];
	if (!s) throw new QueueError('not_found', `song ${id}`);
	return s;
}

function join(st: QueueState, ev: Extract<QueueEvent, { type: 'join' }>): QueueState {
	const existing = st.members[ev.memberId];
	if (existing) {
		existing.active = true;
		existing.name = ev.name;
		return st;
	}
	st.members[ev.memberId] = {
		id: ev.memberId,
		name: ev.name,
		isHost: ev.isHost,
		active: true,
		committed: st.v,
		laneOpenedV: null,
		lane: []
	};
	return st;
}

function add(st: QueueState, base: Extract<QueueEvent, { type: 'add' }>['song']): QueueState {
	const m = member(st, base.adderId);
	if (!m.active) throw new QueueError('forbidden', 'member inactive');
	if (st.songs[base.id]) throw new QueueError('invalid', 'duplicate song id');
	st.songs[base.id] = {
		...base,
		likers: [],
		status: 'queued',
		orphanStart: null,
		frozen: null,
		lockSnapshot: null
	};
	if (m.lane.length === 0) m.laneOpenedV = st.v;
	m.lane.push(base.id);
	return st;
}

function remove(st: QueueState, memberId: MemberId, songId: SongId): QueueState {
	const m = member(st, memberId);
	const s = song(st, songId);
	if (s.adderId !== memberId) throw new QueueError('forbidden', 'not your song');
	if (s.status !== 'queued') throw new QueueError('locked', 'song is locked');
	m.lane = m.lane.filter((id) => id !== songId);
	if (m.lane.length === 0) m.laneOpenedV = null;
	delete st.songs[songId];
	return st;
}

function reorder(st: QueueState, memberId: MemberId, lane: SongId[]): QueueState {
	const m = member(st, memberId);
	const same =
		lane.length === m.lane.length &&
		new Set(lane).size === lane.length &&
		lane.every((id) => m.lane.includes(id));
	if (!same) throw new QueueError('invalid', 'lane is not a permutation');
	m.lane = [...lane];
	return st;
}

function like(st: QueueState, memberId: MemberId, songId: SongId, on: boolean): QueueState {
	const m = member(st, memberId);
	const s = song(st, songId);
	if (s.status !== 'queued') throw new QueueError('locked', 'song is locked');
	if (on) {
		if (s.adderId === memberId) throw new QueueError('forbidden', 'cannot like own song');
		if (!m.active) throw new QueueError('forbidden', 'member inactive');
		if (!s.likers.includes(memberId)) s.likers.push(memberId);
	} else {
		s.likers = s.likers.filter((id) => id !== memberId);
		dropIfDeadOrphan(st, s);
	}
	return st;
}

/**
 * The adder lets the song behind theirs go first. Behind one of their own songs, the two swap
 * in the lane (the other song takes over this one's place). Liked songs too: likers pay the same.
 */
function pass(st: QueueState, memberId: MemberId, songId: SongId): QueueState {
	const m = member(st, memberId);
	const s = song(st, songId);
	if (s.adderId !== memberId || s.orphanStart !== null) throw new QueueError('forbidden', 'not your song');
	if (s.status !== 'queued') throw new QueueError('locked', 'song is locked');
	const order = mergedQueue(st);
	const nextId = order[order.indexOf(songId) + 1];
	if (!nextId) throw new QueueError('invalid', 'nothing behind it');
	const n = st.songs[nextId];
	if (m.lane.includes(nextId)) {
		const i = m.lane.indexOf(songId);
		const j = m.lane.indexOf(nextId);
		m.lane[i] = nextId;
		m.lane[j] = songId;
		n.passAfter = s.passAfter ?? null;
		s.passAfter = null;
	} else {
		s.passAfter = sortKeys(st).get(nextId)!;
	}
	return st;
}

function dropIfDeadOrphan(st: QueueState, s: Song): void {
	if (s.orphanStart !== null && s.status === 'queued' && s.likers.length === 0) {
		delete st.songs[s.id];
	}
}

function leave(st: QueueState, memberId: MemberId): QueueState {
	const m = member(st, memberId);
	// Tags must be computed while the leaver is still active, to freeze orphan starts.
	const tags = computeTags(st);
	for (const id of m.lane) {
		const s = st.songs[id];
		if (!s || s.status !== 'queued') continue;
		if (s.likers.length === 0) delete st.songs[id];
		else s.orphanStart = tags.get(id)!.start;
	}
	m.lane = [];
	m.laneOpenedV = null;
	m.active = false;
	for (const s of Object.values(st.songs)) {
		if (s.status !== 'queued' || !s.likers.includes(memberId)) continue;
		s.likers = s.likers.filter((id) => id !== memberId);
		dropIfDeadOrphan(st, s);
	}
	return st;
}

function lock(st: QueueState, songId: SongId): QueueState {
	const s = song(st, songId);
	if (st.lockedId !== null) throw new QueueError('locked', 'a song is already locked');
	if (s.status !== 'queued' || mergedQueue(st)[0] !== songId) {
		throw new QueueError('invalid', 'song is not the head of the queue');
	}
	const tag = computeTags(st).get(songId)!;
	const orphan = s.orphanStart !== null;
	const adder = orphan ? undefined : st.members[s.adderId];

	const committed: Record<MemberId, number> = {};
	if (adder) committed[adder.id] = adder.committed;
	for (const id of s.likers) if (st.members[id]) committed[id] = st.members[id].committed;
	s.lockSnapshot = { committed, laneOpenedV: adder ? adder.laneOpenedV : null };

	if (adder) {
		adder.committed = tag.finish - pendingShares(st, adder.id);
		adder.lane = adder.lane.filter((id) => id !== songId);
		if (adder.lane.length === 0) adder.laneOpenedV = null;
	}
	for (const id of s.likers) {
		const m = st.members[id];
		if (m) m.committed = Math.max(m.committed, st.v) + tag.share;
	}
	s.frozen = { start: tag.start, finish: tag.finish };
	s.status = 'locked';
	st.lockedId = songId;
	return st;
}

function playing(st: QueueState, songId: SongId): QueueState {
	const s = song(st, songId);
	if (st.lockedId !== songId || s.status !== 'locked' || !s.frozen) {
		throw new QueueError('invalid', 'song is not locked');
	}
	if (st.playingId !== null && st.songs[st.playingId]) st.songs[st.playingId].status = 'played';
	st.v = Math.max(st.v, s.frozen.start);
	s.status = 'playing';
	st.playingId = songId;
	st.lockedId = null;
	return st;
}

function foreign(st: QueueState): QueueState {
	if (st.playingId !== null && st.songs[st.playingId]) st.songs[st.playingId].status = 'played';
	st.playingId = null;
	return st;
}

function idle(st: QueueState): QueueState {
	for (const m of Object.values(st.members)) st.v = Math.max(st.v, m.committed);
	return st;
}

function refundLost(st: QueueState, songId: SongId): QueueState {
	const s = song(st, songId);
	if (st.lockedId !== songId || s.status !== 'locked' || !s.lockSnapshot) {
		throw new QueueError('invalid', 'song is not locked');
	}
	for (const [id, c] of Object.entries(s.lockSnapshot.committed)) {
		if (st.members[id]) st.members[id].committed = c;
	}
	// Members may have left while the song was locked.
	s.likers = s.likers.filter((id) => st.members[id]?.active);
	const adder = st.members[s.adderId];
	const start = s.frozen!.start;
	const laneOpenedV = s.lockSnapshot.laneOpenedV;
	s.status = 'queued';
	s.frozen = null;
	s.lockSnapshot = null;
	st.lockedId = null;
	if (s.orphanStart === null && adder?.active) {
		adder.lane.unshift(songId);
		adder.laneOpenedV = laneOpenedV;
	} else {
		if (s.orphanStart === null) s.orphanStart = start;
		dropIfDeadOrphan(st, s);
	}
	return st;
}
