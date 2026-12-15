<script lang="ts">
	import type { Snippet } from 'svelte';
	import { fade, fly } from 'svelte/transition';
	import { LEAVE_MS, MOVE_MS, motion } from './motion';

	/**
	 * A bottom sheet over everything (tab bar included). Closes on Escape or a tap outside, and
	 * gives focus back to whatever opened it.
	 */
	let {
		open,
		title,
		onclose,
		children
	}: { open: boolean; title: string; onclose: () => void; children: Snippet } = $props();

	const id = $props.id();
	const easeOut = (t: number) => 1 - (1 - t) ** 3;

	function focusOnOpen(node: HTMLElement) {
		const opener = document.activeElement as HTMLElement | null;
		node.focus();
		return () => {
			if (opener?.isConnected) opener.focus({ preventScroll: true });
		};
	}

	// The page behind stays put while a sheet is up.
	$effect(() => {
		if (!open) return;
		const prev = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		return () => {
			document.body.style.overflow = prev;
		};
	});

	function onkeydown(e: KeyboardEvent) {
		if (open && e.key === 'Escape') {
			e.preventDefault();
			onclose();
		}
	}
</script>

<svelte:window {onkeydown} />

{#if open}
	<div class="backdrop" aria-hidden="true" onclick={onclose} transition:fade={{ duration: motion(MOVE_MS) }}></div>
	<div
		class="sheet"
		role="dialog"
		aria-modal="true"
		aria-labelledby={id}
		tabindex="-1"
		{@attach focusOnOpen}
		in:fly={{ y: 240, duration: motion(MOVE_MS), easing: easeOut }}
		out:fly={{ y: 240, duration: motion(LEAVE_MS) }}
	>
		<span class="grabber" aria-hidden="true"></span>
		<h2 {id}>{title}</h2>
		{@render children()}
	</div>
{/if}

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: 30;
		background: var(--scrim);
	}
	.sheet {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 31;
		max-width: 560px;
		max-height: 85dvh;
		margin: 0 auto;
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: 8px 16px calc(16px + var(--safe-bottom));
		border-radius: 16px 16px 0 0;
		background: var(--elevated);
		box-shadow: 0 -12px 32px var(--shadow);
	}
	.sheet:focus {
		outline: none;
	}
	.grabber {
		display: block;
		width: 36px;
		height: 4px;
		margin: 0 auto 14px;
		border-radius: 2px;
		background: var(--hairline);
	}
	h2 {
		padding: 0 4px;
		font-size: 18px;
		font-weight: 700;
		line-height: 24px;
		text-align: center;
	}
</style>
