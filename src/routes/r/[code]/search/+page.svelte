<script module lang="ts">
	type Kind = 'all' | 'track' | 'artist' | 'album';
	/** The last search, so coming back to the Search tab picks up where you left off. */
	const last: { q: string; kind: Kind } = { q: '', kind: 'all' };
</script>

<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import CloudOff from '@lucide/svelte/icons/cloud-off';
	import SearchIcon from '@lucide/svelte/icons/search';
	import SearchX from '@lucide/svelte/icons/search-x';
	import X from '@lucide/svelte/icons/x';
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import AddButton from '../../../../lib/ui/AddButton.svelte';
	import Art from '../../../../lib/ui/Art.svelte';
	import EmptyState from '../../../../lib/ui/EmptyState.svelte';
	import EtaPill from '../../../../lib/ui/EtaPill.svelte';
	import Skeleton from '../../../../lib/ui/Skeleton.svelte';
	import TrackRow from '../../../../lib/ui/TrackRow.svelte';
	import { addTrack } from '../../../../lib/client/add';
	import { getCatalog, peekCatalog } from '../../../../lib/client/catalog';
	import { formatDuration } from '../../../../lib/client/format';
	import { useRoom } from '../../../../lib/client/room.svelte';
	import type { CatalogItem, SearchResult } from '../../../../lib/types';

	const DEBOUNCE_MS = 250;
	/** Under All: a few songs, then artists and albums, like Spotify. A chip shows the rest. */
	const ALL_LIMITS = { track: 5, artist: 3, album: 6 };
	const CHIPS: { id: Kind; label: string }[] = [
		{ id: 'all', label: 'All' },
		{ id: 'track', label: 'Songs' },
		{ id: 'artist', label: 'Artists' },
		{ id: 'album', label: 'Albums' }
	];
	const isKind = (k: string | null): k is Kind => CHIPS.some((c) => c.id === k);

	const room = useRoom();

	// The URL holds the search (so Back from an artist or album restores it); else the last one.
	const initial = untrack(() => {
		const q = page.url.searchParams.get('q') ?? '';
		const k = page.url.searchParams.get('kind');
		return q ? { q, kind: isKind(k) ? k : 'all' } : { ...last };
	});

	let input: HTMLInputElement | undefined = $state();
	let query = $state(initial.q);
	/** The debounced query that is actually searched. */
	let active = $state(initial.q.trim());
	let kind = $state<Kind>(initial.kind);
	let attempt = $state(0);

	type Result =
		| { status: 'idle' }
		| { status: 'loading' }
		| { status: 'error' }
		| { status: 'done'; data: SearchResult };

	const peek = (q: string, k: Kind): Result => {
		if (!q) return { status: 'idle' };
		const data = peekCatalog<SearchResult>('search', { q, kind: k });
		return data ? { status: 'done', data } : { status: 'loading' };
	};
	// Cached results render on the first frame, so Back lands at the same scroll position.
	let result = $state<Result>(untrack(() => peek(active, kind)));

	// Debounce typing.
	$effect(() => {
		const q = query.trim();
		if (q === untrack(() => active)) return;
		const t = setTimeout(() => (active = q), DEBOUNCE_MS);
		return () => clearTimeout(t);
	});

	// Search, keeping the URL in step without adding history entries.
	$effect(() => {
		const q = active;
		const k = kind;
		void attempt;
		last.q = q;
		last.kind = k;
		const url = new URL(location.href);
		if (q) {
			url.searchParams.set('q', q);
			url.searchParams.set('kind', k);
		} else {
			url.searchParams.delete('q');
			url.searchParams.delete('kind');
		}
		if (url.href !== location.href) goto(url, { shallow: true, replace: true });

		const now = peek(q, k);
		result = now;
		if (now.status !== 'loading') return;
		const ctl = new AbortController();
		getCatalog<SearchResult>(fetch, 'search', { q, kind: k }, ctl.signal).then(
			// A newer search (or leaving the page) aborted this one: its answer is stale.
			(data) => {
				if (!ctl.signal.aborted) result = { status: 'done', data };
			},
			() => {
				if (!ctl.signal.aborted) result = { status: 'error' };
			}
		);
		return () => ctl.abort();
	});

	function submit(e: SubmitEvent) {
		e.preventDefault();
		active = query.trim();
		input?.blur();
	}

	function clear() {
		query = '';
		active = '';
		input?.focus();
	}

	function choose(k: Kind) {
		kind = k;
		active = query.trim();
		scrollTo({ top: 0 });
	}

	const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

	/** A top result only when it clearly matches what was typed; otherwise none. */
	function topOf(items: CatalogItem[], q: string): CatalogItem | null {
		const want = norm(q);
		const words = want.split(' ');
		return (
			items.find((i) => norm(i.name) === want) ??
			items.find((i) => {
				const name = norm(i.name);
				return words.every((w) => name.includes(w));
			}) ??
			null
		);
	}

	const data = $derived(result.status === 'done' ? result.data : null);
	const tracks = $derived(
		!data ? [] : kind === 'all' ? data.tracks.slice(0, ALL_LIMITS.track) : kind === 'track' ? data.tracks : []
	);
	// With no songs, the best artist or album still beats "No results".
	const top = $derived(
		data && kind === 'all'
			? (topOf(data.items, active) ?? (tracks.length === 0 ? (data.items[0] ?? null) : null))
			: null
	);
	const sections = $derived.by(() => {
		if (!data || kind === 'track') return [];
		if (kind !== 'all') return [{ label: null, items: data.items.filter((i) => i.kind === kind) }];
		const rest = (k: 'artist' | 'album') =>
			data.items.filter((i) => i.kind === k && i !== top).slice(0, ALL_LIMITS[k]);
		return [
			{ label: 'Artists', items: rest('artist') },
			{ label: 'Albums', items: rest('album') }
		].filter((sec) => sec.items.length > 0);
	});
	const empty = $derived(!!data && !top && tracks.length === 0 && sections.length === 0);

	const hrefOf = (i: CatalogItem) => `/r/${room.code}/${i.kind}/${i.id}`;
	const typeOf = (i: CatalogItem) =>
		i.kind === 'artist' ? 'Artist' : i.subtitle ? `Album · ${i.subtitle}` : 'Album';
