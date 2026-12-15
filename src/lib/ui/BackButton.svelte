<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import { afterNavigate, goto } from '$app/navigation';

	/** Goes back in history; on a page opened directly (nothing to go back to), to `fallback`. */
	let { fallback }: { fallback: string } = $props();

	let canGoBack = $state(false);
	afterNavigate(({ from }) => {
		if (from) canGoBack = true;
	});

	function back() {
		if (canGoBack) history.back();
		else goto(fallback, { replace: true });
	}
</script>

<button class="back" aria-label="Back" onclick={back}>
	<span class="disc"><ChevronLeft size={22} strokeWidth={2.25} /></span>
</button>

<style>
	.back {
		flex: none;
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
	}
	.disc {
		width: 34px;
		height: 34px;
		display: grid;
		place-items: center;
		border-radius: 50%;
		background: var(--glass);
		backdrop-filter: blur(8px);
		-webkit-backdrop-filter: blur(8px);
		transition: transform 120ms var(--ease-out);
	}
	.disc :global(svg) {
		margin-left: -2px;
	}
	.back:active .disc {
		transform: scale(0.9);
	}
</style>
