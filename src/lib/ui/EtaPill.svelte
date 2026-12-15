<script lang="ts">
	import Clock from '@lucide/svelte/icons/clock';
	import { formatEta } from '../client/format';

	/** When the viewer's next song plays (`me.nextEtaMs`); null until the room has loaded. */
	let { ms }: { ms: number | null } = $props();

	const eta = $derived(ms === null ? null : formatEta(ms));
</script>

{#if eta === null}
	<span class="pill loading" aria-hidden="true"></span>
{:else}
	<span class="pill">
		<Clock size={15} strokeWidth={2} />
		<span class="num">{eta === 'next' ? "You're up next" : `You're up in ${eta}`}</span>
	</span>
{/if}

<style>
	.pill {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 30px;
		padding: 0 12px;
		border-radius: 15px;
		background: var(--accent-tint);
		color: var(--accent-tint-text);
		font-size: 13px;
		font-weight: 500;
		white-space: nowrap;
	}
	.loading {
		width: 148px;
		opacity: 0.5;
	}
</style>
