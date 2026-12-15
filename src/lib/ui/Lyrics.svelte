<script lang="ts">
	import { lineAt, getLyrics } from '../client/lyrics';
	import type { Lyrics } from '../types';
	import { prefersReducedMotion } from 'svelte/motion';

	/**
	 * The playing song's lyrics, in a card under the player. Synced lyrics follow the song and
	 * light up the line being sung; plain ones just scroll. Shows nothing if there are none.
	 */
	let {
		song,
		progressMs
	}: { song: { id: string; title: string; artists: string; durationMs: number }; progressMs: number } =
		$props();

	/** Light a line up a moment early: the progress we know is a little behind the speaker. */
	const LEAD_MS = 300;
	/** After you scroll the lyrics yourself, they stay put this long. */
	const HOLD_MS = 4000;

	let lyrics = $state<{ id: string; data: Lyrics | null } | null>(null);
	let box = $state<HTMLElement>();
	let heldUntil = 0;

	$effect(() => {
		const { id, title, artists, durationMs } = song;
		const ctl = new AbortController();
		getLyrics({ title, artists, durationMs }, ctl.signal).then(
			(data) => (lyrics = { id, data }),
			() => {
				if (!ctl.signal.aborted) lyrics = { id, data: null };
			}
		);
		return () => ctl.abort();
	});

	const data = $derived(lyrics?.id === song.id ? lyrics.data : null);
	const synced = $derived(data?.synced ?? null);
	const plain = $derived(synced ? null : (data?.plain?.split(/\r?\n/) ?? null));
	const cur = $derived(synced ? lineAt(synced, progressMs + LEAD_MS) : -1);

	// Keep the line being sung about a third of the way down the card.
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

{#if synced || plain}
	<section class="lyrics" aria-labelledby="lyrics-hd">
		<h2 id="lyrics-hd">Lyrics</h2>
		<!-- A scrolling region must take focus so the keyboard can scroll it; scrolling it yourself pauses the follow. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
		<div
			class="lines"
			class:synced={!!synced}
			bind:this={box}
			onwheel={hold}
			ontouchmove={hold}
			onkeydown={hold}
			tabindex="0"
			role="region"
			aria-labelledby="lyrics-hd"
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
	</section>
{/if}

<style>
	.lyrics {
		margin-top: 28px;
		padding: 18px 0 0;
		border-radius: 12px;
		background: var(--surface);
		overflow: hidden;
	}
	h2 {
		padding: 0 20px 6px;
		font-size: 16px;
		font-weight: 700;
	}
	.lines {
		position: relative;
		height: 360px;
		padding: 8px 20px 140px;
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
