import { fireEvent, render } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import ArtList from './ArtList.fixture.svelte';

const img = (c: HTMLElement) => c.querySelector('img')!;

describe('Art', () => {
	it('keeps the image showing when the server sends a new object for the same song', async () => {
		const { container, rerender } = render(ArtList, { songs: [{ id: 'a', artUrl: 'https://x/a.jpg' }] });
		await fireEvent.load(img(container));
		expect(img(container).classList.contains('loaded')).toBe(true);

		await rerender({ songs: [{ id: 'a', artUrl: 'https://x/a.jpg' }] });
		expect(img(container).classList.contains('loaded')).toBe(true);
	});

	it('starts over when the row shows a different image', async () => {
		const { container, rerender } = render(ArtList, { songs: [{ id: 'a', artUrl: 'https://x/a.jpg' }] });
		await fireEvent.load(img(container));

		await rerender({ songs: [{ id: 'a', artUrl: 'https://x/b.jpg' }] });
		expect(img(container).classList.contains('loaded')).toBe(false);
		await fireEvent.load(img(container));
		expect(img(container).classList.contains('loaded')).toBe(true);
	});

	it('shows the placeholder when the image fails', async () => {
		const { container } = render(ArtList, { songs: [{ id: 'a', artUrl: 'https://x/a.jpg' }] });
		await fireEvent.error(img(container));
		expect(container.querySelector('img')).toBeNull();
		expect(container.querySelector('svg')).not.toBeNull();
	});
});
