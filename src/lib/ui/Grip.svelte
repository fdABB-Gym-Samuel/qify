<script lang="ts">
	import GripVertical from '@lucide/svelte/icons/grip-vertical';
	import { dragHandle } from 'svelte-dnd-action';

	/** The handle that drags a row of a ReorderList. */
	let { label }: { label: string } = $props();
</script>

<span class="grip" use:dragHandle aria-label={label}>
	<GripVertical size={20} strokeWidth={2} />
</span>

<style>
	.grip {
		flex: none;
		width: 44px;
		height: 44px;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: 8px;
		color: var(--icon-2);
		cursor: grab;
		touch-action: none;
	}
	@media (hover: hover) {
		.grip:hover {
			color: var(--text);
		}
	}
	.grip:active,
	:global(#dnd-action-dragged-el) .grip {
		color: var(--text);
		cursor: grabbing;
	}
</style>
