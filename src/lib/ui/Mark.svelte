<script lang="ts">
	/** Qify's mark (the app icon without its tile), drawn in the accent color. */
	let { size = 40 }: { size?: number } = $props();
</script>

<svg class="mark" width={size} height={size} viewBox="66 66 380 380" aria-hidden="true">
	<circle cx="229" cy="256" r="130" fill="none" stroke="currentColor" stroke-width="52" />
	<circle cx="229" cy="256" r="34" fill="currentColor" />
	<path d="M229 386 H413" stroke="currentColor" stroke-width="52" stroke-linecap="round" />
</svg>

<style>
	.mark {
		flex: none;
		color: var(--accent);
	}
</style>
