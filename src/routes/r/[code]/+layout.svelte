<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { fly } from 'svelte/transition';
	import { page } from '$app/state';
	import TabBar from '../../../lib/ui/TabBar.svelte';
	import Toast from '../../../lib/ui/Toast.svelte';
	import { MOVE_MS, motion } from '../../../lib/ui/motion';
	import { createRoomStore, provideRoom } from '../../../lib/client/room.svelte';

	let { data, children } = $props();

	// The guard redirects across rooms with a full load, so the code is fixed for this layout's life.
	const room = provideRoom(createRoomStore(untrack(() => data.code)));
	onMount(() => room.connect());

	// Removed by the host, or the room was ended: nothing here is theirs to use any more.
	$effect(() => {
		const v = room.view;
		if (!v) return;
		// The host is the one who ends a room, so they need no notice.
		if (v.status === 'ended') room.depart(v.me.isHost ? '/' : '/?gone=1');
		else if (!v.members.some((m) => m.id === v.me.id)) room.depart(`/join/${v.code}`);
	});

	const section = $derived(page.url.pathname.split('/')[3] ?? null);
	// Artist and album pages are reached from Search.
	const active = $derived(section === 'artist' || section === 'album' ? 'search' : section);
</script>

{#if room.reconnecting}
	<div class="reconnecting" role="status" transition:fly={{ y: -24, duration: motion(MOVE_MS) }}>
		<span class="dot" aria-hidden="true"></span>Reconnecting…
	</div>
{/if}

<!-- In standalone mode the page runs under the phone's status bar; this keeps scrolled content from showing through it. -->
<div class="statusbar" aria-hidden="true"></div>

<main>
	{@render children()}
</main>

<Toast />
<TabBar code={data.code} {active} />

<style>
	.statusbar {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		z-index: 9;
		height: var(--safe-top);
		background: var(--bg);
	}
	main {
		min-height: 100dvh;
		padding-top: var(--safe-top);
		padding-bottom: calc(var(--tabbar-h) + var(--safe-bottom) + 24px);
	}
	.reconnecting {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		z-index: 20;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		height: calc(26px + var(--safe-top));
		padding-top: var(--safe-top);
		background: color-mix(in srgb, var(--elevated) 94%, transparent);
		backdrop-filter: blur(12px);
		-webkit-backdrop-filter: blur(12px);
		color: var(--text-2);
		font-size: 12px;
		font-weight: 500;
	}
	.dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--text-2);
		animation: blink 1.2s ease-in-out infinite;
	}
	@keyframes blink {
		50% {
			opacity: 0.25;
		}
	}
</style>
