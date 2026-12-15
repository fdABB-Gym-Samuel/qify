import { describe, expect, it } from 'vitest';
import { apply, QueueError, type QueueEvent } from './reducer';
import { computeTags, mergedQueue } from './tags';
import { emptyQueue, type QueueState } from './types';

const sec = (n: number) => n * 1000;

function song(id: string, adderId: string, secs = 100, addedAt = 0): Extract<QueueEvent, { type: 'add' }> {
	return {
		type: 'add',
		song: {
			id,
			trackUri: `spotify:track:${id}`,
			title: id,
			artists: 'x',
			artUrl: null,
			durationMs: sec(secs),
			adderId,
			addedAt
		}
	};
}

function run(st: QueueState, ...evs: QueueEvent[]): QueueState {
	return evs.reduce(apply, st);
}

const join = (id: string, isHost = false): QueueEvent => ({ type: 'join', memberId: id, name: id, isHost });

function codeOf(fn: () => unknown): string | undefined {
	try {
		fn();
	} catch (e) {
		if (e instanceof QueueError) return e.code;
		throw e;
	}
	return undefined;
}

describe('join', () => {
	it('creates member with committed = v', () => {
		const st = { ...emptyQueue(), v: 42 };
		const out = apply(st, join('a', true));
		expect(out.members.a).toMatchObject({
			id: 'a',
			isHost: true,
			active: true,
			committed: 42,
			laneOpenedV: null,
			lane: []
		});
	});

	it('rejoin restores with the same committed', () => {
		let st = run(emptyQueue(), join('a'));
		st.members.a.committed = 7;
		st = run({ ...st, v: 50 }, { type: 'leave', memberId: 'a' }, join('a'));
		expect(st.members.a.active).toBe(true);
		expect(st.members.a.committed).toBe(7);
	});

	it('does not mutate the input', () => {
		const st = emptyQueue();
		apply(st, join('a'));
		expect(st.members).toEqual({});
	});
});

describe('add', () => {
	it('opens lane at V', () => {
		let st = run({ ...emptyQueue(), v: 30 }, join('a'));
		st = apply(st, song('a1', 'a'));
		expect(st.members.a.laneOpenedV).toBe(30);
		expect(st.members.a.lane).toEqual(['a1']);
		expect(st.songs.a1).toMatchObject({
			status: 'queued',
			likers: [],
			orphanStart: null,
			frozen: null,
			lockSnapshot: null
		});
	});

	it('keeps laneOpenedV when the lane already has songs', () => {
		let st = run({ ...emptyQueue(), v: 30 }, join('a'), song('a1', 'a'));
		st = apply({ ...st, v: 90 }, song('a2', 'a'));
		expect(st.members.a.laneOpenedV).toBe(30);
		expect(st.members.a.lane).toEqual(['a1', 'a2']);
	});

	it('rejects unknown adder and duplicate song id', () => {
		const st = run(emptyQueue(), join('a'), song('a1', 'a'));
		expect(codeOf(() => apply(st, song('z1', 'zed')))).toBe('not_found');
		expect(codeOf(() => apply(st, song('a1', 'a')))).toBe('invalid');
	});
});

describe('remove', () => {
	const base = () => run(emptyQueue(), join('a'), join('b'), song('a1', 'a'), song('a2', 'a'));

	it('removes own queued song', () => {
		const st = apply(base(), { type: 'remove', memberId: 'a', songId: 'a1' });
		expect(st.songs.a1).toBeUndefined();
		expect(st.members.a.lane).toEqual(['a2']);
	});

	it("rejects removing someone else's song", () => {
		expect(codeOf(() => apply(base(), { type: 'remove', memberId: 'b', songId: 'a1' }))).toBe(
			'forbidden'
		);
	});

	it('rejects removing a locked song', () => {
		const st = base();
		st.songs.a1.status = 'locked';
		expect(codeOf(() => apply(st, { type: 'remove', memberId: 'a', songId: 'a1' }))).toBe('locked');
	});

	it('unknown song is not_found', () => {
		expect(codeOf(() => apply(base(), { type: 'remove', memberId: 'a', songId: 'nope' }))).toBe(
			'not_found'
		);
	});

	it('emptying a lane resets laneOpenedV to null', () => {
		let st = run({ ...emptyQueue(), v: 5 }, join('a'), song('a1', 'a'));
		expect(st.members.a.laneOpenedV).toBe(5);
		st = apply(st, { type: 'remove', memberId: 'a', songId: 'a1' });
		expect(st.members.a.laneOpenedV).toBeNull();
	});
});

