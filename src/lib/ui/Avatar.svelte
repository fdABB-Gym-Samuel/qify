<script lang="ts">
	/** A member's initial on a color picked from their id, so a person keeps one color everywhere. */
	let { id, name, size = 18 }: { id: string; name: string; size?: number } = $props();

	const COLORS = ['#7fb8f0', '#f7a0b4', '#f5d36a', '#c9a3f5', '#6fdcb0', '#f5a66b', '#9fd3e8', '#e3b5f0'];

	function colorFor(key: string): string {
		let h = 0;
		for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
		return COLORS[Math.abs(h) % COLORS.length];
	}

	const initial = $derived((name.trim()[0] ?? '?').toUpperCase());
</script>

<span
	class="avatar"
	style:width="{size}px"
	style:height="{size}px"
	style:font-size="{Math.max(11, Math.round(size * 0.58))}px"
	style:background={colorFor(id)}
	aria-hidden="true">{initial}</span
>

<style>
	.avatar {
		display: inline-flex;
		flex: none;
		align-items: center;
		justify-content: center;
		border-radius: 50%;
		color: #0d0d0d;
		font-weight: 700;
		line-height: 1;
	}
</style>
