<script lang="ts">
	import Heart from '@lucide/svelte/icons/heart';
	import ListMusic from '@lucide/svelte/icons/list-music';
	import Lock from '@lucide/svelte/icons/lock';
	import Search from '@lucide/svelte/icons/search';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Users from '@lucide/svelte/icons/users';
	import Art from '../../../../lib/ui/Art.svelte';
	import Avatar from '../../../../lib/ui/Avatar.svelte';
	import EmptyState from '../../../../lib/ui/EmptyState.svelte';
	import Grip from '../../../../lib/ui/Grip.svelte';
	import LikeButton from '../../../../lib/ui/LikeButton.svelte';
	import Progress from '../../../../lib/ui/Progress.svelte';
	import ReorderList from '../../../../lib/ui/ReorderList.svelte';
	import Skeleton from '../../../../lib/ui/Skeleton.svelte';
	import SongMenu from '../../../../lib/ui/SongMenu.svelte';
	import SwipeRemove from '../../../../lib/ui/SwipeRemove.svelte';
	import TrackRow from '../../../../lib/ui/TrackRow.svelte';
	import { withMyOrder } from '../../../../lib/client/lane';
	import { useMyLane } from '../../../../lib/client/my-lane.svelte';
	import { useRoom } from '../../../../lib/client/room.svelte';
	import { formatDuration, formatEta } from '../../../../lib/client/format';
	import type { SongView } from '../../../../lib/types';

	const room = useRoom();
	const v = $derived(room.view);
	const empty = $derived(!!v && !v.upNext && v.later.length === 0);
	// My own songs can be dragged between my slots and removed, here as on Mine.
	const edits = useMyLane(room);
	const laneIds = $derived(new Set(edits.lane.map((s) => s.id)));
	const later = $derived(v ? withMyOrder(v.later, edits.lane) : []);
	/** Everyone's rows leave room for the grip, so the art lines up. */
	const gutter = $derived(laneIds.size > 0);

	function reorder(rows: SongView[]) {
		edits.reorder(rows.filter((s) => laneIds.has(s.id)).map((s) => s.id));
	}

	function toggleLike(s: SongView) {
		// Rolled back by the store on failure; nothing else to do here.
		room.setLiked(s, !s.likedByMe).catch(() => {});
	}
</script>

<svelte:head><title>Queue · Qify</title></svelte:head>