describe('reorder', () => {
	const base = () =>
		run(emptyQueue(), join('b'), song('B1', 'b'), song('B2', 'b'), song('B3', 'b'));

	it('applies a permutation and recomputes tags', () => {
		const st = apply(base(), { type: 'reorder', memberId: 'b', lane: ['B3', 'B1', 'B2'] });
		expect(st.members.b.lane).toEqual(['B3', 'B1', 'B2']);
		expect(computeTags(st).get('B3')!.start).toBe(0);
	});

	it('must be a permutation of the current lane', () => {
		const st = base();
		const bad = (lane: string[]) =>
			codeOf(() => apply(st, { type: 'reorder', memberId: 'b', lane }));
		expect(bad(['B1', 'B2'])).toBe('invalid');
		expect(bad(['B1', 'B2', 'B3', 'B4'])).toBe('invalid');
		expect(bad(['B1', 'B1', 'B2'])).toBe('invalid');
		expect(bad(['B1', 'B2', 'X'])).toBe('invalid');
	});
});

describe('like / unlike', () => {
	const base = () => run(emptyQueue(), join('a'), join('c'), song('a1', 'a'));

	it('adds a liker, idempotently', () => {
		const st = run(base(), { type: 'like', memberId: 'c', songId: 'a1' }, {
			type: 'like',
			memberId: 'c',
			songId: 'a1'
		});
		expect(st.songs.a1.likers).toEqual(['c']);
	});

	it('unlike removes, idempotently', () => {
		const st = run(
			base(),
			{ type: 'like', memberId: 'c', songId: 'a1' },
			{ type: 'unlike', memberId: 'c', songId: 'a1' },
			{ type: 'unlike', memberId: 'c', songId: 'a1' }
		);
		expect(st.songs.a1.likers).toEqual([]);
	});

	it('cannot like own song', () => {
		expect(codeOf(() => apply(base(), { type: 'like', memberId: 'a', songId: 'a1' }))).toBe(
			'forbidden'
		);
	});

	it('cannot like locked or playing songs', () => {
		for (const status of ['locked', 'playing'] as const) {
			const st = base();
			st.songs.a1.status = status;
			expect(codeOf(() => apply(st, { type: 'like', memberId: 'c', songId: 'a1' }))).toBe('locked');
		}
	});

	it('cannot unlike a locked song', () => {
		const st = run(base(), { type: 'like', memberId: 'c', songId: 'a1' });
		st.songs.a1.status = 'locked';
		expect(codeOf(() => apply(st, { type: 'unlike', memberId: 'c', songId: 'a1' }))).toBe('locked');
	});

	it('liking moves the liker own songs later', () => {
		let st = run(base(), join('d'), song('c1', 'c', 50), song('d9', 'd', 100));
		const before = computeTags(st).get('c1')!.start;
		st = apply(st, { type: 'like', memberId: 'c', songId: 'a1' });
		expect(computeTags(st).get('c1')!.start).toBe(before + sec(50));
	});
});

