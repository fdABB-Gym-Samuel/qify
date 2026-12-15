<script lang="ts">
	import type { Component, Snippet } from 'svelte';

	let {
		icon: Icon,
		title,
		children
	}: { icon: Component<{ size?: number; strokeWidth?: number }>; title: string; children?: Snippet } =
		$props();
</script>

<div class="empty">
	<div class="badge"><Icon size={28} strokeWidth={1.75} /></div>
	<p class="title">{title}</p>
	{#if children}<div class="action">{@render children()}</div>{/if}
</div>

<style>
	.empty {
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		padding: 40px 24px;
	}
	.badge {
		width: 64px;
		height: 64px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--surface);
		color: var(--text-2);
	}
	.title {
		margin-top: 16px;
		font-size: 17px;
		font-weight: 700;
	}
	.action {
		margin-top: 20px;
	}
</style>
