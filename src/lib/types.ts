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
	/** The adder left and the song stayed for its likers. It is in no one's lane, so it cannot be reordered. */
	orphan: boolean;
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

export interface CatalogTrack {
	uri: string;
	id: string;
	title: string;
	artists: string;
	artUrl: string | null;
	durationMs: number;
	albumId: string | null;
}

// 'playlist' is intentionally absent: in development mode only the user's own
// playlists return items (Feb 2026 migration guide), so guests cannot browse them.
export interface CatalogItem {
	kind: 'artist' | 'album';
	id: string;
	name: string;
	subtitle: string;
	artUrl: string | null;
}

/** `GET /api/catalog/search` */
export interface SearchResult {
	tracks: CatalogTrack[];
	items: CatalogItem[];
}

/** `GET /api/catalog/artist`: albums and singles only. */
export interface ArtistPage {
	name: string;
	artUrl: string | null;
	albums: CatalogItem[];
}

/** `GET /api/catalog/album` */
export interface AlbumPage {
	name: string;
	subtitle: string;
	artUrl: string | null;
	tracks: CatalogTrack[];
}

export interface LyricLine {
	ms: number;
	text: string;
}

/** Lyrics from LRCLIB. `synced` lines are timed; a blank line is a break between verses. */
export interface Lyrics {
	instrumental: boolean;
	plain: string | null;
	synced: LyricLine[] | null;
}