<header class="hd">
	<h1>Queue</h1>
	{#if v}
		<span class="pill" aria-label="{v.members.length} in room">
			<Users size={15} strokeWidth={2} />{v.members.length}
		</span>
	{/if}
</header>

{#if !v}
	<div class="np np-skeleton" aria-busy="true" aria-label="Loading">
		<Skeleton width="56px" height="56px" />
		<div class="np-text">
			<Skeleton width="60%" height="14px" />
			<Skeleton width="40%" height="12px" />
			<Skeleton width="100%" height="3px" />
		</div>
	</div>
	<div class="lbl"><Skeleton width="72px" height="16px" /></div>
	{#each { length: 6 } as _, i (i)}
		<div class="sk-row">
			<Skeleton width="44px" height="44px" />
			<div class="sk-text">
				<Skeleton width="{70 - i * 6}%" height="14px" />
				<Skeleton width="34%" height="12px" />
			</div>
			<Skeleton width="36px" height="12px" />
		</div>
	{/each}
{:else}
	{#if v.now}
		{@const np = v.now}
		<a class="np" href="/r/{v.code}/now" aria-label="Now playing: {np.title} by {np.artists}">
			{#if np.artUrl}<img class="np-bg" src={np.artUrl} alt="" aria-hidden="true" />{/if}
			<Art src={np.artUrl} size={56} />
			<div class="np-text">
				<div class="np-title">{np.title}</div>
				<div class="np-sub">
					<span class="ellipsis">{np.artists}</span>
					{#if np.adder}
						<span class="sep" aria-hidden="true">·</span>
						<Avatar id={np.adder.id} name={np.adder.name} />
						<span class="ellipsis adder">{np.adder.name}</span>
					{/if}
				</div>
				<div class="np-bar"><Progress value={room.progressMs / np.durationMs} /></div>
			</div>
		</a>
	{/if}

	{#if empty}
		<EmptyState icon={ListMusic} title="Nothing in the queue">
			<a class="btn btn-primary" href="/r/{v.code}/search">
				<Search size={18} strokeWidth={2.25} />Add a song
			</a>
		</EmptyState>
	{:else}
		{#if v.upNext}
			<h2 class="lbl">Up next</h2>
			{@render song(v.upNext)}
		{/if}
		{#if later.length > 0}
			<h2 class="lbl">Later</h2>
			<ReorderList items={later} type="queue" gone={edits.isRemoving} onreorder={reorder} row={song} />
		{/if}
	{/if}
{/if}

{#snippet song(s: SongView)}
	{#if laneIds.has(s.id)}
		<SwipeRemove id={s.id} onremove={() => edits.remove(s.id)}>{@render songRow(s)}</SwipeRemove>
	{:else}
		{@render songRow(s)}
	{/if}
{/snippet}

{#snippet songRow(s: SongView)}
	{@const movable = laneIds.has(s.id)}
	<TrackRow art={s.artUrl} title={s.title} subtitle={s.adder?.name ?? s.artists}>
		{#snippet leading()}
			{#if movable}
				<Grip label="Reorder {s.title}" />
			{:else if gutter}
				<span class="grip-spacer" aria-hidden="true"></span>
			{/if}
		{/snippet}
		{#snippet meta()}
			{#if s.adder}
				<Avatar id={s.adder.id} name={s.adder.name} />
				<span class="ellipsis">{s.mine ? 'You' : s.adder.name}</span>
			{:else}
				<span class="ellipsis">{s.artists}</span>
			{/if}
			{#if s.likeCount > 0}
				<span class="likes" aria-label="{s.likeCount} {s.likeCount === 1 ? 'like' : 'likes'}">
					<Heart size={13} strokeWidth={0} fill="currentColor" />{s.likeCount}
				</span>
			{/if}
		{/snippet}
		{#snippet right()}
			<div>{formatDuration(s.durationMs)}</div>
			{@const eta = formatEta(s.etaMs)}
			<div class:locked={s.locked}>
				{#if s.locked}<Lock size={12} strokeWidth={2.5} aria-label="Locked" />{/if}{eta === 'next' ? 'next' : `in ${eta}`}
			</div>
		{/snippet}
		{#snippet trailing()}
			{#if movable}
				<SongMenu
					title={s.title}
					actions={[
						{ label: 'Remove from queue', icon: Trash2, danger: true, run: () => edits.remove(s.id) }
					]}
				/>
			{:else if !s.mine && !s.locked}
				<LikeButton liked={s.likedByMe} title={s.title} onclick={() => toggleLike(s)} />
			{:else}
				<span class="like-spacer" aria-hidden="true"></span>
			{/if}
		{/snippet}
	</TrackRow>
{/snippet}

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
	.pill {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 30px;
		padding: 0 12px;
		border-radius: 15px;
		background: var(--accent-tint);
		color: var(--accent-tint-text);
		font-size: 13px;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}

	/* Now-playing card: the art, blurred, tints the card. */
	.np {
		position: relative;
		isolation: isolate;
		overflow: hidden;
		display: flex;
		align-items: center;
		gap: 12px;
		margin: 4px 12px 8px;
		padding: 12px;
		border-radius: 12px;
		background: var(--elevated);
		transition: transform 120ms var(--ease-out);
	}
	a.np:active {
		transform: scale(0.985);
	}
	.np::after {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		background: linear-gradient(90deg, color-mix(in srgb, var(--bg) 55%, transparent), color-mix(in srgb, var(--bg) 65%, transparent));
	}
	.np-bg {
		position: absolute;
		inset: -40px;
		z-index: -2;
		width: calc(100% + 80px);
		height: calc(100% + 80px);
		object-fit: cover;
		filter: blur(28px) saturate(1.5);
		opacity: 0.7;
	}
	.np-text {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.np-skeleton .np-text {
		gap: 8px;
	}
	.np-title {
		font-size: 15px;
		font-weight: 700;
		line-height: 20px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.np-sub {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		margin-top: 2px;
		color: var(--text-on-art);
		font-size: 13px;
		line-height: 18px;
	}
	.np-sub .adder {
		flex: none;
		max-width: 40%;
	}
	.sep {
		flex: none;
	}
	.np-bar {
		margin-top: 10px;
	}

	.lbl {
		padding: 18px 16px 6px;
		font-size: 17px;
		font-weight: 700;
	}

	.ellipsis {
		min-width: 0;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.likes {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 3px;
		color: var(--accent);
		font-variant-numeric: tabular-nums;
	}
	.likes::before {
		content: '·';
		margin-right: 3px;
		color: var(--text-2);
	}
	.locked {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 4px;
		color: var(--accent);
	}
	.like-spacer,
	.grip-spacer {
		flex: none;
		width: 44px;
	}

	.sk-row {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 64px;
		padding: 0 16px;
	}
	.sk-text {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
</style>
