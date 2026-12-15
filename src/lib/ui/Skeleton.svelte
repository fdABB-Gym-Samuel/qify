<script lang="ts">
	let {
		width = '100%',
		height = '14px',
		radius = '4px',
		class: className = ''
	}: { width?: string; height?: string; radius?: string; class?: string } = $props();
</script>

<span
	class={['skeleton', className]}
	style:width
	style:height
	style:border-radius={radius}
	aria-hidden="true"
></span>

<style>
	.skeleton {
		display: block;
		flex: none;
		background: linear-gradient(90deg, var(--skeleton) 0%, var(--skeleton-hi) 40%, var(--skeleton) 80%) 0 0 / 300% 100%;
		animation: shimmer 1.4s linear infinite;
	}
	@keyframes shimmer {
		from {
			background-position: 100% 0;
		}
		to {
			background-position: -50% 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.skeleton {
			animation: none;
		}
	}
</style>
