<script lang="ts" module>
	import type { Component } from 'svelte';

	export interface SongAction {
		label: string;
		icon: Component<{ size?: number; strokeWidth?: number }>;
		danger?: boolean;
		run: () => void;
	}
</script>

<script lang="ts">
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import Sheet from './Sheet.svelte';

	/** A ⋯ button that opens a sheet of actions for one song. */
	let { title, actions }: { title: string; actions: SongAction[] } = $props();

	let open = $state(false);

	function pick(a: SongAction) {
		open = false;
		a.run();
	}
</script>

<button class="more" aria-label="More for {title}" onclick={() => (open = true)}>
	<Ellipsis size={20} strokeWidth={2} />
</button>

<Sheet {open} {title} onclose={() => (open = false)}>
	<ul class="actions">
		{#each actions as a (a.label)}
			<li>
				<button class="action" class:danger={a.danger} onclick={() => pick(a)}>
					<a.icon size={22} strokeWidth={2} />{a.label}
				</button>
			</li>
		{/each}
	</ul>
</Sheet>

<style>
	.more {
		position: relative;
		z-index: 1;
		flex: none;
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
		border-radius: 50%;
		color: var(--text-2);
	}
	@media (hover: hover) {
		.more:hover {
			color: var(--text);
		}
	}
	.more:active {
		background: var(--press-strong);
	}
	.actions {
		margin: 12px -16px 0;
		list-style: none;
	}
	.action {
		display: flex;
		align-items: center;
		gap: 16px;
		width: 100%;
		min-height: 56px;
		padding: 0 20px;
		color: var(--text);
		font-size: 16px;
		text-align: left;
	}
	@media (hover: hover) {
		.action:hover {
			background: var(--press);
		}
	}
	.action:active {
		background: var(--press-strong);
	}
	.action.danger {
		color: var(--danger-text);
	}
</style>
