<script lang="ts">
	import Heart from '@lucide/svelte/icons/heart';
	import ListMusic from '@lucide/svelte/icons/list-music';
	import Search from '@lucide/svelte/icons/search';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import EmptyState from '../../../../lib/ui/EmptyState.svelte';
	import Grip from '../../../../lib/ui/Grip.svelte';
	import ReorderList from '../../../../lib/ui/ReorderList.svelte';
	import Skeleton from '../../../../lib/ui/Skeleton.svelte';
	import SongMenu from '../../../../lib/ui/SongMenu.svelte';
	import SwipeRemove from '../../../../lib/ui/SwipeRemove.svelte';
	import TrackRow from '../../../../lib/ui/TrackRow.svelte';
	import { formatEta } from '../../../../lib/client/format';
	import { useMyLane } from '../../../../lib/client/my-lane.svelte';
	import { useRoom } from '../../../../lib/client/room.svelte';

	const room = useRoom();
	const v = $derived(room.view);
	const eta = $derived(v ? formatEta(v.me.nextEtaMs) : null);
	const edits = useMyLane(room);
	const items = $derived(edits.lane);
	/** Their locked up-next song is no longer in the lane, but it is still their next song. */
	const upNextMine = $derived(!!v?.upNext?.mine && !v.upNext.orphan);
	const hasSongs = $derived(items.length > 0 || upNextMine);

</script>

<svelte:head><title>Mine · Qify</title></svelte:head>

<header class="hd"><h1>Your songs</h1></header>

{#if !v}
	<div class="card" aria-busy="true" aria-label="Loading">
		<Skeleton width="58%" height="14px" />
		<div class="sk-big"><Skeleton width="44%" height="40px" /></div>
	</div>
	<div class="lbl"><Skeleton width="180px" height="16px" /></div>
	{#each { length: 3 } as _, i (i)}
		<div class="sk-row">
			<Skeleton width="20px" height="20px" />
			<Skeleton width="44px" height="44px" />
			<div class="sk-text">
				<Skeleton width="{64 - i * 8}%" height="14px" />
				<Skeleton width="34%" height="12px" />
			</div>
			<Skeleton width="44px" height="12px" />
		</div>
	{/each}
{:else}
	<!-- With nothing of theirs queued, the empty state says it all (Search shows when a new song would play). -->
	{#if hasSongs}
		<section class="card" aria-label="Your next song">
			<p class="k">{eta === 'next' ? 'Your next song plays' : 'Your next song plays in'}</p>
			<p class="big num">{eta === 'next' ? 'Next' : eta}</p>
		</section>
	{:else}
		<EmptyState icon={ListMusic} title="Nothing of yours in the queue">
			<a class="btn btn-primary" href="/r/{v.code}/search">
				<Search size={18} strokeWidth={2.25} />Add a song
			</a>
		</EmptyState>
	{/if}

	{#if items.length > 0}
		<h2 class="lbl">In the queue <span class="hint">· drag to reorder</span></h2>
		<ReorderList
			{items}
			type="mine"
			gone={edits.isRemoving}
			onreorder={(rows) => edits.reorder(rows.map((s) => s.id))}
		>
			{#snippet row(s)}
				<SwipeRemove id={s.id} onremove={() => edits.remove(s.id)}>
				<TrackRow art={s.artUrl} title={s.title} subtitle={s.artists}>
					{#snippet leading()}<Grip label="Reorder {s.title}" />{/snippet}
					{#snippet meta()}
						<span class="ellipsis">{s.artists}</span>
						{#if s.likeCount > 0}
							<span class="likes" aria-label="{s.likeCount} {s.likeCount === 1 ? 'like' : 'likes'}">
								<Heart size={13} strokeWidth={0} fill="currentColor" />{s.likeCount}
							</span>
						{/if}
					{/snippet}
					{#snippet right()}{formatEta(s.etaMs)}{/snippet}
					{#snippet trailing()}
						<SongMenu
							title={s.title}
							actions={[
								{ label: 'Remove from queue', icon: Trash2, danger: true, run: () => edits.remove(s.id) }
							]}
						/>
					{/snippet}
				</TrackRow>
				</SwipeRemove>
			{/snippet}
		</ReorderList>
	{/if}
{/if}

<style>
	.hd {
		padding: 22px 16px 12px;
	}
	h1 {
		font-size: 24px;
		font-weight: 700;
		letter-spacing: -0.01em;
	}

	.card {
		margin: 4px 16px 0;
		padding: 20px;
		border-radius: 14px;
		background: linear-gradient(160deg, var(--accent-tint), var(--accent-tint-deep) 70%);
	}
	.k {
		font-size: 13px;
		line-height: 18px;
		color: var(--accent-tint-muted);
	}
	.big {
		margin-top: 4px;
		font-size: 44px;
		font-weight: 800;
		line-height: 52px;
		letter-spacing: -0.02em;
	}
	.sk-big {
		margin-top: 10px;
	}

	.lbl {
		padding: 22px 16px 6px;
		font-size: 17px;
		font-weight: 700;
	}
	.hint {
		color: var(--text-2);
		font-size: 13px;
		font-weight: 400;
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

	.sk-row {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 64px;
		padding: 0 16px 0 14px;
	}
	.sk-text {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
</style>
