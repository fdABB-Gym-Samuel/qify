import { request, type Fetch } from './http';
import type { HostTokens } from './auth';

export interface PlaybackSnapshot {
	isPlaying: boolean;
	deviceId: string | null;
	deviceName: string | null;
	trackUri: string | null;
	progressMs: number;
	durationMs: number;
	title: string;
	artists: string;
	artUrl: string | null;
}

export interface PlayerApi {
	state(): Promise<PlaybackSnapshot | null>;
	/** Track uris in Spotify's queue (GET /me/player/queue), next first. */
	upcoming(): Promise<string[]>;
	queue(uri: string): Promise<void>;
	play(uri: string, deviceId: string | null): Promise<void>;
	resume(): Promise<void>;
	pause(): Promise<void>;
	next(): Promise<void>;
	devices(): Promise<{ id: string; name: string; active: boolean }[]>;
	transfer(deviceId: string): Promise<void>;
}

const API = 'https://api.spotify.com/v1/me/player';

export function spotifyPlayer(hostId: string, tokens: HostTokens, f: Fetch): PlayerApi {
	async function call(method: string, path: string, params?: Record<string, string>, body?: unknown) {
		const q = params ? `?${new URLSearchParams(params)}` : '';
		const headers: Record<string, string> = {
			Authorization: `Bearer ${await tokens.accessToken(hostId)}`
		};
		if (body !== undefined) headers['Content-Type'] = 'application/json';
		return request(f, `${API}${path}${q}`, {
			method,
			headers,
			body: body === undefined ? undefined : JSON.stringify(body)
		});
	}

	return {
		async state() {
			const res = await call('GET', '');
			if (res.status === 204) return null;
			const s = await res.json();
			if (!s) return null;
			const item = s.item;
			return {
				isPlaying: !!s.is_playing,
				deviceId: s.device?.id ?? null,
				deviceName: s.device?.name ?? null,
				trackUri: item?.uri ?? null,
				progressMs: s.progress_ms ?? 0,
				durationMs: item?.duration_ms ?? 0,
				title: item?.name ?? '',
				artists: (item?.artists ?? []).map((a: { name: string }) => a.name).join(', '),
				artUrl: item?.album?.images?.[0]?.url ?? null
			};
		},
		async upcoming() {
			const res = await call('GET', '/queue');
			if (res.status === 204) return [];
			const s = await res.json();
			return ((s?.queue ?? []) as { uri?: string }[]).flatMap((i) => (i?.uri ? [i.uri] : []));
		},
		async queue(uri) {
			await call('POST', '/queue', { uri });
		},
		async play(uri, deviceId) {
			await call('PUT', '/play', deviceId ? { device_id: deviceId } : undefined, { uris: [uri] });
		},
		async resume() {
			await call('PUT', '/play');
		},
		async pause() {
			await call('PUT', '/pause');
		},
		async next() {
			await call('POST', '/next');
		},
		async devices() {
			const res = await (await call('GET', '/devices')).json();
			return (res.devices ?? [])
				.filter((d: { id: string | null }) => d.id)
				.map((d: { id: string; name: string; is_active: boolean }) => ({
					id: d.id,
					name: d.name,
					active: !!d.is_active
				}));
		},
		async transfer(deviceId) {
			await call('PUT', '', undefined, { device_ids: [deviceId], play: false });
		}
	};
}
