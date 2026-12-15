<script lang="ts">
	import GripVertical from '@lucide/svelte/icons/grip-vertical';
	import Heart from '@lucide/svelte/icons/heart';
	import ListMusic from '@lucide/svelte/icons/list-music';
	import Search from '@lucide/svelte/icons/search';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { flip } from 'svelte/animate';
	import { SvelteSet } from 'svelte/reactivity';
	import {
		dragHandle,
		dragHandleZone,
		SHADOW_ITEM_MARKER_PROPERTY_NAME,
		SOURCES,
		type DndEvent
	} from 'svelte-dnd-action';
	import EmptyState from '../../../../lib/ui/EmptyState.svelte';
	import Skeleton from '../../../../lib/ui/Skeleton.svelte';
	import TrackRow from '../../../../lib/ui/TrackRow.svelte';
	import { ApiError, post } from '../../../../lib/client/api';
	import { formatEta } from '../../../../lib/client/format';
	import { laneFromView } from '../../../../lib/client/lane';
	import { useRoom } from '../../../../lib/client/room.svelte';
	import { toast } from '../../../../lib/client/toast.svelte';
	import type { SongView } from '../../../../lib/types';

	const FLIP_MS = 200;
	/** How far a row slides to show Remove. */
	const REVEAL_PX = 96;
	const LONG_PRESS_MS = 450;
	/** Movement that turns a press into a swipe or a scroll. */
	const SLOP_PX = 8;

	type Row = SongView & { [SHADOW_ITEM_MARKER_PROPERTY_NAME]?: boolean };

	const room = useRoom();
	const v = $derived(room.view);
	const eta = $derived(v ? formatEta(v.me.nextEtaMs) : null);
	const serverLane = $derived(v ? laneFromView(v) : []);

	/** Songs being removed: they fold away and stay folded until the server drops them (or the request fails). */
	const removing = new SvelteSet<string>();
	/** A reorder the server has not confirmed yet: song ids in the new order. */
	let order = $state<string[] | null>(null);
	/** The request for `order` succeeded; the next view from the server settles it. */
	let orderSent = false;
	let orderSeq = 0;
	/** While dragging: the list as the drag library arranges it. */
	let dragItems = $state<Row[] | null>(null);

	const lane = $derived.by((): Row[] => {
		const songs = [...serverLane];
		if (!order) return songs;
		const rank = new Map(order.map((id, i) => [id, i]));
		const at = (s: SongView) => rank.get(s.id) ?? order!.length;
		return songs.sort((a, b) => at(a) - at(b));
	});
	const items = $derived(dragItems ?? lane);

	const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

	// Settle optimistic state against each new view from the server.
	$effect(() => {
		const ids = serverLane.map((s) => s.id);
		for (const id of removing) if (!ids.includes(id)) removing.delete(id);
		if (order) {
			const want = order.filter((id) => ids.includes(id));
			if (orderSent || sameIds(want, ids)) {
				order = null;
				orderSent = false;
			}
		}
	});

	function consider(e: CustomEvent<DndEvent<Row>>) {
		dragItems = e.detail.items;
		openId = null;
	}

	function finalize(e: CustomEvent<DndEvent<Row>>) {
		// The library focuses the dropped row; only a keyboard drag should keep that focus ring.
		const focused = document.activeElement;
		if (e.detail.info.source === SOURCES.POINTER && focused instanceof HTMLElement && focused.closest('.item')) {
			focused.blur();
		}
		const ids = e.detail.items.map((s) => s.id);
		dragItems = null;
		if (sameIds(ids, lane.map((s) => s.id))) return;
		reorder(ids);
	}

	async function reorder(ids: string[]) {
		const seq = ++orderSeq;
		order = ids;
		orderSent = false;
		try {
			// A song being removed keeps its place on screen, but it has already left the lane.
			await post(room.code, 'reorder', { lane: ids.filter((id) => !removing.has(id)) });
			if (seq !== orderSeq || !order) return;
			// The new view may already be here; if not, the next one settles it.
			if (sameIds(ids, serverLane.map((s) => s.id))) order = null;
			else orderSent = true;
		} catch (e) {
			if (seq !== orderSeq) return;
			order = null;
			if (!(e instanceof ApiError && e.error === 'unauthorized')) {
				toast.show({ kind: 'note', text: "Couldn't reorder. Try again." });
			}
		}
	}

	async function remove(s: SongView) {
		openId = null;
		removing.add(s.id);
		try {
			await post(room.code, 'remove', { songId: s.id });
		} catch (e) {
			removing.delete(s.id);
			if (e instanceof ApiError && e.error === 'unauthorized') return;
			const locked = e instanceof ApiError && e.error === 'locked';
			toast.show({ kind: 'note', text: locked ? "It's up next, so it stays." : "Couldn't remove that. Try again." });
		}
	}

	// Swipe left or long-press a row to show its Remove button. One row is open at a time.
	let openId = $state<string | null>(null);
	let swipe = $state<{ id: string; dx: number } | null>(null);
	let press: {
		id: string;
		x: number;
		y: number;
		base: number;
		axis: 'x' | 'y' | null;
		held: boolean;
		timer: ReturnType<typeof setTimeout>;
	} | null = null;

	function onpointerdown(e: PointerEvent, id: string) {
		if (e.button !== 0 || dragItems) return;
		if ((e.target as Element).closest('.grip, .remove')) return;
		const timer = setTimeout(() => {
			if (!press || press.id !== id || press.axis) return;
			press.held = true;
			openId = id;
			navigator.vibrate?.(8);
		}, LONG_PRESS_MS);
		press = { id, x: e.clientX, y: e.clientY, base: openId === id ? -REVEAL_PX : 0, axis: null, held: false, timer };
	}

	function onpointermove(e: PointerEvent) {
		if (!press) return;
		const dx = e.clientX - press.x;
		const dy = e.clientY - press.y;
		if (!press.axis) {
			if (Math.hypot(dx, dy) < SLOP_PX) return;
			clearTimeout(press.timer);
			if (press.held) return;
			press.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
			if (press.axis === 'y') {
				press = null;
				return;
			}
			(e.currentTarget as Element).setPointerCapture(e.pointerId);
			if (openId !== press.id) openId = null;
		}
		// A little give past the button, none to the right.
		const raw = press.base + dx;
		const dxClamped = raw < -REVEAL_PX ? -REVEAL_PX + (raw + REVEAL_PX) / 4 : Math.min(0, raw);
		swipe = { id: press.id, dx: dxClamped };
	}

	function onpointerup() {
		if (!press) return;
		clearTimeout(press.timer);
		if (press.axis === 'x' && swipe) {
			openId = swipe.dx < -REVEAL_PX / 2 ? press.id : null;
		} else if (!press.axis && !press.held && openId) {
			// A tap anywhere on a row closes the open one.
			openId = null;
		}
		swipe = null;
		press = null;
	}

	function onpointercancel() {
		if (press) clearTimeout(press.timer);
		swipe = null;
		press = null;
	}

	function oncontextmenu(e: MouseEvent, id: string) {
		// Touch long-press fires this too; we handle the hold ourselves.
		e.preventDefault();
		if (!press) openId = id;
	}

	function onwindowpointerdown(e: PointerEvent) {
		if (openId && !(e.target as Element).closest?.('.item.open')) openId = null;
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && openId) openId = null;
	}

	const offset = (id: string) => (swipe?.id === id ? swipe.dx : openId === id ? -REVEAL_PX : 0);
