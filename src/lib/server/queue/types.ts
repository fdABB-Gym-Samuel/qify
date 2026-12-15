export type MemberId = string;
export type SongId = string;

export interface Member {
	id: MemberId;
	name: string;
	isHost: boolean;
	active: boolean;
	committed: number;
	laneOpenedV: number | null;
	lane: SongId[];
}

export interface Song {
	id: SongId;
	trackUri: string;
	title: string;
	artists: string;
	artUrl: string | null;
	durationMs: number;
	adderId: MemberId;
	addedAt: number;
	likers: MemberId[];
	status: 'queued' | 'locked' | 'playing' | 'played';
	/** Set when the adder left while the song had likes. */
	orphanStart: number | null;
	frozen: { start: number; finish: number } | null;
	lockSnapshot: { committed: Record<MemberId, number>; laneOpenedV: number | null } | null;
	/**
	 * Set when the adder let the next song go first: this song sorts just behind that song's
	 * position (a SortKey). Ordering only; tags and costs are unaffected. Absent in old rooms.
	 */
	passAfter?: SortKey | null;
}

/** Merged-queue position: start tag, then addedAt and adderId to break ties, then a bump. */
export type SortKey = [start: number, addedAt: number, adderId: MemberId, bump: number];

export interface QueueState {
	v: number;
	members: Record<MemberId, Member>;
	songs: Record<SongId, Song>;
	lockedId: SongId | null;
	playingId: SongId | null;
}

export function emptyQueue(): QueueState {
	return { v: 0, members: {}, songs: {}, lockedId: null, playingId: null };
}
