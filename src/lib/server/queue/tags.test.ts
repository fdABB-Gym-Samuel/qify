import { describe, expect, it } from 'vitest';
import { computeTags, mergedQueue, payers, pendingShares, share } from './tags';
import { emptyQueue, type Member, type QueueState, type Song } from './types';

const sec = (n: number) => n * 1000;

interface SongSpec {
	id: string;
	adder: string;
	secs: number;
	at: number;
	likers?: string[];
	orphanStart?: number;
}
interface MemberSpec {
	id: string;
	lane?: string[];
	committed?: number;
	laneOpenedV?: number | null;
	active?: boolean;
}

function build(members: MemberSpec[], songs: SongSpec[], v = 0): QueueState {
	const st = emptyQueue();
	st.v = v;
	for (const m of members) {
		const lane = m.lane ?? [];
		const member: Member = {
			id: m.id,
			name: m.id,
			isHost: false,
			active: m.active ?? true,
			committed: m.committed ?? 0,
			laneOpenedV: m.laneOpenedV === undefined ? (lane.length ? 0 : null) : m.laneOpenedV,
			lane
		};
		st.members[m.id] = member;
	}
	for (const s of songs) {
		const song: Song = {
			id: s.id,
			trackUri: `spotify:track:${s.id}`,
			title: s.id,
			artists: '',
			artUrl: null,
			durationMs: sec(s.secs),
			adderId: s.adder,
			addedAt: s.at,
			likers: s.likers ?? [],
			status: 'queued',
			orphanStart: s.orphanStart ?? null,
			frozen: null,
			lockSnapshot: null
		};
		st.songs[s.id] = song;
	}
	return st;
}

const base = (extraMembers: MemberSpec[] = [], extraSongs: SongSpec[] = []) =>
	build(
		[
			{ id: 'alice', lane: ['A1', 'A2'] },
			{ id: 'bob', lane: ['B1', 'B2', 'B3'] },
			...extraMembers
		],
		[
			{ id: 'A1', adder: 'alice', secs: 600, at: 1 },
			{ id: 'A2', adder: 'alice', secs: 180, at: 4 },
			{ id: 'B1', adder: 'bob', secs: 180, at: 2 },
			{ id: 'B2', adder: 'bob', secs: 180, at: 2 },
			{ id: 'B3', adder: 'bob', secs: 180, at: 2 },
			...extraSongs
		]
	);

describe('computeTags', () => {
	it('orders by start tag across lanes', () => {
		const st = base();
		const tags = computeTags(st);
		expect(tags.get('A1')!.start).toBe(0);
		expect(tags.get('A2')!.start).toBe(sec(600));
		expect(tags.get('B1')!.start).toBe(0);
		expect(tags.get('B2')!.start).toBe(sec(180));
		expect(tags.get('B3')!.start).toBe(sec(360));
		expect(tags.get('A1')!.finish).toBe(sec(600));
		expect(mergedQueue(st)).toEqual(['A1', 'B1', 'B2', 'B3', 'A2']);
	});

	it('like splits cost and charges liker immediately', () => {
		const st = base([{ id: 'carol', lane: ['C1'] }], [{ id: 'C1', adder: 'carol', secs: 120, at: 3 }]);
		st.songs.A1.likers = ['carol'];
		const tags = computeTags(st);
		expect(payers(st.songs.A1, st).sort()).toEqual(['alice', 'carol']);
		expect(share(st.songs.A1, st)).toBe(sec(300));
		expect(tags.get('A2')!.start).toBe(sec(300));
		expect(tags.get('C1')!.start).toBe(sec(300));
		expect(pendingShares(st, 'carol')).toBe(sec(300));
	});

	it('committed in debt pushes lane later', () => {
		const st = base();
		st.members.bob.committed = 900_000;
		expect(computeTags(st).get('B1')!.start).toBe(900_000);
	});

	it('uses the current V when the lane has no opened marker', () => {
		const st = build(
			[{ id: 'bob', lane: ['B1'], laneOpenedV: null }],
			[{ id: 'B1', adder: 'bob', secs: 60, at: 1 }],
			500
		);
		expect(computeTags(st).get('B1')!.start).toBe(500);
	});

	it('orphan keeps frozen start and likers split full cost', () => {
		const st = build(
			[{ id: 'alice', active: false }, { id: 'carol' }],
			[{ id: 'A1', adder: 'alice', secs: 600, at: 1, likers: ['carol'], orphanStart: 0 }]
		);
		const tags = computeTags(st);
		expect(payers(st.songs.A1, st)).toEqual(['carol']);
		expect(tags.get('A1')).toEqual({ start: 0, finish: sec(600), share: sec(600) });
		expect(share(st.songs.A1, st)).toBe(sec(600));
		expect(pendingShares(st, 'carol')).toBe(sec(600));
	});

	it('ignores songs that are not queued', () => {
		const st = base();
		st.songs.A1.status = 'locked';
		expect(computeTags(st).has('A1')).toBe(false);
		expect(mergedQueue(st)).not.toContain('A1');
	});

	it('ties break by addedAt then adderId', () => {
		const st = build(
			[
				{ id: 'zed', lane: ['Z1'] },
				{ id: 'amy', lane: ['M1'] },
				{ id: 'bob', lane: ['B1'] }
			],
			[
				{ id: 'Z1', adder: 'zed', secs: 60, at: 5 },
				{ id: 'M1', adder: 'amy', secs: 60, at: 5 },
				{ id: 'B1', adder: 'bob', secs: 60, at: 3 }
			]
		);
		expect(mergedQueue(st)).toEqual(['B1', 'M1', 'Z1']);
	});
});
