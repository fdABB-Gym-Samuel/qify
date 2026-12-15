import { describe, expect, it } from 'vitest';
import { laneFromView, withMyOrder } from './lane';
import type { RoomView, SongView } from '../types';

const song = (id: string, over: Partial<SongView> = {}): SongView => ({
	id,
	trackUri: `spotify:track:${id}`,
	title: id,
	artists: 'Artist',
	artUrl: null,
	durationMs: 200_000,
	adder: { id: 'me', name: 'Me' },
	likeCount: 0,
	likedByMe: false,
	mine: true,
	etaMs: 0,
	locked: false,
	orphan: false,
	...over
});

const other = (id: string) => song(id, { mine: false, adder: { id: 'bob', name: 'Bob' } });

const view = (upNext: SongView | null, later: SongView[]): RoomView => ({
	code: 'KQ4T',
	status: 'live',
	engineError: null,
	device: null,
	now: null,
	upNext,
	later,
	members: [],
	me: { id: 'me', isHost: false, nextEtaMs: 0 }
});

const ids = (songs: SongView[]) => songs.map((s) => s.id);

describe('laneFromView', () => {
	it('returns my queued songs in queue order, skipping other people', () => {
		const v = view(null, [song('a'), other('x'), song('b'), other('y'), song('c')]);
		expect(ids(laneFromView(v))).toEqual(['a', 'b', 'c']);
	});

	it('leaves out my song when it is up next', () => {
		const next = song('n', { locked: true });
		expect(ids(laneFromView(view(next, [song('a'), other('x')])))).toEqual(['a']);
	});

	it('leaves out locked songs and the up-next song even if they appear in later', () => {
		const next = song('n');
		const v = view(next, [song('n'), song('l', { locked: true }), song('a')]);
		expect(ids(laneFromView(v))).toEqual(['a']);
	});

	it('leaves out my songs that stayed for their likers after I left', () => {
		const v = view(null, [song('o', { orphan: true, likeCount: 1 }), song('a')]);
		expect(ids(laneFromView(v))).toEqual(['a']);
	});

	it('is empty when I have nothing queued', () => {
		expect(laneFromView(view(other('x'), [other('y')]))).toEqual([]);
		expect(laneFromView(view(null, []))).toEqual([]);
	});

	it('returns the song objects themselves', () => {
		const a = song('a', { etaMs: 840_000, likeCount: 2 });
		expect(laneFromView(view(null, [a]))[0]).toBe(a);
	});
});

describe('withMyOrder', () => {
	it('puts my songs into my slots in lane order; slots keep their ETAs; others stay put', () => {
		const later = [
			song('a', { etaMs: 100 }),
			other('x'),
			song('b', { etaMs: 300 }),
			song('c', { etaMs: 400 })
		];
		const lane = [later[3], later[0], later[2]]; // c, a, b
		const out = withMyOrder(later, lane);
		expect(out.map((s) => s.id)).toEqual(['c', 'x', 'a', 'b']);
		expect(out.map((s) => s.etaMs)).toEqual([100, 0, 300, 400]);
	});

	it('leaves songs of mine that are not in the lane (an orphan) alone', () => {
		const later = [song('o', { orphan: true }), song('a'), song('b')];
		expect(withMyOrder(later, [later[2], later[1]]).map((s) => s.id)).toEqual(['o', 'b', 'a']);
	});
});
