<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import Plus from '@lucide/svelte/icons/plus';
	import { onDestroy } from 'svelte';

	/** How long the check stays before the button is a plus again. */
	const DONE_MS = 1500;

	/**
	 * One tap adds. The check shows at once and reverts after 1.5 s; tapping again adds again
	 * (duplicates are allowed). `onadd` resolves to the new song's id, or null if it failed.
	 * With `row`, the button's tap area covers its row (the nearest positioned ancestor).
	 */
	let { onadd, row = false }: { onadd: () => Promise<string | null>; row?: boolean } = $props();

	let done = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	/** Only the latest tap decides what the button shows. */
	let tap = 0;

	function reset() {
		clearTimeout(timer);
		done = false;
	}

	async function add() {
		const mine = ++tap;
		clearTimeout(timer);
		done = true;
		timer = setTimeout(reset, DONE_MS);
		let id: string | null = null;
		try {
			id = await onadd();
		} catch {
			id = null;
		}
		if (id === null && mine === tap) reset();
	}

	onDestroy(() => clearTimeout(timer));
</script>

<button class="add" class:row class:done aria-label={done ? 'Added' : 'Add to queue'} onclick={add}>
	{#if done}
		<span class="icon in"><Check size={22} strokeWidth={2.5} /></span>
	{:else}
		<span class="icon"><Plus size={22} strokeWidth={2} /></span>
	{/if}
</button>

<style>
	.add {
		flex: none;
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
		border-radius: 50%;
		color: var(--icon-1);
		transition: color 120ms;
	}
	.add.done {
		color: var(--accent);
	}
	/* The whole row is the button. */
	.add.row::after {
		content: '';
		position: absolute;
		inset: 0;
		transition: background-color 120ms;
	}
	@media (hover: hover) {
		.add.row:hover::after {
			background: var(--press);
		}
	}
	.add.row:active::after {
		background: var(--press-strong);
	}
	.add.row:focus-visible {
		outline: none;
	}
	.add.row:focus-visible::after {
		outline: 2px solid var(--accent);
		outline-offset: -2px;
	}
	.icon {
		display: grid;
		transition: transform 120ms var(--ease-out);
	}
	.add:active .icon,
	.add.row:active .icon {
		transform: scale(0.85);
	}
	.icon.in {
		animation: pop 260ms var(--ease-out);
	}
	@keyframes pop {
		from {
			transform: scale(0.4);
			opacity: 0.4;
		}
		60% {
			transform: scale(1.15);
		}
	}
</style>
