import { describe, expect, it } from 'vitest';
import { apply, QueueError, type QueueEvent } from './reducer';
import { computeTags, mergedQueue } from './tags';
import { emptyQueue, type QueueState } from './types';

const sec = (n: number) => n * 1000;

function add(id: string, adderId: string, secs: number, addedAt = 0): QueueEvent {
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
const join = (id: string): QueueEvent => ({ type: 'join', memberId: id, name: id, isHost: false });
const run = (st: QueueState, ...evs: QueueEvent[]) => evs.reduce(apply, st);

function codeOf(fn: () => unknown): string | undefined {
	try {
		fn();
	} catch (e) {
		if (e instanceof QueueError) return e.code;
		throw e;
	}
	return undefined;
}

/** Alice: A1 (600s) liked by Carol; Alice likes Bob's B1 (180s). Bob committed 1 000 000. */
function scenario(): QueueState {
	let st = run(emptyQueue(), join('alice'), join('bob'), join('carol'));
	st = run(
		st,
		add('A1', 'alice', 600, 1),
		add('B1', 'bob', 180, 2),
		{ type: 'like', memberId: 'carol', songId: 'A1' },
		{ type: 'like', memberId: 'alice', songId: 'B1' }
	);
	st.members.bob.committed = 1_000_000;
	return st;
}

describe('lock', () => {
	it('charges adder net of pending likes', () => {
		const st = scenario();
		expect(mergedQueue(st)[0]).toBe('A1');
		const tag = computeTags(st).get('A1')!;
		expect(tag.start).toBe(90_000);
		const out = apply(st, { type: 'lock', songId: 'A1' });
		expect(out.members.alice.committed).toBe(300_000);
		expect(out.members.carol.committed).toBe(300_000);
		expect(out.songs.A1.status).toBe('locked');
		expect(out.songs.A1.frozen).toEqual({ start: 90_000, finish: 390_000 });
		expect(out.lockedId).toBe('A1');
		expect(out.members.alice.lane).toEqual([]);
		expect(out.members.alice.laneOpenedV).toBeNull();
	});

	it('rejects non-head', () => {
		const st = scenario();
		expect(codeOf(() => apply(st, { type: 'lock', songId: 'B1' }))).toBe('invalid');
	});

	it('rejects when one is already locked', () => {
		const st = run(scenario(), { type: 'lock', songId: 'A1' });
		expect(codeOf(() => apply(st, { type: 'lock', songId: 'B1' }))).toBe('locked');
	});

	it('lock of an orphan charges only likers', () => {
		let st = run(emptyQueue(), join('alice'), join('carol'), add('A1', 'alice', 100));
		st = run(st, { type: 'like', memberId: 'carol', songId: 'A1' }, { type: 'leave', memberId: 'alice' });
		const aliceBefore = st.members.alice.committed;
		const out = apply(st, { type: 'lock', songId: 'A1' });
		expect(out.members.alice.committed).toBe(aliceBefore);
		expect(out.members.carol.committed).toBe(100_000);
		expect(out.songs.A1.status).toBe('locked');
		expect(out.lockedId).toBe('A1');
	});

	it('does not mutate input', () => {
		const st = scenario();
		const snap = structuredClone(st);
		apply(st, { type: 'lock', songId: 'A1' });
		expect(st).toEqual(snap);
	});
});

describe('playing / foreign / idle', () => {
	it('playing sets v = max(v, frozen.start) and retires previous', () => {
		let st = run(scenario(), { type: 'lock', songId: 'A1' }, { type: 'playing', songId: 'A1' });
		expect(st.v).toBe(90_000);
		expect(st.playingId).toBe('A1');
		expect(st.lockedId).toBeNull();
		expect(st.songs.A1.status).toBe('playing');
		st = run(st, { type: 'lock', songId: 'B1' }, { type: 'playing', songId: 'B1' });
		expect(st.songs.A1.status).toBe('played');
		expect(st.playingId).toBe('B1');
	});

	it('playing rejects a song that is not locked', () => {
		const st = scenario();
		expect(codeOf(() => apply(st, { type: 'playing', songId: 'A1' }))).toBe('invalid');
	});

	it('foreign marks playing as played; no-op when idle', () => {
		const st = run(scenario(), { type: 'lock', songId: 'A1' }, { type: 'playing', songId: 'A1' });
		const out = apply(st, { type: 'foreign' });
		expect(out.songs.A1.status).toBe('played');
		expect(out.playingId).toBeNull();
		expect(apply(out, { type: 'foreign' })).toEqual(out);
	});

	it('idle advances v to max committed', () => {
		const out = apply(scenario(), { type: 'idle' });
		expect(out.v).toBe(1_000_000);
		const again = apply(out, { type: 'idle' });
		expect(again.v).toBe(1_000_000);
	});
});

describe('refundLost', () => {
	it('restores committed and laneOpenedV from lockSnapshot', () => {
		const st = scenario();
		const locked = apply(st, { type: 'lock', songId: 'A1' });
		const out = apply(locked, { type: 'refundLost', songId: 'A1' });
		expect(out.members.alice.committed).toBe(st.members.alice.committed);
		expect(out.members.carol.committed).toBe(st.members.carol.committed);
		expect(out.members.alice.laneOpenedV).toBe(st.members.alice.laneOpenedV);
		expect(out.members.alice.lane).toEqual(['A1']);
		expect(out.songs.A1.status).toBe('queued');
		expect(out.songs.A1.frozen).toBeNull();
		expect(out.songs.A1.lockSnapshot).toBeNull();
		expect(out.lockedId).toBeNull();
		expect(mergedQueue(out)[0]).toBe('A1');
	});

	it('puts the song at the front of the adder lane', () => {
		let st = scenario();
		st = run(st, add('A2', 'alice', 50, 3));
		const out = run(st, { type: 'lock', songId: 'A1' }, { type: 'refundLost', songId: 'A1' });
		expect(out.members.alice.lane).toEqual(['A1', 'A2']);
	});

	it('orphan returns to queued without a lane', () => {
		let st = run(emptyQueue(), join('alice'), join('carol'), add('A1', 'alice', 100));
		st = run(st, { type: 'like', memberId: 'carol', songId: 'A1' }, { type: 'leave', memberId: 'alice' });
		const out = run(st, { type: 'lock', songId: 'A1' }, { type: 'refundLost', songId: 'A1' });
		expect(out.members.carol.committed).toBe(st.members.carol.committed);
		expect(out.members.alice.lane).toEqual([]);
		expect(out.songs.A1.status).toBe('queued');
		expect(out.lockedId).toBeNull();
		expect(mergedQueue(out)).toEqual(['A1']);
	});

	it('rejects a song that is not locked', () => {
		expect(codeOf(() => apply(scenario(), { type: 'refundLost', songId: 'A1' }))).toBe('invalid');
	});
});

describe('refundLost after members leave while locked', () => {
	it('adder leaves while locked, then song lost', () => {
		const base = run(emptyQueue(), join('alice'), join('carol'), add('A1', 'alice', 100), add('A2', 'alice', 50, 1));
		// no likers: song is removed
		let out = run(base, { type: 'lock', songId: 'A1' }, { type: 'leave', memberId: 'alice' }, { type: 'refundLost', songId: 'A1' });
		expect(out.songs.A1).toBeUndefined();
		expect(out.members.alice.lane).toEqual([]);
		expect(out.lockedId).toBeNull();
		expect(mergedQueue(out)).toEqual([]);
		// with a liker: orphan frozen at its start, liker pays
		const liked = run(base, { type: 'like', memberId: 'carol', songId: 'A1' });
		const start = computeTags(liked).get('A1')!.start;
		out = run(liked, { type: 'lock', songId: 'A1' }, { type: 'leave', memberId: 'alice' }, { type: 'refundLost', songId: 'A1' });
		expect(out.songs.A1.status).toBe('queued');
		expect(out.songs.A1.orphanStart).toBe(start);
		expect(out.members.alice.lane).toEqual([]);
		expect(mergedQueue(out)).toEqual(['A1']);
		expect(out.members.carol.committed).toBe(liked.members.carol.committed);
	});

	it('likers who left while locked are dropped on refund', () => {
		let st = run(emptyQueue(), join('alice'), join('carol'), join('dan'), add('A1', 'alice', 100));
		st = run(st, { type: 'like', memberId: 'carol', songId: 'A1' }, { type: 'like', memberId: 'dan', songId: 'A1' });
		let out = run(st, { type: 'lock', songId: 'A1' }, { type: 'leave', memberId: 'carol' }, { type: 'refundLost', songId: 'A1' });
		expect(out.songs.A1.likers).toEqual(['dan']);
		// orphan whose likers all left is removed
		st = run(emptyQueue(), join('alice'), join('carol'), add('A1', 'alice', 100));
		st = run(st, { type: 'like', memberId: 'carol', songId: 'A1' }, { type: 'leave', memberId: 'alice' });
		out = run(st, { type: 'lock', songId: 'A1' }, { type: 'leave', memberId: 'carol' }, { type: 'refundLost', songId: 'A1' });
		expect(out.songs.A1).toBeUndefined();
		expect(out.lockedId).toBeNull();
	});
});
