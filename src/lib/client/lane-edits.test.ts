import { describe, expect, it, vi } from 'vitest';
import { createLaneEdits } from './lane-edits.svelte';

type Song = { id: string };
const songs = (...ids: string[]): Song[] => ids.map((id) => ({ id }));
const ids = (list: Song[]) => list.map((s) => s.id);

/** A deferred promise, so each test decides when the server answers. */
function deferred() {
	let resolve!: () => void;
	let reject!: (e: unknown) => void;
	const promise = new Promise<void>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

function setup(initial: Song[]) {
	let server = initial;
	const calls: { action: string; body: Record<string, unknown>; d: ReturnType<typeof deferred> }[] = [];
	const onError = vi.fn();
	const edits = createLaneEdits<Song>({
		serverLane: () => server,
		send: (action, body) => {
			const d = deferred();
			calls.push({ action, body, d });
			return d.promise;
		},
		onError
	});
	/** A new view from the server arrives. */
	const push = (next: Song[]) => {
		server = next;
		edits.settle();
	};
	return { edits, calls, onError, push };
}

describe('createLaneEdits', () => {
	it('shows a reorder at once and posts the new lane', () => {
		const { edits, calls } = setup(songs('a', 'b', 'c'));
		edits.reorder(['c', 'a', 'b']);
		expect(ids(edits.lane)).toEqual(['c', 'a', 'b']);
		expect(calls).toHaveLength(1);
		expect(calls[0]).toMatchObject({ action: 'reorder', body: { lane: ['c', 'a', 'b'] } });
	});

	it('does nothing when the order did not change', () => {
		const { edits, calls } = setup(songs('a', 'b'));
		edits.reorder(['a', 'b']);
		expect(calls).toHaveLength(0);
	});

	it('settles when the server view agrees before the request resolves', async () => {
		const { edits, calls, push } = setup(songs('a', 'b', 'c'));
		const p = edits.reorder(['c', 'a', 'b']);
		push(songs('c', 'a', 'b'));
		expect(ids(edits.lane)).toEqual(['c', 'a', 'b']);
		calls[0].d.resolve();
		await p;
		// No pending order left: the next server view is shown as is.
		push(songs('a', 'c', 'b'));
		expect(ids(edits.lane)).toEqual(['a', 'c', 'b']);
	});

	it('after success, keeps the order until the next server view, then follows the server', async () => {
		const { edits, calls, push } = setup(songs('a', 'b', 'c'));
		const p = edits.reorder(['c', 'a', 'b']);
		calls[0].d.resolve();
		await p;
		expect(ids(edits.lane)).toEqual(['c', 'a', 'b']);
		push(songs('c', 'a', 'b'));
		expect(ids(edits.lane)).toEqual(['c', 'a', 'b']);
		push(songs('b', 'c', 'a'));
		expect(ids(edits.lane)).toEqual(['b', 'c', 'a']);
	});

	it('keeps the pending order across unrelated server views while the request is in flight', () => {
		const { edits, push } = setup(songs('a', 'b', 'c'));
		edits.reorder(['c', 'a', 'b']);
		push(songs('a', 'b', 'c'));
		expect(ids(edits.lane)).toEqual(['c', 'a', 'b']);
	});

	it('a failed reorder rolls back to the server lane and reports the error', async () => {
		const { edits, calls, onError } = setup(songs('a', 'b', 'c'));
		const p = edits.reorder(['c', 'a', 'b']);
		const err = new Error('invalid');
		calls[0].d.reject(err);
		await p;
		expect(ids(edits.lane)).toEqual(['a', 'b', 'c']);
		expect(onError).toHaveBeenCalledWith('reorder', err);
	});

	it('a stale failure does not roll back a newer drag', async () => {
		const { edits, calls, onError } = setup(songs('a', 'b', 'c'));
		const first = edits.reorder(['c', 'a', 'b']);
		const second = edits.reorder(['b', 'c', 'a']);
		calls[0].d.reject(new Error('network'));
		await first;
		expect(ids(edits.lane)).toEqual(['b', 'c', 'a']);
		expect(onError).not.toHaveBeenCalled();
		calls[1].d.resolve();
		await second;
		expect(ids(edits.lane)).toEqual(['b', 'c', 'a']);
	});

	it('a remove marks the song until the server drops it', async () => {
		const { edits, calls, push } = setup(songs('a', 'b'));
		const p = edits.remove('a');
		expect(calls[0]).toMatchObject({ action: 'remove', body: { songId: 'a' } });
		expect(edits.isRemoving('a')).toBe(true);
		expect(ids(edits.lane)).toEqual(['a', 'b']);
		calls[0].d.resolve();
		await p;
		expect(edits.isRemoving('a')).toBe(true);
		push(songs('b'));
		expect(edits.isRemoving('a')).toBe(false);
		expect(ids(edits.lane)).toEqual(['b']);
	});

	it('a failed remove restores the song and reports the error', async () => {
		const { edits, calls, onError } = setup(songs('a', 'b'));
		const p = edits.remove('a');
		const err = new Error('locked');
		calls[0].d.reject(err);
		await p;
		expect(edits.isRemoving('a')).toBe(false);
		expect(ids(edits.lane)).toEqual(['a', 'b']);
		expect(onError).toHaveBeenCalledWith('remove', err);
	});

	it('a reorder leaves out a song that is being removed', () => {
		const { edits, calls } = setup(songs('a', 'b', 'c'));
		edits.remove('b');
		edits.reorder(['c', 'b', 'a']);
		expect(calls[1]).toMatchObject({ action: 'reorder', body: { lane: ['c', 'a'] } });
	});
});
