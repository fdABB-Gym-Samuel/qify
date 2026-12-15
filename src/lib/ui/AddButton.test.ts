import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AddButton from './AddButton.svelte';

describe('AddButton', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('a click calls onadd once and shows the check', async () => {
		const onadd = vi.fn(async () => 'song-1');
		render(AddButton, { onadd });
		await fireEvent.click(screen.getByRole('button', { name: 'Add to queue' }));
		expect(onadd).toHaveBeenCalledTimes(1);
		expect(screen.getByRole('button', { name: 'Added' })).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Add to queue' })).toBeNull();
	});

	it('reverts to plus after 1500 ms', async () => {
		render(AddButton, { onadd: async () => 'song-1' });
		await fireEvent.click(screen.getByRole('button', { name: 'Add to queue' }));
		await vi.advanceTimersByTimeAsync(1499);
		expect(screen.getByRole('button', { name: 'Added' })).toBeTruthy();
		await vi.advanceTimersByTimeAsync(1);
		expect(screen.getByRole('button', { name: 'Add to queue' })).toBeTruthy();
	});

	it('a second click during the check adds again and restarts the 1500 ms', async () => {
		const onadd = vi.fn(async () => 'song');
		render(AddButton, { onadd });
		await fireEvent.click(screen.getByRole('button', { name: 'Add to queue' }));
		await vi.advanceTimersByTimeAsync(1000);
		await fireEvent.click(screen.getByRole('button', { name: 'Added' }));
		expect(onadd).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(1000);
		expect(screen.getByRole('button', { name: 'Added' })).toBeTruthy();
		await vi.advanceTimersByTimeAsync(500);
		expect(screen.getByRole('button', { name: 'Add to queue' })).toBeTruthy();
	});

	it('a failed add reverts to plus at once', async () => {
		render(AddButton, { onadd: async () => null });
		await fireEvent.click(screen.getByRole('button', { name: 'Add to queue' }));
		await vi.advanceTimersByTimeAsync(0);
		expect(screen.getByRole('button', { name: 'Add to queue' })).toBeTruthy();
	});

	it('a rejected add reverts to plus at once', async () => {
		render(AddButton, { onadd: () => Promise.reject(new Error('network')) });
		await fireEvent.click(screen.getByRole('button', { name: 'Add to queue' }));
		await vi.advanceTimersByTimeAsync(0);
		expect(screen.getByRole('button', { name: 'Add to queue' })).toBeTruthy();
	});
});
