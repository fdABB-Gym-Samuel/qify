import { describe, expect, it } from 'vitest';
import { apply, type QueueEvent } from './reducer';
import { etas, nextEtaFor } from './eta';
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

function setup(): QueueState {
	// L (200s, alice) locked; X (180s, bob) and Y (240s, carol) queued.
	let st = run(emptyQueue(), join('alice'), join('bob'), join('carol'));
	st = run(st, add('L', 'alice', 200, 1), { type: 'lock', songId: 'L' });
	st = run(st, add('X', 'bob', 180, 2), add('Y', 'carol', 240, 3));
	st.members.carol.laneOpenedV = 1; // Y after X
	st.members.carol.committed = 1;
	return st;
}

describe('etas', () => {
	it('locked first then merged queue', () => {
		const st = setup();
		const e = etas(st, 100_000);
		expect(e.get('L')).toBe(100_000);
		expect(e.get('X')).toBe(300_000);
		expect(e.get('Y')).toBe(480_000);
	});

	it('without a locked song the head gets the remaining time', () => {
		let st = run(emptyQueue(), join('a'), add('S', 'a', 100));
		st = run(st);
		expect(etas(st, 5_000).get('S')).toBe(5_000);
	});
});

describe('nextEtaFor', () => {
	it('returns own song ETA', () => {
		const st = setup();
		expect(nextEtaFor(st, 'bob', 100_000)).toBe(300_000);
		expect(nextEtaFor(st, 'alice', 100_000)).toBe(100_000);
	});

	it('without songs returns the ETA a zero-length song would get', () => {
		let st = setup();
		st = run(st, join('dave'));
		// dave: committed = v (0), start 0; X start 0 (tie, goes last), Y start 1 > 0.
		// Ahead: L (locked) + X. ETA = 100000 + 200000 + 180000
		expect(nextEtaFor(st, 'dave', 100_000)).toBe(480_000);
	});

	it('goes before songs with a later start', () => {
		let st = setup();
		st = run(st, join('dave'));
		st.members.dave.committed = 0;
		st.v = 0;
		st.members.bob.committed = 500_000; // X start 500000
		st.members.carol.committed = 500_000;
		// dave start 0 -> only locked L ahead
		expect(nextEtaFor(st, 'dave', 100_000)).toBe(300_000);
	});
});
