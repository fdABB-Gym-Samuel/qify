<script lang="ts">
	import Disc3 from '@lucide/svelte/icons/disc-3';
	import ListMusic from '@lucide/svelte/icons/list-music';
	import Search from '@lucide/svelte/icons/search';
	import User from '@lucide/svelte/icons/user';
	import Users from '@lucide/svelte/icons/users';

	let { code, active }: { code: string; active: string | null } = $props();

	const tabs = [
		{ id: 'now', label: 'Now', icon: Disc3 },
		{ id: 'queue', label: 'Queue', icon: ListMusic },
		{ id: 'search', label: 'Search', icon: Search },
		{ id: 'mine', label: 'Mine', icon: User },
		{ id: 'room', label: 'Room', icon: Users }
	];
</script>

<nav class="tabbar" aria-label="Room">
	{#each tabs as tab (tab.id)}
		{@const on = tab.id === active}
		<a class="tab" class:on href="/r/{code}/{tab.id}" aria-current={on ? 'page' : undefined}>
			<tab.icon size={24} strokeWidth={on ? 2.25 : 1.75} />
			<span>{tab.label}</span>
		</a>
	{/each}
</nav>

<style>
	.tabbar {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 10;
		display: flex;
		height: calc(var(--tabbar-h) + var(--safe-bottom));
		padding-bottom: var(--safe-bottom);
		background: color-mix(in srgb, var(--chrome) 94%, transparent);
		backdrop-filter: blur(16px);
		-webkit-backdrop-filter: blur(16px);
		border-top: 1px solid var(--line);
	}
	.tab {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 4px;
		min-width: 44px;
		color: var(--icon-2);
		font-size: 11px;
		font-weight: 500;
		letter-spacing: 0.01em;
		transition: color 120ms;
	}
	.tab.on {
		color: var(--text);
	}
	.tab:active :global(svg) {
		transform: scale(0.92);
	}
	.tab :global(svg) {
		transition: transform 120ms var(--ease-out);
	}
</style>