</script>

<svelte:head><title>Mine · Qify</title></svelte:head>
<svelte:window onpointerdown={onwindowpointerdown} {onkeydown} />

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
	<section class="card" aria-label="Your next song">
		<p class="k">{eta === 'next' ? 'Your next song plays' : 'Your next song plays in'}</p>
		<p class="big num">{eta === 'next' ? 'Next' : eta}</p>
	</section>

	{#if items.length === 0}
		<EmptyState icon={ListMusic} title="Nothing of yours in the queue">
			<a class="btn btn-primary" href="/r/{v.code}/search">
				<Search size={18} strokeWidth={2.25} />Add a song
			</a>
		</EmptyState>
	{:else}
		<h2 class="lbl">In the queue <span class="hint">· drag to reorder</span></h2>
		<div
			class="zone"
			use:dragHandleZone={{ items, flipDurationMs: FLIP_MS, dropTargetStyle: {}, type: 'mine' }}
			onconsider={consider}
			onfinalize={finalize}
		>
			{#each items as s (s.id)}
				{@const open = openId === s.id}
				{@const dx = offset(s.id)}
				<div
					class="item"
					class:open
					class:gone={removing.has(s.id)}
					class:shadow={s[SHADOW_ITEM_MARKER_PROPERTY_NAME]}
					animate:flip={{ duration: FLIP_MS }}
				>
					<button
						class="remove"
						tabindex={open ? 0 : -1}
						aria-hidden={!open}
						style:opacity={Math.min(1, -dx / (REVEAL_PX * 0.6))}
						onclick={() => remove(s)}
					>
						<Trash2 size={20} strokeWidth={2} />Remove
					</button>
					<div
						class="fg"
						class:moving={swipe?.id === s.id}
						style:transform={dx ? `translateX(${dx}px)` : undefined}
						onpointerdown={(e) => onpointerdown(e, s.id)}
						{onpointermove}
						{onpointerup}
						{onpointercancel}
						oncontextmenu={(e) => oncontextmenu(e, s.id)}
						role="presentation"
					>
						<TrackRow art={s.artUrl} title={s.title} subtitle={s.artists}>
							{#snippet leading()}
								<span class="grip" use:dragHandle aria-label="Reorder {s.title}">
									<GripVertical size={20} strokeWidth={2} />
								</span>
							{/snippet}
							{#snippet meta()}
								<span class="ellipsis">{s.artists}</span>
								{#if s.likeCount > 0}
									<span class="likes" aria-label="{s.likeCount} {s.likeCount === 1 ? 'like' : 'likes'}">
										<Heart size={13} strokeWidth={0} fill="currentColor" />{s.likeCount}
									</span>
								{/if}
							{/snippet}
							{#snippet right()}
								{formatEta(s.etaMs)}
							{/snippet}
						</TrackRow>
					</div>
				</div>
			{/each}
		</div>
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
		background: linear-gradient(160deg, var(--accent-tint), #16201a 70%);
	}
	.k {
		font-size: 13px;
		line-height: 18px;
		color: #9fd8b5;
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

	.zone {
		outline: none;
	}
	.item {
		position: relative;
		overflow: hidden;
		background: var(--bg);
	}
	.item.gone {
		pointer-events: none;
		animation: fold 220ms var(--ease-out) forwards;
	}
	@keyframes fold {
		from {
			max-height: 64px;
		}
		to {
			max-height: 0;
			opacity: 0;
		}
	}
	.fg {
		position: relative;
		background: var(--bg);
		touch-action: pan-y;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
		transition: transform 220ms var(--ease-out);
	}
	.fg.moving {
		transition: none;
	}
	.remove {
		position: absolute;
		top: 0;
		right: 0;
		bottom: 0;
		width: 96px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 4px;
		background: var(--danger);
		color: #fff;
		font-size: 12px;
		font-weight: 600;
	}
	.remove:active {
		background: #b02f35;
	}

	.grip {
		flex: none;
		width: 40px;
		height: 44px;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: 8px;
		color: var(--icon-2);
		cursor: grab;
		touch-action: none;
	}
	.grip:active {
		color: var(--text);
	}

	/* The gap a dragged song will drop into. */
	.item.shadow .fg {
		visibility: hidden;
	}
	.item.shadow {
		background: var(--surface);
		border-radius: 8px;
	}
	/* The song under the finger (the library moves a copy of the row to <body>). */
	.item:global(#dnd-action-dragged-el) {
		outline: none;
		border-radius: 8px;
		background: var(--elevated);
		box-shadow: 0 10px 28px #000000b3;
	}
	.item:global(#dnd-action-dragged-el) .fg {
		background: var(--elevated);
		transform: none !important;
	}
	.item:global(#dnd-action-dragged-el) .grip {
		color: var(--text);
		cursor: grabbing;
	}
	.item:global(#dnd-action-dragged-el) .remove {
		display: none;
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
