<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Disc3 from '@lucide/svelte/icons/disc-3';

	const CODE_LENGTH = 4;

	let code = $state('');
	const ready = $derived(code.length === CODE_LENGTH);

	const notice = $derived(
		page.url.searchParams.get('error') === 'auth'
			? 'Spotify sign-in didn’t work. Try again.'
			: page.url.searchParams.has('gone')
				? 'That room isn’t open.'
				: null
	);

	function oninput(e: Event & { currentTarget: HTMLInputElement }) {
		code = e.currentTarget.value
			.toUpperCase()
			.replace(/[^A-Z0-9]/g, '')
			.slice(0, CODE_LENGTH);
		e.currentTarget.value = code;
	}

	function onsubmit(e: SubmitEvent) {
		e.preventDefault();
		if (ready) goto(`/join/${code}`);
	}
</script>

<svelte:head><title>Qify</title></svelte:head>

<div class="landing">
	<div class="brand">
		<span class="mark"><Disc3 size={30} strokeWidth={2} /></span>
		<h1>Qify</h1>
	</div>

	{#if notice}<p class="notice" role="status">{notice}</p>{/if}

	<form {onsubmit}>
		<input
			value={code}
			{oninput}
			aria-label="Room code"
			placeholder="Room code"
			autocomplete="off"
			autocapitalize="characters"
			autocorrect="off"
			spellcheck="false"
			enterkeyhint="go"
			maxlength={CODE_LENGTH}
		/>
		<button class="btn btn-primary" disabled={!ready}>Join</button>
	</form>

	<div class="host">
		<a class="btn btn-secondary" href="/auth/login" data-sveltekit-reload>Host a room</a>
	</div>
</div>

<style>
	.landing {
		min-height: 100dvh;
		max-width: 420px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		padding: calc(var(--safe-top) + 18vh) 24px calc(var(--safe-bottom) + 32px);
	}
	.brand {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 12px;
	}
	.mark {
		width: 48px;
		height: 48px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--accent);
		color: var(--on-accent);
	}
	h1 {
		font-size: 40px;
		font-weight: 800;
		letter-spacing: -0.03em;
	}
	.notice {
		margin-top: 28px;
		padding: 12px 16px;
		border-radius: 10px;
		background: var(--surface);
		color: var(--text-2);
		font-size: 14px;
		text-align: center;
	}
	form {
		display: flex;
		flex-direction: column;
		gap: 12px;
		margin-top: 40px;
	}
	input {
		height: 60px;
		width: 100%;
		border: 0;
		border-radius: 10px;
		background: var(--surface);
		color: var(--text);
		box-shadow: inset 0 0 0 1px transparent;
		font-size: 26px;
		font-weight: 700;
		letter-spacing: 0.3em;
		text-align: center;
		text-indent: 0.3em;
		font-variant-numeric: tabular-nums;
		transition: box-shadow 120ms;
	}
	input::placeholder {
		color: #8a8a8a;
		font-size: 16px;
		font-weight: 500;
		letter-spacing: 0;
		text-indent: 0;
	}
	input:focus {
		outline: none;
		box-shadow: inset 0 0 0 2px var(--accent);
	}
	.host {
		margin-top: auto;
		padding-top: 48px;
		display: flex;
		flex-direction: column;
	}
</style>
