<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Pause from '@lucide/svelte/icons/pause';
	import Play from '@lucide/svelte/icons/play';
	import Power from '@lucide/svelte/icons/power';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import SkipForward from '@lucide/svelte/icons/skip-forward';
	import Speaker from '@lucide/svelte/icons/speaker';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { slide } from 'svelte/transition';
	import { SvelteSet } from 'svelte/reactivity';
	import { page } from '$app/state';
	import Avatar from '../../../../lib/ui/Avatar.svelte';
	import Qr from '../../../../lib/ui/Qr.svelte';
	import Sheet from '../../../../lib/ui/Sheet.svelte';
	import Skeleton from '../../../../lib/ui/Skeleton.svelte';
	import { MOVE_MS, motion } from '../../../../lib/ui/motion';
	import { ApiError, post } from '../../../../lib/client/api';
	import { useRoom } from '../../../../lib/client/room.svelte';
	import { toast } from '../../../../lib/client/toast.svelte';
	import type { RoomView } from '../../../../lib/types';

	type Device = { id: string; name: string; active: boolean };
	type Command = 'start' | 'pause' | 'resume' | 'skip';

	const room = useRoom();
	const v = $derived(room.view);
	const isHost = $derived(!!v?.me.isHost);
	const joinUrl = $derived(`${page.url.origin}/join/${room.code}`);

	const BANNER: Record<NonNullable<RoomView['engineError']>, string> = {
		no_device: 'Open Spotify on the speaker or phone you want to play on.',
		premium_required: 'Spotify Premium is needed to control playback.',
		auth: 'Reconnect Spotify',
		rate_limited: 'Spotify isn’t responding. Retrying…',
		network: 'Spotify isn’t responding. Retrying…'
	};

	/** What a failed host command says, from the server's `{ error }`. */
	function failure(e: unknown): string | null {
		const code = e instanceof ApiError ? e.error : 'network';
		if (code === 'unauthorized') return null;
		if (code === 'no_device') return BANNER.no_device;
		if (code === 'premium_required') return BANNER.premium_required;
		if (code === 'auth') return 'Reconnect Spotify to keep playing.';
		return 'Spotify isn’t responding. Try again.';
	}

	function fail(e: unknown) {
		const text = failure(e);
		if (text) toast.show({ kind: 'note', text });
	}

	// Playback.
	let busy = $state<Command | null>(null);

	async function command(c: Command) {
		if (busy) return;
		busy = c;
		try {
			await post(room.code, c);
		} catch (e) {
			fail(e);
		} finally {
			busy = null;
		}
	}

	// Device picker.
	let pickerOpen = $state(false);
	let devices = $state<Device[] | null>(null);
	/** Why the list could not load: a server error code. */
	let devicesError = $state<string | null>(null);
	let choosing = $state<string | null>(null);
	// Shown in the sheet: a toast would sit behind it.
	let chooseError = $state<string | null>(null);
	/** Names we know from the picker, until the engine learns the new device's name. */
	const knownNames = $state<Record<string, string>>({});
	const deviceName = $derived(v?.device ? (knownNames[v.device.id] ?? v.device.name) : null);

	async function loadDevices() {
		devicesError = null;
		devices = null;
		try {
			const list = (await post(room.code, 'devices')) as Device[];
			for (const d of list) knownNames[d.id] = d.name;
			devices = list;
		} catch (e) {
			const code = e instanceof ApiError ? e.error : 'network';
			if (code !== 'unauthorized') devicesError = code;
		}
	}

	function openPicker() {
		pickerOpen = true;
		chooseError = null;
		loadDevices();
	}

	async function choose(d: Device) {
		if (choosing) return;
		if (d.id === v?.device?.id) {
			pickerOpen = false;
			return;
		}
		choosing = d.id;
		chooseError = null;
		try {
			await post(room.code, 'device', { deviceId: d.id });
			pickerOpen = false;
		} catch (e) {
			chooseError = failure(e);
		} finally {
			choosing = null;
		}
	}

	// Members.
	const removed = new SvelteSet<string>();
	const members = $derived(v ? v.members.filter((m) => !removed.has(m.id)) : []);
	// Forget hidden members once the server agrees (a removed member may rejoin later).
	$effect(() => {
		const ids = new Set(v?.members.map((m) => m.id));
		for (const id of removed) if (!ids.has(id)) removed.delete(id);
	});
	// Kept after the sheet closes, so its title does not change on the way out.
	let kickTarget = $state<{ id: string; name: string } | null>(null);
	let kickOpen = $state(false);
	let kicking = $state(false);

	async function kick() {
		const target = kickTarget;
		if (!target || kicking) return;
		kicking = true;
		try {
			await post(room.code, 'kick', { memberId: target.id });
			removed.add(target.id);
			kickOpen = false;
		} catch (e) {
			kickOpen = false;
			if (!(e instanceof ApiError && e.error === 'unauthorized')) {
				toast.show({ kind: 'note', text: `Couldn’t remove ${target.name}. Try again.` });
			}
		} finally {
			kicking = false;
		}
	}

	// Leaving and ending.
	let confirm = $state<'leave' | 'end'>('leave');
	let confirmOpen = $state(false);
	let exiting = $state(false);

	function ask(kind: 'leave' | 'end') {
		confirm = kind;
		confirmOpen = true;
	}

	async function exit() {
		const kind = confirm;
		if (exiting) return;
		exiting = true;
		try {
			await post(room.code, kind);
			// Leaving keeps the session, so the join page brings them back as themselves.
			room.depart(kind === 'leave' ? `/join/${room.code}` : '/');
		} catch (e) {
			exiting = false;
			confirmOpen = false;
			if (!(e instanceof ApiError && e.error === 'unauthorized')) {
				toast.show({
					kind: 'note',
					text: kind === 'leave' ? "Couldn’t leave. Try again." : "Couldn’t end the room. Try again."
				});
			}
		}
	}

	const spelled = (code: string) => code.split('').join(' ');
