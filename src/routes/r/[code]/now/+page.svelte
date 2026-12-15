<script lang="ts">
	import Disc3 from '@lucide/svelte/icons/disc-3';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Heart from '@lucide/svelte/icons/heart';
	import Search from '@lucide/svelte/icons/search';
	import Art from '../../../../lib/ui/Art.svelte';
	import Avatar from '../../../../lib/ui/Avatar.svelte';
	import EmptyState from '../../../../lib/ui/EmptyState.svelte';
	import Lyrics from '../../../../lib/ui/Lyrics.svelte';
	import Progress from '../../../../lib/ui/Progress.svelte';
	import Skeleton from '../../../../lib/ui/Skeleton.svelte';
	import { useRoom } from '../../../../lib/client/room.svelte';
	import { formatDuration } from '../../../../lib/client/format';

	const room = useRoom();
	const v = $derived(room.view);
	const np = $derived(v?.now ?? null);
	const spotifyUrl = $derived(
		np?.trackUri.startsWith('spotify:track:')
			? `https://open.spotify.com/track/${np.trackUri.slice('spotify:track:'.length)}`
			: null
	);
	const progress = $derived(room.progressMs);
</script>

<svelte:head><title>{np ? `${np.title} · Qify` : 'Now · Qify'}</title></svelte:head>

{#if !v}
	<div class="now" aria-busy="true" aria-label="Loading">
		<div class="cover"><Skeleton width="100%" height="100%" radius="8px" /></div>
		<div class="meta">
			<Skeleton width="62%" height="24px" />
			<Skeleton width="40%" height="15px" />
		</div>
		<div class="bar"><Skeleton width="100%" height="4px" /></div>
	</div>
{:else if !np}
	<h1 class="hd">Now</h1>
	<EmptyState icon={Disc3} title="Nothing playing">
		<a class="btn btn-primary" href="/r/{v.code}/search">
			<Search size={18} strokeWidth={2.25} />Add a song
		</a>
	</EmptyState>
{:else}
	<div class="now">
		{#if np.artUrl}
			<img class="backdrop" src={np.artUrl} alt="" aria-hidden="true" />
		{/if}
		<div class="cover"><Art src={np.artUrl} size="100%" radius={8} /></div>

		<div class="meta">
			<div class="titles">
				<h1>{np.title}</h1>
				<p class="artists">{np.artists}</p>
			</div>
			{#if np.likeCount > 0 || np.likedByMe}
				<!-- The playing song can no longer be liked, so this only shows the tally. -->
				<span
					class="likes"
					class:mine={np.likedByMe}
					aria-label="{np.likeCount} {np.likeCount === 1 ? 'like' : 'likes'}"
				>
					<Heart size={20} strokeWidth={2} fill={np.likedByMe ? 'currentColor' : 'none'} />
					<span class="num">{np.likeCount}</span>
				</span>
			{/if}
		</div>

		<div class="bar">
			<Progress value={progress / np.durationMs} height={4} />
			<div class="times num">
				<span>{formatDuration(progress)}</span>
				<span>-{formatDuration(np.durationMs - progress)}</span>
			</div>
		</div>

		<div class="foot">
			{#if np.adder}
				<span class="adder">
					<Avatar id={np.adder.id} name={np.adder.name} size={24} />
					<span class="ellipsis">{np.mine ? 'You' : np.adder.name}</span>
				</span>
			{:else}
				<span></span>
			{/if}
			{#if spotifyUrl}
				<a class="open" href={spotifyUrl} target="_blank" rel="noopener noreferrer">
					Open in Spotify<ExternalLink size={16} strokeWidth={2} />
				</a>
			{/if}
		</div>

		<Lyrics song={np} progressMs={progress} />
	</div>
{/if}

<style>
	.hd {
		padding: 22px 16px 12px;
		font-size: 24px;
		font-weight: 700;
		letter-spacing: -0.01em;
	}
	.now {
		position: relative;
		isolation: isolate;
		display: flex;
		flex-direction: column;
		padding: 32px 24px 0;
		overflow: hidden;
	}
	/* The art, blurred and faded into the background. */
	.backdrop {
		position: absolute;
		left: -20%;
		top: -60px;
		z-index: -1;
		width: 140%;
		height: 520px;
		object-fit: cover;
		filter: blur(60px) saturate(1.4);
		opacity: 0.45;
		mask-image: linear-gradient(#000 30%, transparent 100%);
		-webkit-mask-image: linear-gradient(#000 30%, transparent 100%);
		pointer-events: none;
	}
	.cover {
		width: 100%;
		max-width: 360px;
		aspect-ratio: 1;
		align-self: center;
		border-radius: 8px;
		box-shadow: 0 16px 40px var(--shadow);
	}
	.meta {
		display: flex;
		align-items: flex-start;
		gap: 16px;
		margin-top: 28px;
	}
	.now[aria-busy] .meta {
		flex-direction: column;
		gap: 10px;
	}
	.titles {
		flex: 1;
		min-width: 0;
	}
	h1 {
		font-size: 22px;
		font-weight: 700;
		line-height: 28px;
		letter-spacing: -0.01em;
		overflow-wrap: anywhere;
	}
	.artists {
		margin-top: 4px;
		color: var(--text-2);
		font-size: 15px;
		line-height: 20px;
	}
	.likes {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 28px;
		color: var(--text-2);
		font-size: 14px;
		font-weight: 600;
	}
	.likes.mine {
		color: var(--accent);
	}
	.bar {
		margin-top: 20px;
	}
	.times {
		display: flex;
		justify-content: space-between;
		margin-top: 8px;
		color: var(--text-2);
		font-size: 12px;
	}
	.foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-top: 20px;
	}
	.adder {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		color: var(--text-2);
		font-size: 14px;
	}
	.ellipsis {
		min-width: 0;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.open {
		flex: none;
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
</style>
