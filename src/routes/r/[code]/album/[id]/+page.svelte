<script lang="ts">
	import CloudOff from '@lucide/svelte/icons/cloud-off';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import { invalidate } from '$app/navigation';
	import AddButton from '../../../../../lib/ui/AddButton.svelte';
	import Art from '../../../../../lib/ui/Art.svelte';
	import BackButton from '../../../../../lib/ui/BackButton.svelte';
	import EmptyState from '../../../../../lib/ui/EmptyState.svelte';
	import EtaPill from '../../../../../lib/ui/EtaPill.svelte';
	import Skeleton from '../../../../../lib/ui/Skeleton.svelte';
	import { addTrack } from '../../../../../lib/client/add';
	import { formatDuration } from '../../../../../lib/client/format';
	import { useRoom } from '../../../../../lib/client/room.svelte';

	let { data } = $props();
	const room = useRoom();

	/** For the tab title, once loaded. */
	let name = $state<string | null>(null);
	$effect(() => {
		const p = data.album;
		name = null;
		Promise.resolve(p).then(
			(a) => {
				if (data.album === p) name = a.name;
			},
			() => {}
		);
	});
</script>

<svelte:head><title>{name ? `${name} · Qify` : 'Album · Qify'}</title></svelte:head>

<div class="top">
	<BackButton fallback="/r/{room.code}/search" />
	<EtaPill ms={room.view?.me.nextEtaMs ?? null} />
</div>

{#await data.album}
	<div aria-busy="true" aria-label="Loading">
		<div class="head">
			<div class="cover"><Skeleton width="100%" height="100%" radius="6px" /></div>
			<div class="titles sk-lines">
				<Skeleton width="58%" height="24px" />
				<Skeleton width="44%" height="13px" />
			</div>
		</div>
		{#each { length: 8 } as _, i (i)}
			<div class="row">
				<span class="n"></span>
				<div class="t"><Skeleton width="{64 - ((i * 9) % 30)}%" height="14px" /></div>
				<Skeleton width="30px" height="12px" />
				<span class="btn-space"></span>
			</div>
		{/each}
	</div>
{:then album}
	<div class="head">
		{#if album.artUrl}
			<img class="backdrop" src={album.artUrl} alt="" aria-hidden="true" />
		{/if}
		<div class="cover"><Art src={album.artUrl} size="100%" radius={6} /></div>
		<div class="titles">
			<h1>{album.name}</h1>
			<p class="sub">{album.subtitle}</p>
		</div>
		<a class="open" href="https://open.spotify.com/album/{data.id}" target="_blank" rel="noopener noreferrer">
			Open in Spotify<ExternalLink size={16} strokeWidth={2} />
		</a>
	</div>

	<ol>
		{#each album.tracks as t, i (t.id)}
			<li class="row">
				<span class="n num">{i + 1}</span>
				<div class="t">
					<div class="title">{t.title}</div>
				</div>
				<span class="dur num">{formatDuration(t.durationMs)}</span>
				<AddButton row onadd={() => addTrack(room.code, t)} />
			</li>
		{/each}
	</ol>
{:catch}
	<div class="head"></div>
	<EmptyState icon={CloudOff} title="Couldn’t load this album">
		<button class="btn btn-secondary" onclick={() => invalidate('catalog:album')}>Try again</button>
	</EmptyState>
{/await}

<style>
	/* Back and the ETA pill float over the header. */
	.top {
		position: absolute;
		top: calc(var(--safe-top) + 10px);
		left: 4px;
		right: 16px;
		z-index: 2;
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.head {
		position: relative;
		isolation: isolate;
		overflow: hidden;
		min-height: 72px;
		padding: 64px 16px 8px;
		background: linear-gradient(180deg, var(--hero-lo) 0%, var(--bg) 100%);
	}
	/* The cover, blurred, tints the header and fades into the page. */
	.backdrop {
		position: absolute;
		inset: -40px -20%;
		z-index: -1;
		width: 140%;
		height: calc(100% + 40px);
		object-fit: cover;
		filter: blur(50px) saturate(1.3);
		opacity: 0.5;
		mask-image: linear-gradient(#000 40%, transparent 100%);
		-webkit-mask-image: linear-gradient(#000 40%, transparent 100%);
		pointer-events: none;
	}
	.cover {
		width: min(56vw, 240px);
		aspect-ratio: 1;
		margin: 0 auto;
		border-radius: 6px;
		box-shadow: 0 14px 36px var(--shadow);
	}
	.titles {
		margin-top: 20px;
	}
	.sk-lines {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	h1 {
		font-size: 22px;
		font-weight: 700;
		line-height: 28px;
		letter-spacing: -0.01em;
		overflow-wrap: anywhere;
	}
	.sub {
		margin-top: 4px;
		color: var(--text-on-art);
		font-size: 13px;
		line-height: 18px;
	}
	.open {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		min-height: 44px;
		margin-top: 14px;
		padding: 0 16px;
		border-radius: 22px;
		box-shadow: inset 0 0 0 1px var(--hairline);
		font-size: 14px;
		font-weight: 600;
	}
	.open:active {
		background: var(--press);
	}

	ol {
		margin: 8px 0 0;
		padding: 0;
		list-style: none;
	}
	.row {
		position: relative;
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 56px;
		padding: 0 4px 0 16px;
	}
	.n {
		flex: none;
		width: 20px;
		color: var(--text-2);
		font-size: 14px;
		text-align: right;
	}
	.t {
		flex: 1;
		min-width: 0;
	}
	.title {
		font-size: 15px;
		line-height: 20px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.dur {
		flex: none;
		color: var(--text-2);
		font-size: 13px;
	}
	.btn-space {
		flex: none;
		width: 44px;
	}
</style>
