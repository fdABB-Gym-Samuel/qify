<script lang="ts">
	import Music from '@lucide/svelte/icons/music';

	/** A fixed-size square for album art: the box never changes size, so nothing shifts when the image loads. */
	let {
		src,
		size = 44,
		radius = 4,
		class: className = ''
	}: { src: string | null; size?: number | string; radius?: number; class?: string } = $props();

	// Keyed by the URL, so a row reused for another song starts over, while a new object for the
	// same song (every server update) keeps its image showing.
	let loadedSrc = $state<string | null>(null);
	let failedSrc = $state<string | null>(null);
	const loaded = $derived(src !== null && loadedSrc === src);
	const failed = $derived(src !== null && failedSrc === src);

	const dim = $derived(typeof size === 'number' ? `${size}px` : size);
	const iconSize = $derived(typeof size === 'number' ? Math.round(size * 0.42) : 40);
</script>

<div
	class={['art', className, { ready: loaded && !failed }]}
	style:width={dim}
	style:height={typeof size === 'number' ? dim : undefined}
	style:border-radius="{radius}px"
	aria-hidden="true"
>
	{#if src && !failed}
		<img
			{src}
			alt=""
			loading="lazy"
			decoding="async"
			draggable="false"
			class:loaded
			onload={() => (loadedSrc = src)}
			onerror={() => (failedSrc = src)}
		/>
	{:else}
		<Music size={iconSize} strokeWidth={1.75} />
	{/if}
</div>

<style>
	.art {
		position: relative;
		flex: none;
		aspect-ratio: 1;
		overflow: hidden;
		background: var(--elevated);
		color: var(--art-icon);
		display: grid;
		place-items: center;
	}
	/* Pulse until the image arrives. */
	.art:not(.ready):has(img) {
		animation: pulse 1.4s ease-in-out infinite;
	}
	img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		opacity: 0;
		transition: opacity 220ms ease-out;
	}
	img.loaded {
		opacity: 1;
	}
	@keyframes pulse {
		50% {
			background: var(--art-pulse);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.art {
			animation: none !important;
		}
	}
</style>
