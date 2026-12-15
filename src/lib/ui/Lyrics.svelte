<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Maximize2 from '@lucide/svelte/icons/maximize-2';
	import { fly } from 'svelte/transition';
	import { pushState } from '$app/navigation';
	import { page } from '$app/state';
	import { getLyrics } from '../client/lyrics';
	import { formatDuration } from '../client/format';
	import type { Lyrics } from '../types';
	import LyricLines from './LyricLines.svelte';
	import Progress from './Progress.svelte';
	import { LEAVE_MS, MOVE_MS, motion } from './motion';

	/**
	 * The playing song's lyrics: a card under the player that opens full screen. Shows nothing
	 * if the song has none. Full screen is a history entry, so Back (or the phone's back
	 * gesture) closes it.
	 */
	let {
		song,
		progressMs
	}: {
		song: { id: string; title: string; artists: string; artUrl: string | null; durationMs: number };
		progressMs: number;
	} = $props();

	let lyrics = $state<{ id: string; data: Lyrics | null } | null>(null);
	let opener = $state<HTMLElement>();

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
	const has = $derived(!!synced || !!plain);
	const full = $derived(has && !!page.state.lyrics);

	const open = () => pushState('', { lyrics: true });
	const close = () => history.back();

	// The page behind stays put while full screen is up.
	$effect(() => {
		if (!full) return;
		const prev = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		return () => {
			document.body.style.overflow = prev;
			if (opener?.isConnected) opener.focus({ preventScroll: true });
		};
	});

	/** Over everything, tab bar included: out from under the Now page's stacking. */
	function toBody(node: HTMLElement) {
		document.body.append(node);
		node.focus();
		return () => node.remove();
	}

	function onkeydown(e: KeyboardEvent) {
		if (full && e.key === 'Escape') {
			e.preventDefault();
			close();
		}
	}
</script>

<svelte:window {onkeydown} />

{#if has}
	<section class="card" aria-labelledby="lyrics-hd">
		<div class="card-hd">
			<h2 id="lyrics-hd">Lyrics</h2>
			<button class="icon" bind:this={opener} aria-label="Full screen lyrics" onclick={open}>
				<Maximize2 size={18} strokeWidth={2} />
			</button>
		</div>
		<div class="card-lines">
			<LyricLines {synced} {plain} {progressMs} labelledby="lyrics-hd" />
		</div>
	</section>
{/if}

{#if full}
	<div
		class="full"
		role="dialog"
		aria-modal="true"
		aria-labelledby="lyrics-full-hd"
		tabindex="-1"
		{@attach toBody}
		in:fly={{ y: 48, duration: motion(MOVE_MS) }}
		out:fly={{ y: 48, duration: motion(LEAVE_MS) }}
	>
		{#if song.artUrl}
			<img class="backdrop" src={song.artUrl} alt="" aria-hidden="true" />
		{/if}
		<header>
			<button class="icon" aria-label="Close lyrics" onclick={close}>
				<ChevronDown size={26} strokeWidth={2} />
			</button>
			<div class="titles">
				<h2 id="lyrics-full-hd">{song.title}</h2>
				<p>{song.artists}</p>
			</div>
			<span class="icon" aria-hidden="true"></span>
		</header>
		<div class="full-lines">
			<LyricLines {synced} {plain} {progressMs} labelledby="lyrics-full-hd" big />
		</div>
		<footer>
			<Progress value={progressMs / song.durationMs} height={4} />
			<div class="times num">
				<span>{formatDuration(progressMs)}</span>
				<span>-{formatDuration(song.durationMs - progressMs)}</span>
			</div>
		</footer>
	</div>
{/if}

<style>
	.card {
		margin-top: 28px;
		padding-top: 10px;
		border-radius: 12px;
		background: var(--surface);
		overflow: hidden;
	}
	.card-hd {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0 6px 0 20px;
	}
	h2 {
		font-size: 16px;
		font-weight: 700;
	}
	.card-lines {
		height: 360px;
	}
	.icon {
		flex: none;
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
		border-radius: 50%;
		color: var(--text);
	}
	button.icon:active {
		background: var(--press-strong);
	}
	@media (hover: hover) {
		button.icon:hover {
			background: var(--press);
		}
	}

	.full {
		position: fixed;
		inset: 0;
		z-index: 40;
		isolation: isolate;
		display: flex;
		flex-direction: column;
		padding: var(--safe-top) 0 var(--safe-bottom);
		background: var(--bg);
		overflow: hidden;
		outline: none;
	}
	/* The art, blurred, as on the Now tab. */
	.backdrop {
		position: absolute;
		inset: -20%;
		z-index: -1;
		width: 140%;
		height: 140%;
		object-fit: cover;
		filter: blur(80px) saturate(1.4);
		opacity: 0.35;
		pointer-events: none;
	}
	header,
	.full-lines,
	footer {
		width: 100%;
		max-width: 760px;
		align-self: center;
	}
	header {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 8px 0;
	}
	.titles {
		flex: 1;
		min-width: 0;
		text-align: center;
	}
	.titles h2,
	.titles p {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.titles h2 {
		font-size: 15px;
		line-height: 20px;
	}
	.titles p {
		color: var(--text-2);
		font-size: 13px;
		line-height: 18px;
	}
	.full-lines {
		flex: 1;
		min-height: 0;
		padding: 0 4px;
	}
	footer {
		padding: 8px 24px 20px;
	}
	.times {
		display: flex;
		justify-content: space-between;
		margin-top: 8px;
		color: var(--text-2);
		font-size: 12px;
	}
</style>
