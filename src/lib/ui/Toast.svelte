<script lang="ts">
	import { fly } from 'svelte/transition';
	import Art from './Art.svelte';
	import { LEAVE_MS, MOVE_MS, motion } from './motion';
	import { ApiError, post } from '../client/api';
	import { formatEta } from '../client/format';
	import { useRoom } from '../client/room.svelte';
	import { toast } from '../client/toast.svelte';

	const room = useRoom();
	const t = $derived(toast.current);

	/** When the added song plays, from the live queue; until it arrives, the room's next ETA. */
	function whenFor(songId: string): string {
		const v = room.view;
		if (v?.now?.id === songId) return 'playing now';
		const song = [v?.upNext, ...(v?.later ?? [])].find((s) => s?.id === songId);
		const eta = formatEta(song?.etaMs ?? v?.me.nextEtaMs ?? 0);
		return eta === 'next' ? 'plays next' : `plays in ${eta}`;
	}

	let undoing = $state(false);

	async function undo(songId: string, id: number) {
		if (undoing) return;
		undoing = true;
		try {
			await post(room.code, 'remove', { songId });
			toast.dismiss(id);
		} catch (e) {
			if (e instanceof ApiError && e.error === 'unauthorized') return;
			const late = e instanceof ApiError && (e.error === 'locked' || e.error === 'not_found');
			toast.show({ kind: 'note', text: late ? 'Too late to undo' : "Couldn’t undo. Try again." });
		} finally {
			undoing = false;
		}
	}
</script>

<div class="region" role="status" aria-live="polite">
	{#each t ? [t] : [] as item (item.id)}
		<div
			class={['toast', item.kind]}
			in:fly={{ y: 24, duration: motion(MOVE_MS), easing: (x) => 1 - (1 - x) ** 3 }}
			out:fly={{ y: 24, duration: motion(LEAVE_MS) }}
		>
			{#if item.kind === 'added'}
				<Art src={item.artUrl} size={32} />
				<p class="msg"><b>Added</b> · <span class="num">{whenFor(item.songId)}</span></p>
				<button class="undo" disabled={undoing} onclick={() => undo(item.songId, item.id)}>Undo</button>
			{:else}
				<p class="msg">{item.text}</p>
			{/if}
		</div>
	{/each}
</div>

<style>
	.region {
		position: fixed;
		left: 10px;
		right: 10px;
		bottom: calc(var(--tabbar-h) + var(--safe-bottom) + 10px);
		z-index: 15;
		display: grid;
		pointer-events: none;
	}
	.toast {
		/* Replacing a toast overlaps the old one on its way out instead of stacking. */
		grid-area: 1 / 1;
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 52px;
		padding: 0 4px 0 10px;
		border-radius: 10px;
		box-shadow: 0 8px 24px var(--shadow);
		pointer-events: auto;
	}
	.toast.added {
		background: var(--accent);
		color: var(--on-accent);
	}
	.toast.note {
		padding: 0 16px;
		background: var(--elevated);
		color: var(--text);
	}
	.msg {
		flex: 1;
		min-width: 0;
		font-size: 14px;
		line-height: 18px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	b {
		font-weight: 700;
	}
	.undo {
		flex: none;
		min-width: 44px;
		height: 44px;
		padding: 0 12px;
		border-radius: 8px;
		font-size: 14px;
		font-weight: 700;
		color: var(--on-accent);
	}
	.undo:active {
		background: color-mix(in srgb, var(--on-accent) 10%, transparent);
	}
	.undo:disabled {
		opacity: 0.55;
		cursor: default;
	}
	.undo:focus-visible {
		outline-color: var(--on-accent);
	}
</style>
