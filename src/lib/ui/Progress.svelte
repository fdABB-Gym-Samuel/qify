<script lang="ts">
	let { value, height = 3 }: { value: number; height?: number } = $props();
	const v = $derived(Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0)));
</script>

<div class="track" style:height="{height}px" aria-hidden="true">
	<div class="fill" style:transform="scaleX({v})"></div>
</div>

<style>
	.track {
		width: 100%;
		border-radius: 999px;
		background: var(--track);
		overflow: hidden;
	}
	.fill {
		height: 100%;
		background: var(--text);
		border-radius: inherit;
		transform-origin: left center;
	}
</style>
