import { json } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { getApp, type App } from '../../../../../lib/server/app';
import { requireMember } from '../../../../../lib/server/guard';
import { QueueError, type QueueErrorCode } from '../../../../../lib/server/queue/reducer';
import { SpotifyError } from '../../../../../lib/server/spotify/http';
import { spotifyPlayer } from '../../../../../lib/server/spotify/player';

const STATUS: Record<QueueErrorCode, number> = {
	not_found: 404,
	forbidden: 403,
	locked: 409,
	invalid: 400
};

const err = (code: string, status: number) => json({ error: code }, { status });
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

function handleError(e: unknown): Response {
	if (e instanceof QueueError) return err(e.code, STATUS[e.code]);
	if (e instanceof SpotifyError) {
		const r = !e.reason || e.reason === 'http' ? 'network' : e.reason;
		return err(r, 502);
	}
	throw e;
}

async function body(request: Request): Promise<Record<string, unknown> | null> {
	const text = await request.text();
	if (!text) return {};
	try {
		const b = JSON.parse(text);
		return b && typeof b === 'object' && !Array.isArray(b) ? b : null;
	} catch {
		return null;
	}
}

function toSong(track: unknown, adderId: string) {
	const t = track as Record<string, unknown> | null;
	if (
		!t ||
		typeof t !== 'object' ||
		typeof t.uri !== 'string' ||
		!t.uri.startsWith('spotify:track:') ||
		!isStr(t.title) ||
		typeof t.artists !== 'string' ||
		typeof t.durationMs !== 'number' ||
		!Number.isFinite(t.durationMs) ||
		t.durationMs <= 0 ||
		!(t.artUrl === null || t.artUrl === undefined || typeof t.artUrl === 'string')
	)
		return null;
	return {
		id: randomUUID(),
		trackUri: t.uri,
		title: t.title,
		artists: t.artists,
		artUrl: (t.artUrl as string | null | undefined) ?? null,
		durationMs: t.durationMs,
		adderId,
		addedAt: Date.now()
	};
}

const HOST_ONLY = new Set(['kick', 'start', 'pause', 'resume', 'skip', 'device', 'devices', 'end']);

async function hostAction(
	app: App,
	roomId: string,
	action: string,
	b: Record<string, unknown>
): Promise<Response> {
	switch (action) {
		case 'kick': {
			const room = app.hub.get(roomId)!;
			const target = room.queue.members[String(b.memberId)];
			if (!isStr(b.memberId)) return err('invalid', 400);
			if (target?.isHost) return err('invalid', 400);
			app.hub.dispatch(roomId, { type: 'leave', memberId: b.memberId });
			return new Response(null, { status: 204 });
		}
		case 'start':
		case 'pause':
		case 'resume':
		case 'skip':
			await app.runner.hostCommand(roomId, action);
			return new Response(null, { status: 204 });
		case 'device':
			if (!isStr(b.deviceId)) return err('invalid', 400);
			await app.runner.hostCommand(roomId, { device: b.deviceId });
			return new Response(null, { status: 204 });
		case 'devices': {
			const room = app.hub.get(roomId)!;
			const list = await spotifyPlayer(room.hostSpotifyId, app.tokens, app.fetch).devices();
			return json(list);
		}
		case 'end':
			app.hub.update(roomId, { status: 'ended' });
			app.runner.stop(roomId);
			return new Response(null, { status: 204 });
	}
	return err('not_found', 404);
}

async function run(
	event: { params: { code: string; action: string }; locals: App.Locals; request: Request },
	b: Record<string, unknown> | null
): Promise<Response> {
	const app = getApp();
	const { room, memberId, isHost } = requireMember(app, event.params.code, event.locals);
	const action = event.params.action;
	if (b === null) return err('invalid', 400);
	try {
		if (HOST_ONLY.has(action)) {
			if (!isHost) return err('forbidden', 403);
			const res = await hostAction(app, room.id, action, b);
			app.runner.poke(room.id);
			return res;
		}
		switch (action) {
			case 'add': {
				const song = toSong(b.track, memberId);
				if (!song) return err('invalid', 400);
				app.hub.dispatch(room.id, { type: 'add', song });
				break;
			}
			case 'remove':
				if (!isStr(b.songId)) return err('invalid', 400);
				app.hub.dispatch(room.id, { type: 'remove', memberId, songId: b.songId });
				break;
			case 'reorder':
				if (!Array.isArray(b.lane) || !b.lane.every(isStr)) return err('invalid', 400);
				app.hub.dispatch(room.id, { type: 'reorder', memberId, lane: b.lane });
				break;
			case 'like':
			case 'unlike':
				if (!isStr(b.songId)) return err('invalid', 400);
				app.hub.dispatch(room.id, { type: action, memberId, songId: b.songId });
				break;
			case 'leave':
				if (isHost) return err('invalid', 400);
				app.hub.dispatch(room.id, { type: 'leave', memberId });
				break;
			default:
				return err('not_found', 404);
		}
		app.runner.poke(room.id);
		return new Response(null, { status: 204 });
	} catch (e) {
		app.runner.poke(room.id);
		return handleError(e);
	}
}

export const POST = async (event) => run(event, await body(event.request));

// `devices` is read-only, so it is also reachable by GET.
export const GET = (event) => {
	if (event.params.action !== 'devices') return err('not_found', 404);
	return run(event, {});
};
