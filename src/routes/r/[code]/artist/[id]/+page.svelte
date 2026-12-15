<script lang="ts">
	import CloudOff from '@lucide/svelte/icons/cloud-off';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import { invalidate } from '$app/navigation';
	import Art from '../../../../../lib/ui/Art.svelte';
	import BackButton from '../../../../../lib/ui/BackButton.svelte';
	import EmptyState from '../../../../../lib/ui/EmptyState.svelte';
	import EtaPill from '../../../../../lib/ui/EtaPill.svelte';
	import Skeleton from '../../../../../lib/ui/Skeleton.svelte';
	import { useRoom } from '../../../../../lib/client/room.svelte';

	let { data } = $props();
	const room = useRoom();

	/** The year an album came out, from its "2016 · Frank Ocean" subtitle. */
	const yearOf = (subtitle: string) => subtitle.match(/^\d{4}/)?.[0] ?? subtitle;

	/** For the tab title, once loaded. */
	let name = $state<string | null>(null);
	$effect(() => {
		const p = data.artist;
		name = null;
		Promise.resolve(p).then(
			(a) => {
				if (data.artist === p) name = a.name;
			},
			() => {}
		);
	});

	let heroLoaded = $state(false);
	$effect.pre(() => {
		void data.id;
		heroLoaded = false;
	});
</script>

<svelte:head><title>{name ? `${name} · Qify` : 'Artist · Qify'}</title></svelte:head>

<div class="top">
	<BackButton fallback="/r/{room.code}/search" />
	<EtaPill ms={room.view?.me.nextEtaMs ?? null} />
</div>

{#await data.artist}
	<div aria-busy="true" aria-label="Loading">
		<div class="hero"><div class="hero-name"><Skeleton width="62%" height="40px" radius="6px" /></div></div>
		<div class="actions"><Skeleton width="160px" height="44px" radius="22px" /></div>
		<div class="lbl"><Skeleton width="72px" height="16px" /></div>
		<div class="albums">
			{#each { length: 3 } as _, i (i)}
				<div class="alb">
					<Skeleton width="140px" height="140px" radius="6px" />
					<div class="sk-lines"><Skeleton width="80%" height="13px" /><Skeleton width="34%" height="12px" /></div>
				</div>
			{/each}
		</div>
	</div>
{:then artist}
	<div class="hero">
		{#if artist.artUrl}
			<img
				class="hero-img"
				class:loaded={heroLoaded}
				src={artist.artUrl}
				alt=""
				onload={() => (heroLoaded = true)}
			/>
		{/if}
		<h1 class="hero-name">{artist.name}</h1>
	</div>

	<div class="actions">
		<a class="open" href="https://open.spotify.com/artist/{data.id}" target="_blank" rel="noopener noreferrer">
			Open in Spotify<ExternalLink size={16} strokeWidth={2} />
		</a>
	</div>

	{#if artist.albums.length > 0}
		<h2 class="lbl">Albums</h2>
		<ul class="albums">
			{#each artist.albums as a (a.id)}
				<li>
					<a class="alb" href="/r/{room.code}/album/{a.id}">
						<Art src={a.artUrl} size={140} radius={6} />
						<div class="alb-name">{a.name}</div>
						<div class="alb-year num">{yearOf(a.subtitle)}</div>
					</a>
				</li>
			{/each}
		</ul>
	{/if}
{:catch}
	<div class="hero"></div>
	<EmptyState icon={CloudOff} title="Couldn’t load this artist">
		<button class="btn btn-secondary" onclick={() => invalidate('catalog:artist')}>Try again</button>
	</EmptyState>
{/await}

<style>
	/* Back and the ETA pill float over the hero. */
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

	.hero {
		position: relative;
		isolation: isolate;
		overflow: hidden;
		display: flex;
		flex-direction: column;
		justify-content: flex-end;
		height: min(76vw, 340px);
		padding: 0 16px 16px;
		background: linear-gradient(180deg, var(--hero-hi) 0%, var(--hero-lo) 60%, var(--bg) 100%);
	}
	/* The art, faded into the page at the bottom and darkened at the top for the controls. */
	.hero::after {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		background:
			linear-gradient(180deg, var(--shade) 0%, transparent 28%),
			linear-gradient(180deg, transparent 45%, color-mix(in srgb, var(--bg) 70%, transparent) 75%, var(--bg) 100%);
	}
	.hero-img {
		position: absolute;
		inset: 0;
		z-index: -2;
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: center 25%;
		opacity: 0;
		transition: opacity 260ms ease-out;
	}
	.hero-img.loaded {
		opacity: 1;
	}
	.hero-name {
		font-size: clamp(34px, 11vw, 48px);
		font-weight: 800;
		line-height: 1.02;
		letter-spacing: -0.02em;
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
		text-shadow: 0 2px 16px var(--shade);
	}

	.actions {
		display: flex;
		padding: 4px 16px 0;
	}
	.open {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		min-height: 44px;
		padding: 0 16px;
		border-radius: 22px;
		box-shadow: inset 0 0 0 1px var(--hairline);
		font-size: 14px;
		font-weight: 600;
	}
	.open:active {
		background: var(--press);
	}

	.lbl {
		padding: 22px 16px 10px;
		font-size: 17px;
		font-weight: 700;
	}
	.albums {
		display: flex;
		gap: 12px;
		margin: 0;
		padding: 0 16px 4px;
		list-style: none;
		overflow-x: auto;
		scroll-snap-type: x mandatory;
		scroll-padding: 0 16px;
		scrollbar-width: none;
	}
	.albums::-webkit-scrollbar {
		display: none;
	}
	.albums li {
		scroll-snap-align: start;
	}
	.alb {
		display: block;
		width: 140px;
		flex: none;
		transition: transform 120ms var(--ease-out);
	}
	a.alb:active {
		transform: scale(0.97);
	}
	.alb-name {
		margin-top: 8px;
		font-size: 13px;
		line-height: 18px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.alb-year {
		margin-top: 2px;
		color: var(--text-2);
		font-size: 12px;
		line-height: 16px;
	}
	.sk-lines {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin-top: 10px;
	}
</style>