</script>

<svelte:head><title>Room · Qify</title></svelte:head>

<header class="hd"><h1>Room</h1></header>

{#if !v}
	<div class="card" aria-busy="true" aria-label="Loading">
		<Skeleton width="192px" height="192px" />
		<div class="sk-code"><Skeleton width="128px" height="34px" /></div>
	</div>
	<div class="lbl"><Skeleton width="72px" height="16px" /></div>
	{#each { length: 4 } as _, i (i)}
		<div class="member">
			<Skeleton width="36px" height="36px" />
			<Skeleton width="{40 - i * 5}%" height="14px" />
		</div>
	{/each}
{:else}
	{#if isHost && v.engineError}
		<div class="banner" role="alert" transition:slide={{ duration: motion(MOVE_MS) }}>
			<TriangleAlert size={18} strokeWidth={2} />
			{#if v.engineError === 'auth'}
				<a class="banner-link" href="/auth/login" data-sveltekit-reload>
					{BANNER.auth}<ChevronRight size={16} strokeWidth={2.25} />
				</a>
			{:else}
				<p>{BANNER[v.engineError]}</p>
			{/if}
		</div>
	{/if}

	<section class="card" aria-label="Join this room">
		<Qr value={joinUrl} size={168} label="QR code to join room {spelled(v.code)}" />
		<p class="code" aria-label="Room code {spelled(v.code)}">{v.code}</p>
		{#if isHost}
			<button class="device" onclick={openPicker}>
				<Speaker size={18} strokeWidth={2} />
				<span class="device-name" class:unset={!deviceName}>{deviceName ?? 'Choose a speaker'}</span>
				<ChevronRight size={18} strokeWidth={2} />
			</button>
		{:else if deviceName}
			<p class="device static">
				<Speaker size={18} strokeWidth={2} />
				<span class="device-name">{deviceName}</span>
			</p>
		{/if}
	</section>

	{#if isHost && v.status !== 'ended'}
		<div class="controls">
			{#if v.status === 'not_started'}
				<button class="btn btn-primary wide" disabled={!!busy} onclick={() => command('start')}>
					<Play size={18} strokeWidth={2.25} fill="currentColor" />Start
				</button>
			{:else}
				{#if v.status === 'paused'}
					<button class="btn btn-primary wide" disabled={!!busy} onclick={() => command('resume')}>
						<Play size={18} strokeWidth={2.25} fill="currentColor" />Resume
					</button>
				{:else}
					<button class="btn btn-secondary wide" disabled={!!busy} onclick={() => command('pause')}>
						<Pause size={18} strokeWidth={2.25} fill="currentColor" />Pause
					</button>
				{/if}
				<button class="btn btn-secondary wide" disabled={!!busy || !v.now} onclick={() => command('skip')}>
					<SkipForward size={18} strokeWidth={2.25} fill="currentColor" />Skip
				</button>
			{/if}
		</div>
	{/if}

	<h2 class="lbl">People <span class="count num">{members.length}</span></h2>
	<ul class="members">
		{#each members as m (m.id)}
			<li class="member" out:slide={{ duration: motion(MOVE_MS) }}>
				<Avatar id={m.id} name={m.name} size={36} />
				<span class="name">{m.name}</span>
				{#if m.id === v.me.id}<span class="you">You</span>{/if}
				{#if m.isHost}<span class="badge">Host</span>{/if}
				{#if isHost && !m.isHost}
					<button
						class="more"
						aria-label="Options for {m.name}"
						onclick={() => {
							kickTarget = { id: m.id, name: m.name };
							kickOpen = true;
						}}
					>
						<Ellipsis size={20} strokeWidth={2} />
					</button>
				{/if}
			</li>
		{/each}
	</ul>

	<div class="footer">
		{#if isHost}
			<button class="btn btn-secondary danger" onclick={() => ask('end')}>
				<Power size={18} strokeWidth={2.25} />End room
			</button>
		{:else}
			<button class="btn btn-secondary" onclick={() => ask('leave')}>
				<LogOut size={18} strokeWidth={2.25} />Leave room
			</button>
		{/if}
	</div>
{/if}

<Sheet open={pickerOpen} title="Play on" onclose={() => (pickerOpen = false)}>
	{#if devicesError === 'auth'}
		<div class="sheet-msg">
			<a class="btn btn-primary" href="/auth/login" data-sveltekit-reload>{BANNER.auth}</a>
		</div>
	{:else if devicesError}
		<div class="sheet-msg">
			<p>{devicesError === 'premium_required' ? BANNER.premium_required : 'Spotify isn’t responding.'}</p>
			<button class="btn btn-secondary" onclick={loadDevices}>
				<RefreshCw size={18} strokeWidth={2.25} />Try again
			</button>
		</div>
	{:else if devices === null}
		<div class="devices" aria-busy="true" aria-label="Loading">
			{#each { length: 3 } as _, i (i)}
				<div class="device-row"><Skeleton width="22px" height="22px" /><Skeleton width="{56 - i * 10}%" height="14px" /></div>
			{/each}
		</div>
	{:else if devices.length === 0}
		<div class="sheet-msg">
			<p>{BANNER.no_device}</p>
			<button class="btn btn-secondary" onclick={loadDevices}>
				<RefreshCw size={18} strokeWidth={2.25} />Refresh
			</button>
		</div>
	{:else}
		{#if chooseError}<p class="sheet-error" role="alert">{chooseError}</p>{/if}
		<ul class="devices">
			{#each devices as d (d.id)}
				{@const current = d.id === v?.device?.id}
				<li>
					<button class="device-row" class:current disabled={!!choosing} onclick={() => choose(d)}>
						<Speaker size={22} strokeWidth={2} />
						<span class="device-name">{d.name}</span>
						{#if choosing === d.id}
							<span class="spinner" aria-label="Switching"></span>
						{:else if current}
							<Check size={20} strokeWidth={2.5} aria-label="Playing here" />
						{/if}
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</Sheet>

<Sheet open={kickOpen} title="Remove {kickTarget?.name}?" onclose={() => (kickOpen = false)}>
	<div class="actions">
		<button class="btn btn-danger" disabled={kicking} onclick={kick}>Remove</button>
		<button class="btn btn-secondary" onclick={() => (kickOpen = false)}>Cancel</button>
	</div>
</Sheet>

<Sheet
	open={confirmOpen}
	title={confirm === 'end' ? 'End the room for everyone?' : 'Leave the room?'}
	onclose={() => (confirmOpen = false)}
>
	<div class="actions">
		<button class="btn btn-danger" disabled={exiting} onclick={exit}>
			{confirm === 'end' ? 'End room' : 'Leave'}
		</button>
		<button class="btn btn-secondary" disabled={exiting} onclick={() => (confirmOpen = false)}>Cancel</button>
	</div>
</Sheet>

<style>
	.hd {
		padding: 22px 16px 12px;
	}
	h1 {
		font-size: 24px;
		font-weight: 700;
		letter-spacing: -0.01em;
	}

	.banner {
		display: flex;
		align-items: center;
		gap: 10px;
		margin: 0 16px 12px;
		padding: 12px 14px;
		border-radius: 10px;
		background: var(--warn-tint);
		color: var(--warn-text);
		font-size: 14px;
		line-height: 19px;
	}
	.banner :global(svg) {
		flex: none;
	}
	.banner-link {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		min-height: 44px;
		margin: -12px 0;
		font-weight: 700;
	}

	.card {
		display: flex;
		flex-direction: column;
		align-items: center;
		margin: 0 16px;
		padding: 24px 16px 8px;
		border-radius: 14px;
		background: var(--surface);
	}
	.card[aria-busy='true'] {
		padding-bottom: 24px;
	}
	.sk-code {
		margin-top: 18px;
	}
	.code {
		margin-top: 14px;
		font-size: 34px;
		font-weight: 800;
		line-height: 40px;
		letter-spacing: 0.16em;
		/* Letter spacing trails the last letter; keep the code centered. */
		text-indent: 0.16em;
		font-variant-numeric: tabular-nums;
	}
	.device {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		max-width: 100%;
		min-height: 48px;
		margin-top: 6px;
		padding: 0 12px;
		border-radius: 24px;
		color: var(--text-2);
		font-size: 14px;
	}
	.device :global(svg) {
		flex: none;
	}
	button.device {
		color: var(--text);
	}
	button.device :global(svg:first-child) {
		color: var(--accent);
	}
	button.device:active {
		background: var(--press);
	}
	.device.static {
		padding-bottom: 8px;
	}
	.device-name {
		min-width: 0;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.device-name.unset {
		color: var(--accent);
		font-weight: 600;
	}

	.controls {
		display: flex;
		gap: 12px;
		margin: 16px 16px 0;
	}
	.wide {
		flex: 1;
		padding: 0 16px;
	}

	.lbl {
		display: flex;
		align-items: baseline;
		gap: 8px;
		padding: 24px 16px 4px;
		font-size: 17px;
		font-weight: 700;
	}
	.count {
		color: var(--text-2);
		font-size: 15px;
		font-weight: 500;
	}
	.members {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.member {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 56px;
		padding: 0 4px 0 16px;
	}
	.name {
		min-width: 0;
		font-size: 15px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.you {
		flex: none;
		color: var(--text-2);
		font-size: 13px;
	}
	.badge {
		flex: none;
		height: 22px;
		padding: 0 8px;
		border-radius: 11px;
		background: var(--accent-tint);
		color: var(--accent-tint-text);
		font-size: 12px;
		font-weight: 600;
		line-height: 22px;
	}
	.more {
		flex: none;
		width: 44px;
		height: 44px;
		margin-left: auto;
		display: grid;
		place-items: center;
		border-radius: 50%;
		color: var(--text-2);
	}
	.more:active {
		background: var(--press-strong);
	}

	.footer {
		display: flex;
		flex-direction: column;
		margin: 28px 16px 0;
	}
	.danger {
		color: var(--danger-text);
	}

	.actions {
		display: flex;
		flex-direction: column;
		gap: 10px;
		margin-top: 20px;
	}
	.sheet-msg {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 16px;
		padding: 16px 8px 4px;
		color: var(--text-2);
		font-size: 14px;
		text-align: center;
	}

	.sheet-error {
		margin-top: 12px;
		padding: 10px 12px;
		border-radius: 8px;
		background: var(--warn-tint);
		color: var(--warn-text);
		font-size: 14px;
		line-height: 19px;
	}
	.devices {
		margin: 12px 0 0;
		padding: 0;
		list-style: none;
	}
	.device-row {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 14px;
		min-height: 56px;
		padding: 0 12px;
		border-radius: 10px;
		font-size: 15px;
		text-align: left;
	}
	.device-row .device-name {
		flex: 1;
	}
	button.device-row:active {
		background: var(--press-strong);
	}
	button.device-row:disabled {
		cursor: default;
	}
	.device-row.current {
		color: var(--accent);
	}
	.spinner {
		flex: none;
		width: 18px;
		height: 18px;
		border-radius: 50%;
		border: 2px solid var(--hairline);
		border-top-color: var(--text);
		animation: spin 700ms linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>
