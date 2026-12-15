<script lang="ts">
	import Heart from '@lucide/svelte/icons/heart';

	let {
		liked,
		title,
		onclick,
		size = 20
	}: { liked: boolean; title: string; onclick: () => void; size?: number } = $props();

	// Only animate a fresh like, not hearts that were already filled on load.
	let pop = $state(false);
</script>

<button
	class="like"
	class:liked
	class:pop
	aria-pressed={liked}
	aria-label={liked ? `Unlike ${title}` : `Like ${title}`}
	onclick={() => {
		pop = !liked;
		onclick();
	}}
	onanimationend={() => (pop = false)}
>
	<Heart {size} strokeWidth={2} fill={liked ? 'currentColor' : 'none'} />
</button>

<style>
	.like {
		flex: none;
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
		border-radius: 50%;
		color: var(--text-2);
		transition: color 120ms;
	}
	.like.liked {
		color: var(--accent);
	}
	.like.pop :global(svg) {
		animation: pop 260ms var(--ease-out);
	}
	.like:active :global(svg) {
		transform: scale(0.88);
	}
	@keyframes pop {
		40% {
			transform: scale(1.22);
		}
	}
</style>
