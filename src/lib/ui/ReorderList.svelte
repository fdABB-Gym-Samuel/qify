<script lang="ts" generics="T extends { id: string }">
	import type { Snippet } from 'svelte';
	import { flip } from 'svelte/animate';
	import {
		dragHandleZone,
		SHADOW_ITEM_MARKER_PROPERTY_NAME,
		SOURCES,
		type DndEvent
	} from 'svelte-dnd-action';
	import { MOVE_MS, motion } from './motion';

	/**
	 * A list whose rows can be dragged by a Grip inside them (rows without one stay put).
	 * `onreorder` gets the rows in their new order after a drop.
	 */
	let {
		items,
		type,
		label,
		gone = () => false,
		onreorder,
		row
	}: {
		items: T[];
		/** Rows only move between lists of the same type. */
		type: string;
		label?: string;
		/** Rows being removed fold away. */
		gone?: (id: string) => boolean;
		onreorder: (items: T[]) => void;
		row: Snippet<[T]>;
	} = $props();

	type Row = T & { [SHADOW_ITEM_MARKER_PROPERTY_NAME]?: boolean };

	const flipMs = $derived(motion(MOVE_MS));
	/** While dragging: the list as the drag library arranges it. */
	let dragItems = $state<Row[] | null>(null);
	const shown = $derived<Row[]>(dragItems ?? items);

	function consider(e: CustomEvent<DndEvent<Row>>) {
		dragItems = e.detail.items;
	}

	function finalize(e: CustomEvent<DndEvent<Row>>) {
		// The library focuses the dropped row; only a keyboard drag should keep that focus ring.
		const focused = document.activeElement;
		if (
			e.detail.info.source === SOURCES.POINTER &&
			focused instanceof HTMLElement &&
			focused.closest('.item')
		) {
			focused.blur();
		}
		dragItems = null;
		onreorder(e.detail.items);
	}
</script>

<div
	class="zone"
	aria-label={label}
	use:dragHandleZone={{ items: shown, flipDurationMs: flipMs, dropTargetStyle: {}, type }}
	onconsider={consider}
	onfinalize={finalize}
>
	{#each shown as s (s.id)}
		<div
			class="item"
			class:gone={gone(s.id)}
			class:shadow={s[SHADOW_ITEM_MARKER_PROPERTY_NAME]}
			animate:flip={{ duration: flipMs }}
		>
			{@render row(s)}
		</div>
	{/each}
</div>

<style>
	.zone {
		outline: none;
	}
	.item {
		position: relative;
		background: var(--bg);
	}
	.item.gone {
		overflow: hidden;
		pointer-events: none;
		animation: fold 200ms var(--ease-out) forwards;
	}
	@keyframes fold {
		from {
			max-height: 64px;
		}
		to {
			max-height: 0;
			opacity: 0;
		}
	}

	/* The gap a dragged row will drop into. */
	.item.shadow > :global(*) {
		visibility: hidden;
	}
	.item.shadow {
		background: var(--surface);
		border-radius: 8px;
	}
	/* The row under the finger (the library moves a copy of the row to <body>). */
	.item:global(#dnd-action-dragged-el) {
		outline: none;
		border-radius: 8px;
		background: var(--elevated);
		box-shadow: 0 10px 28px var(--shadow-lifted);
	}
</style>
