import { etas, nextEtaFor } from './queue/eta';
import { mergedQueue } from './queue/tags';
import type { Song } from './queue/types';
import type { Room } from './rooms';
import type { RoomView, SongView } from '../types';

export function remainingMs(room: Room, nowMs: number): number {
	const np = room.nowPlaying;
	if (!np) return 0;
	return Math.max(0, np.durationMs - (np.progressMs + (nowMs - np.at)));
}

export function buildView(room: Room, memberId: string, nowMs: number): RoomView {
	const q = room.queue;
	const remaining = remainingMs(room, nowMs);
	const eta = etas(q, remaining);
	const songView = (s: Song): SongView => {
		const adder = q.members[s.adderId];
		return {
			id: s.id,
			trackUri: s.trackUri,
			title: s.title,
			artists: s.artists,
			artUrl: s.artUrl,
			durationMs: s.durationMs,
			adder: adder ? { id: adder.id, name: adder.name } : null,
			likeCount: s.likers.length,
			likedByMe: s.likers.includes(memberId),
			mine: s.adderId === memberId,
			etaMs: eta.get(s.id) ?? 0,
			locked: s.id === q.lockedId,
			orphan: s.orphanStart !== null
		};
	};

	let now: RoomView['now'] = null;
	const np = room.nowPlaying;
	if (np) {
		const progressMs = np.progressMs;
		const playing = q.playingId ? q.songs[q.playingId] : null;
		if (playing && playing.trackUri === np.trackUri) {
			now = { ...songView(playing), etaMs: 0, progressMs, at: np.at };
		} else if (!q.playingId) {
			now = {
				id: 'foreign',
				trackUri: np.trackUri,
				title: np.title,
				artists: np.artists,
				artUrl: np.artUrl,
				durationMs: np.durationMs,
				adder: null,
				likeCount: 0,
				likedByMe: false,
				mine: false,
				etaMs: 0,
				locked: false,
				orphan: false,
				progressMs,
				at: np.at
			};
		}
	}

	const me = q.members[memberId];
	return {
		code: room.code,
		status: room.status,
		engineError: room.engineError,
		device: room.deviceId ? { id: room.deviceId, name: room.deviceName ?? room.deviceId } : null,
		now,
		upNext: q.lockedId ? songView(q.songs[q.lockedId]) : null,
		later: mergedQueue(q).map((id) => songView(q.songs[id])),
		members: Object.values(q.members)
			.filter((m) => m.active)
			.map((m) => ({ id: m.id, name: m.name, isHost: m.isHost })),
		me: {
			id: memberId,
			isHost: me?.isHost ?? false,
			nextEtaMs: nextEtaFor(q, memberId, remaining)
		}
	};
}
