export interface SongView {
	id: string;
	trackUri: string;
	title: string;
	artists: string;
	artUrl: string | null;
	durationMs: number;
	adder: { id: string; name: string } | null;
	likeCount: number;
	likedByMe: boolean;
	mine: boolean;
	etaMs: number;
	locked: boolean;
}

export interface RoomView {
	code: string;
	status: 'not_started' | 'live' | 'paused' | 'ended';
	engineError: null | 'no_device' | 'premium_required' | 'auth' | 'rate_limited' | 'network';
	device: { id: string; name: string } | null;
	/** `at` is the server Date.now() at which progressMs was sampled. */
	now: (SongView & { progressMs: number; at: number }) | null;
	upNext: SongView | null;
	later: SongView[];
	/** Active members only. */
	members: { id: string; name: string; isHost: boolean }[];
	me: { id: string; isHost: boolean; nextEtaMs: number };
}
