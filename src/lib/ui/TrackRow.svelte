<script lang="ts">
	import type { Snippet } from 'svelte';
	import Art from './Art.svelte';

	let {
		art,
		title,
		subtitle,
		meta,
		right,
		trailing,
		leading
	}: {
		art: string | null;
		title: string;
		subtitle: string;
		/** Replaces the plain subtitle line with richer content (avatar, likes). */
		meta?: Snippet;
		right?: Snippet;
		trailing?: Snippet;
		leading?: Snippet;
	} = $props();
</script>

<div class={['row', { 'has-leading': !!leading, 'has-trailing': !!trailing }]}>
	{@render leading?.()}
	<Art src={art} size={44} />
	<div class="text">
		<div class="title">{title}</div>
		{#if meta}
			<div class="sub meta">{@render meta()}</div>
		{:else}
			<div class="sub">{subtitle}</div>
		{/if}
	</div>
	{#if right}<div class="right">{@render right()}</div>{/if}
	{@render trailing?.()}
</div>

<style>
	.row {
		position: relative;
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 64px;
		padding: 0 16px;
	}
	.row.has-leading {
		padding-left: 4px;
	}
	.row.has-trailing {
		padding-right: 4px;
	}
	.text {
		flex: 1;
		min-width: 0;
	}
	.title,
	.sub {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.title {
		font-size: 15px;
		line-height: 20px;
	}
	.sub {
		margin-top: 2px;
		color: var(--text-2);
		font-size: 13px;
		line-height: 18px;
	}
	.sub.meta {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.right {
		flex: none;
		text-align: right;
		color: var(--text-2);
		font-size: 13px;
		line-height: 18px;
		font-variant-numeric: tabular-nums;
	}
</style>