describe('leave', () => {
	function scene() {
		let st = run(
			emptyQueue(),
			join('alice'),
			join('carol'),
			join('bob'),
			song('A1', 'alice', 100),
			song('A2', 'alice', 100),
			song('B1', 'bob', 60),
			song('C1', 'carol', 60)
		);
		st = run(
			st,
			{ type: 'like', memberId: 'carol', songId: 'A1' },
			{ type: 'like', memberId: 'alice', songId: 'B1' }
		);
		return st;
	}

	it('deletes unliked songs, orphans liked ones, drops her likes', () => {
		const st = scene();
		const aliceA1Start = computeTags(st).get('A1')!.start;
		const out = apply(st, { type: 'leave', memberId: 'alice' });
		expect(out.songs.A2).toBeUndefined();
		expect(out.songs.A1).toMatchObject({ status: 'queued', orphanStart: aliceA1Start });
		expect(out.songs.B1.likers).toEqual([]);
		expect(out.members.alice.active).toBe(false);
		expect(out.members.alice.lane).toEqual([]);
		expect(out.members.alice.laneOpenedV).toBeNull();
		expect(computeTags(out).get('A1')!.start).toBe(aliceA1Start);
	});

	it('does not mutate the input', () => {
		const st = scene();
		const snap = structuredClone(st);
		apply(st, { type: 'leave', memberId: 'alice' });
		expect(st).toEqual(snap);
	});

	it('orphan losing its last liker (unlike) is removed', () => {
		let st = apply(scene(), { type: 'leave', memberId: 'alice' });
		st = apply(st, { type: 'unlike', memberId: 'carol', songId: 'A1' });
		expect(st.songs.A1).toBeUndefined();
	});

	it('orphan losing its last liker (leave) is removed', () => {
		let st = apply(scene(), { type: 'leave', memberId: 'alice' });
		st = apply(st, { type: 'leave', memberId: 'carol' });
		expect(st.songs.A1).toBeUndefined();
	});

	it('unknown member is not_found', () => {
		expect(codeOf(() => apply(scene(), { type: 'leave', memberId: 'zed' }))).toBe('not_found');
	});
});

describe('pass (let the next song go first)', () => {
	// Everyone starts level, so ties are broken by the order songs were added.
	const base = () =>
		run(
			emptyQueue(),
			join('a'),
			join('b'),
			join('c'),
			song('A1', 'a', 100, 0),
			song('B1', 'b', 100, 1),
			song('C1', 'c', 100, 2),
			song('A2', 'a', 100, 3),
			song('B2', 'b', 100, 4)
		);
	const pass = (memberId: string, songId: string): QueueEvent => ({ type: 'pass', memberId, songId });

	it('moves my song one place back, behind the song that was next', () => {
		expect(mergedQueue(base())).toEqual(['A1', 'B1', 'C1', 'A2', 'B2']);
		const st = apply(base(), pass('a', 'A1'));
		expect(mergedQueue(st)).toEqual(['B1', 'A1', 'C1', 'A2', 'B2']);
		expect(mergedQueue(apply(st, pass('a', 'A1')))).toEqual(['B1', 'C1', 'A1', 'A2', 'B2']);
	});

	it('when my own song is next, the two swap in my lane', () => {
		const st = run(base(), pass('a', 'A1'), pass('a', 'A1'), pass('a', 'A1'));
		expect(mergedQueue(st)).toEqual(['B1', 'C1', 'A2', 'A1', 'B2']);
		expect(st.members.a.lane).toEqual(['A2', 'A1']);
	});

	it('changes nobody’s cost', () => {
		const before = computeTags(base());
		const after = computeTags(apply(base(), pass('a', 'A1')));
		for (const id of ['B1', 'C1', 'B2']) expect(after.get(id)).toEqual(before.get(id));
	});

	it('the song that went first stays first once played, and mine plays next', () => {
		let st = apply(base(), pass('a', 'A1'));
		st = run(st, { type: 'lock', songId: 'B1' }, { type: 'playing', songId: 'B1' });
		expect(mergedQueue(st)[0]).toBe('A1');
	});

	it('only the adder can pass, only while queued, and not the last song', () => {
		expect(codeOf(() => apply(base(), pass('b', 'A1')))).toBe('forbidden');
		expect(codeOf(() => apply(base(), pass('b', 'B2')))).toBe('invalid');
		const locked = apply(base(), { type: 'lock', songId: 'A1' });
		expect(codeOf(() => apply(locked, pass('a', 'A1')))).toBe('locked');
		expect(codeOf(() => apply(base(), pass('a', 'nope')))).toBe('not_found');
	});

	it('a liked song can be passed by its adder alone', () => {
		const st = run(base(), { type: 'like', memberId: 'c', songId: 'A1' }, pass('a', 'A1'));
		expect(mergedQueue(st).indexOf('A1')).toBeGreaterThan(mergedQueue(st).indexOf('B1'));
	});
});
