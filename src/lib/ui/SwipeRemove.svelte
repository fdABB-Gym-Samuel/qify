<script lang="ts" module>
	/** One row is open at a time, across every list on the page. */
	let openId = $state<string | null>(null);
</script>

<script lang="ts">
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import type { Snippet } from 'svelte';

	/**
	 * On touch screens, swipe a row left (or long-press it) to show its Remove button. Mouse and
	 * pen do nothing here: on a computer the row's ⋯ menu removes.
	 */
	let {
		id,
		onremove,
		children
	}: { id: string; onremove: () => void; children: Snippet } = $props();

	/** How far a row slides to show Remove. */
	const REVEAL_PX = 96;
	const LONG_PRESS_MS = 450;
	/** Movement that turns a press into a swipe or a scroll. */
	const SLOP_PX = 8;

	const open = $derived(openId === id);
	let swipeDx = $state<number | null>(null);
	let press: {
		x: number;
		y: number;
		base: number;
		axis: 'x' | 'y' | null;
		held: boolean;
		timer: ReturnType<typeof setTimeout>;
	} | null = null;

	const dx = $derived(swipeDx ?? (open ? -REVEAL_PX : 0));

	function onpointerdown(e: PointerEvent) {
		if (e.pointerType !== 'touch') return;
		if ((e.target as Element).closest('.grip, button, a')) {
			openId = null;
			return;
		}
		const timer = setTimeout(() => {
			if (!press || press.axis) return;
			press.held = true;
			openId = id;
			navigator.vibrate?.(8);
		}, LONG_PRESS_MS);
		press = { x: e.clientX, y: e.clientY, base: open ? -REVEAL_PX : 0, axis: null, held: false, timer };
	}

	function onpointermove(e: PointerEvent) {
		if (!press) return;
		const mx = e.clientX - press.x;
		const my = e.clientY - press.y;
		if (!press.axis) {
			if (Math.hypot(mx, my) < SLOP_PX) return;
			clearTimeout(press.timer);
			if (press.held) return;
			press.axis = Math.abs(mx) > Math.abs(my) ? 'x' : 'y';
			if (press.axis === 'y') {
				press = null;
				return;
			}
			(e.currentTarget as Element).setPointerCapture(e.pointerId);
			if (!open) openId = null;
		}
		// A little give past the button, none to the right.
		const raw = press.base + mx;
		swipeDx = raw < -REVEAL_PX ? -REVEAL_PX + (raw + REVEAL_PX) / 4 : Math.min(0, raw);
	}

	function onpointerup() {
		if (!press) return;
		clearTimeout(press.timer);
		if (press.axis === 'x' && swipeDx !== null) {
			openId = swipeDx < -REVEAL_PX / 2 ? id : null;
		} else if (!press.axis && !press.held && openId) {
			// A tap anywhere on a row closes the open one.
			openId = null;
		}
		swipeDx = null;
		press = null;
	}

	function onpointercancel() {
		if (press) clearTimeout(press.timer);
		swipeDx = null;
		press = null;
	}

	function oncontextmenu(e: MouseEvent) {
		// A touch long-press fires this too; we handle the hold ourselves. A right-click is left alone.
		if (press) e.preventDefault();
	}

	function onwindowpointerdown(e: PointerEvent) {
		if (open && !(e.target as Element).closest?.('.swipe.open')) openId = null;
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && open) openId = null;
	}

	function remove() {
		openId = null;
		onremove();
	}
</script>

<svelte:window onpointerdown={onwindowpointerdown} {onkeydown} />

<div class="swipe" class:open>
	<button
		class="remove"
		tabindex={open ? 0 : -1}
		aria-hidden={!open}
		style:opacity={Math.min(1, -dx / (REVEAL_PX * 0.6))}
		onclick={remove}
	>
		<Trash2 size={20} strokeWidth={2} />Remove
	</button>
	<div
		class="fg"
		class:moving={swipeDx !== null}
		style:transform={dx ? `translateX(${dx}px)` : undefined}
		{onpointerdown}
		{onpointermove}
		{onpointerup}
		{onpointercancel}
		{oncontextmenu}
		role="presentation"
	>
		{@render children()}
	</div>
</div>

<style>
	.swipe {
		position: relative;
		overflow: hidden;
	}
	.fg {
		position: relative;
		background: var(--bg);
		touch-action: pan-y;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
		transition: transform 200ms var(--ease-out);
	}
	.fg.moving {
		transition: none;
	}
	:global(#dnd-action-dragged-el) .fg {
		background: var(--elevated);
		transform: none !important;
	}
	:global(#dnd-action-dragged-el) .remove {
		display: none;
	}
	.remove {
		position: absolute;
		top: 0;
		right: 0;
		bottom: 0;
		width: 96px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 4px;
		background: var(--danger);
		color: var(--on-danger);
		font-size: 12px;
		font-weight: 600;
	}
	.remove:active {
		background: var(--danger-press);
	}
</style>
