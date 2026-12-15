<script lang="ts">
	import QRCode from 'qrcode';

	/** A QR code for `value`, drawn as an SVG at `size` px. Dark modules on white, for scanners. */
	let { value, size = 176, label }: { value: string; size?: number; label: string } = $props();

	let svg = $state<string | null>(null);

	$effect(() => {
		let live = true;
		QRCode.toString(value, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' })
			.then((s) => {
				if (live) svg = s;
			})
			.catch(() => {
				if (live) svg = null;
			});
		return () => {
			live = false;
		};
	});
</script>

<div class="qr" style:width="{size}px" style:height="{size}px" role="img" aria-label={label}>
	{#if svg}
		<!-- Generated here by `qrcode`: only paths, no markup from `value`. -->
		{@html svg}
	{/if}
</div>

<style>
	.qr {
		box-sizing: content-box;
		flex: none;
		padding: 12px;
		border-radius: 12px;
		background: var(--qr-bg);
	}
	.qr :global(svg) {
		display: block;
		width: 100%;
		height: 100%;
	}
</style>
