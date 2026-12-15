<script lang="ts">
	import { prefersReducedMotion } from 'svelte/motion';
	import { lineAt } from '../client/lyrics';
	import type { LyricLine } from '../types';

	/**
	 * Scrolling lyric lines. Timed ones follow the song and light up the line being sung; plain
	 * ones just show. Fills its parent's height.
	 */
	let {
		synced,
		plain,
		progressMs,
		labelledby,
		big = false
	}: {
		synced: LyricLine[] | null;
		plain: string[] | null;
		progressMs: number;
		labelledby: string;
		big?: boolean;
	} = $props();

	/** Light a line up a moment early: the progress we know is a little behind the speaker. */
	const LEAD_MS = 300;
	/** After you scroll the lyrics yourself, they stay put this long. */
	const HOLD_MS = 4000;

	let box = $state<HTMLElement>();
	let heldUntil = 0;

	const cur = $derived(synced ? lineAt(synced, progressMs + LEAD_MS) : -1);

	// Keep the line being sung about a third of the way down.
	$effect(() => {
		const i = cur;
		if (!box || !synced || Date.now() < heldUntil) return;
		const el = box.children[Math.max(0, i)] as HTMLElement | undefined;
		if (!el) return;
		const top = i < 0 ? 0 : el.offsetTop - box.clientHeight / 3;
		box.scrollTo({ top, behavior: prefersReducedMotion.current ? 'instant' : 'smooth' });
	});

	const hold = () => (heldUntil = Date.now() + HOLD_MS);
</script>

<!-- A scrolling region must take focus so the keyboard can scroll it; scrolling it yourself pauses the follow. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
	class="lines"
	class:synced={!!synced}
	class:big
	bind:this={box}
	onwheel={hold}
	ontouchmove={hold}
	onkeydown={hold}
	tabindex="0"
	role="region"
	aria-labelledby={labelledby}
>
	{#if synced}
		{#each synced as l, i (i)}
			<p class:past={i < cur} class:cur={i === cur} aria-current={i === cur ? 'true' : undefined}>
				{l.text || '♪'}
			</p>
		{/each}
	{:else if plain}
		{#each plain as l, i (i)}
			<p class:gap={!l.trim()}>{l}</p>
		{/each}
	{/if}
</div>

<style>
	.lines {
		position: relative;
		height: 100%;
		padding: 8px 20px 40%;
		overflow-y: auto;
		overscroll-behavior: contain;
		scrollbar-width: none;
		mask-image: linear-gradient(transparent, #000 24px, #000 calc(100% - 48px), transparent);
		-webkit-mask-image: linear-gradient(transparent, #000 24px, #000 calc(100% - 48px), transparent);
	}
	.lines::-webkit-scrollbar {
		display: none;
	}
	.lines:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: -2px;
	}
	p {
		margin: 0;
		padding: 5px 0;
		font-size: 20px;
		font-weight: 700;
		line-height: 28px;
		letter-spacing: -0.01em;
		overflow-wrap: anywhere;
	}
	.big {
		padding-top: 24px;
	}
	.big p {
		padding: 8px 0;
		font-size: 26px;
		line-height: 34px;
	}
	@media (min-width: 720px) {
		.big p {
			font-size: 32px;
			line-height: 42px;
		}
	}
	.synced p {
		color: var(--text-3);
		transition: color 250ms;
	}
	.synced p.past {
		color: var(--text-2);
	}
	.synced p.cur {
		color: var(--text);
	}
	p.gap {
		height: 16px;
		padding: 0;
	}
</style>