</script>

<svelte:head><title>Search · Qify</title></svelte:head>

<header class="hd">
	<h1>Search</h1>
	<EtaPill ms={room.view?.me.nextEtaMs ?? null} />
</header>

<div class="bar">
	<form class="field" role="search" onsubmit={submit}>
		<SearchIcon size={20} strokeWidth={2} aria-hidden="true" />
		<input
			bind:this={input}
			bind:value={query}
			type="search"
			placeholder="Songs, artists, albums"
			aria-label="Search"
			autocomplete="off"
			autocapitalize="off"
			spellcheck="false"
			enterkeyhint="search"
			maxlength="200"
		/>
		{#if query}
			<button type="button" class="clear" aria-label="Clear search" onclick={clear}>
				<X size={20} strokeWidth={2} />
			</button>
		{/if}
	</form>
	<div class="chips" role="group" aria-label="Show">
		{#each CHIPS as c (c.id)}
			<button class="chip" class:on={kind === c.id} aria-pressed={kind === c.id} onclick={() => choose(c.id)}>
				<span>{c.label}</span>
			</button>
		{/each}
	</div>
</div>

{#if result.status === 'idle'}
	<EmptyState icon={SearchIcon} title="Find something to play" />
{:else if result.status === 'loading'}
	<div aria-busy="true" aria-label="Searching">
		{#if kind === 'all'}
			<div class="top sk">
				<Skeleton width="64px" height="64px" radius="50%" />
				<div class="sk-text">
					<Skeleton width="55%" height="18px" />
					<Skeleton width="25%" height="12px" />
				</div>
			</div>
			<div class="lbl"><Skeleton width="60px" height="16px" /></div>
		{/if}
		{#each { length: 7 } as _, i (i)}
			<div class="sk-row">
				<Skeleton width="44px" height="44px" radius={kind === 'artist' ? '50%' : '4px'} />
				<div class="sk-text">
					<Skeleton width="{68 - ((i * 7) % 30)}%" height="14px" />
					<Skeleton width="38%" height="12px" />
				</div>
				{#if kind === 'all' || kind === 'track'}<Skeleton width="30px" height="12px" />{/if}
				<span class="sk-btn"></span>
			</div>
		{/each}
	</div>
{:else if result.status === 'error'}
	<EmptyState icon={CloudOff} title="Couldn’t search right now">
		<button class="btn btn-secondary" onclick={() => attempt++}>Try again</button>
	</EmptyState>
{:else if empty}
	<EmptyState icon={SearchX} title="No results for “{active}”" />
{:else}
	{#if top}
		<a class="top" href={hrefOf(top)}>
			<Art src={top.artUrl} size={64} radius={top.kind === 'artist' ? 32 : 6} />
			<div class="top-text">
				<div class="top-name">{top.name}</div>
				<div class="top-sub">{typeOf(top)}</div>
			</div>
		</a>
	{/if}
	{#if tracks.length > 0}
		{#if kind === 'all'}<h2 class="lbl">Songs</h2>{/if}
		<ul class:pad-top={kind !== 'all'}>
			{#each tracks as t, i (`${t.id}-${i}`)}
				<li>
					<TrackRow art={t.artUrl} title={t.title} subtitle={t.artists}>
						{#snippet right()}{formatDuration(t.durationMs)}{/snippet}
						{#snippet trailing()}<AddButton row onadd={() => addTrack(room.code, t)} />{/snippet}
					</TrackRow>
				</li>
			{/each}
		</ul>
	{/if}
	{#each sections as sec (sec.label)}
		{#if sec.label}<h2 class="lbl">{sec.label}</h2>{/if}
		<ul class:pad-top={!sec.label}>
			{#each sec.items as it (it.id)}
				<li>
					<a class="item" href={hrefOf(it)}>
						<Art src={it.artUrl} size={44} radius={it.kind === 'artist' ? 22 : 4} />
						<div class="item-text">
							<div class="item-name">{it.name}</div>
							<div class="item-sub">{typeOf(it)}</div>
						</div>
						<ChevronRight size={20} strokeWidth={2} aria-hidden="true" />
					</a>
				</li>
			{/each}
		</ul>
	{/each}
{/if}

<style>
	.hd {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 22px 16px 12px;
	}
	h1 {
		font-size: 24px;
		font-weight: 700;
		letter-spacing: -0.01em;
	}

	/* The field and chips stay put while results scroll under them. */
	.bar {
		position: sticky;
		top: var(--safe-top);
		z-index: 5;
		padding-bottom: 6px;
		background: var(--bg);
	}
	.field {
		display: flex;
		align-items: center;
		gap: 8px;
		height: 44px;
		margin: 0 16px;
		padding: 0 0 0 12px;
		border-radius: 8px;
		background: var(--field);
		color: var(--field-icon);
	}
	.field:focus-within {
		box-shadow: 0 0 0 2px var(--accent);
	}
	input {
		flex: 1;
		min-width: 0;
		height: 100%;
		border: 0;
		outline: 0;
		background: transparent;
		color: var(--field-text);
		/* 16px stops iOS from zooming in on focus. */
		font-size: 16px;
		font-weight: 500;
	}
	input::placeholder {
		color: var(--field-placeholder);
		font-weight: 400;
	}
	input::-webkit-search-cancel-button {
		display: none;
	}
	.clear {
		flex: none;
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
		border-radius: 50%;
		color: var(--field-icon);
	}
	.clear:active {
		background: var(--field-press);
	}

	.chips {
		display: flex;
		gap: 8px;
		padding: 8px 16px 0;
		overflow-x: auto;
		scrollbar-width: none;
	}
	.chips::-webkit-scrollbar {
		display: none;
	}
	/* 44px tall to tap, 32px to see. */
	.chip {
		flex: none;
		display: flex;
		align-items: center;
		min-height: 44px;
	}
	.chip span {
		display: flex;
		align-items: center;
		height: 32px;
		padding: 0 14px;
		border-radius: 16px;
		background: var(--elevated);
		font-size: 13px;
		font-weight: 500;
		transition:
			background-color 120ms,
			color 120ms;
	}
	.chip.on span {
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 600;
	}
	.chip:active span {
		transform: scale(0.96);
	}

	.top {
		display: flex;
		align-items: center;
		gap: 14px;
		margin: 6px 16px 0;
		padding: 16px;
		border-radius: 10px;
		background: var(--surface);
		transition:
			transform 120ms var(--ease-out),
			background-color 120ms;
	}
	a.top:active {
		transform: scale(0.985);
		background: var(--elevated);
	}
	.top-text {
		flex: 1;
		min-width: 0;
	}
	.top-name {
		font-size: 20px;
		font-weight: 700;
		line-height: 26px;
		letter-spacing: -0.01em;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.top-sub {
		margin-top: 2px;
		color: var(--text-2);
		font-size: 13px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.lbl {
		padding: 18px 16px 6px;
		font-size: 17px;
		font-weight: 700;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.pad-top {
		padding-top: 4px;
	}

	.item {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 64px;
		padding: 0 12px 0 16px;
		color: var(--icon-2);
		transition: background-color 120ms;
	}
	.item:active {
		background: var(--press);
	}
	.item-text {
		flex: 1;
		min-width: 0;
		color: var(--text);
	}
	.item-name,
	.item-sub {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.item-name {
		font-size: 15px;
		line-height: 20px;
	}
	.item-sub {
		margin-top: 2px;
		color: var(--text-2);
		font-size: 13px;
		line-height: 18px;
	}

	.top.sk {
		background: var(--surface);
	}
	.sk-row {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 64px;
		padding: 0 4px 0 16px;
	}
	.sk-text {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.sk-btn {
		flex: none;
		width: 44px;
	}
</style>
