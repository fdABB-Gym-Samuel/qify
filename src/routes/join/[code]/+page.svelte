<script lang="ts">
	import { enhance } from '$app/forms';
	import { untrack } from 'svelte';

	let { data, form } = $props();

	const MAX_NAME = 24;

	let name = $state(untrack(() => form?.name ?? ''));
	let submitting = $state(false);
	const ready = $derived(name.trim().length > 0 && !submitting);
	// The server's message stays until they change the name, and is hidden while a new try is in
	// flight (until its result replaces `form`).
	let edited = $state(false);
	const error = $derived(edited || submitting ? null : (form?.error ?? null));
</script>

<svelte:head><title>Join {data.code} · Qify</title></svelte:head>

<div class="join">
	<p class="kicker">Join room</p>
	<p class="code" aria-label="Room code {data.code.split('').join(' ')}">{data.code}</p>

	<form
		method="POST"
		use:enhance={() => {
			submitting = true;
			edited = false;
			return async ({ update }) => {
				await update({ reset: false });
				submitting = false;
			};
		}}
	>
		<input
			name="name"
			bind:value={name}
			oninput={() => (edited = true)}
			maxlength={MAX_NAME}
			aria-label="Your name"
			aria-invalid={error ? 'true' : undefined}
			aria-describedby={error ? 'name-error' : undefined}
			placeholder="Your name"
			autocomplete="nickname"
			autocapitalize="words"
			enterkeyhint="go"
			class:invalid={!!error}
		/>
		{#if error}<p class="error" id="name-error" role="alert">{error}</p>{/if}
		<button class="btn btn-primary" disabled={!ready}>{submitting ? 'Joining…' : 'Join'}</button>
	</form>
</div>

<style>
	.join {
		min-height: 100dvh;
		max-width: 420px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		padding: calc(var(--safe-top) + 16vh) 24px calc(var(--safe-bottom) + 32px);
	}
	.kicker {
		color: var(--text-2);
		font-size: 15px;
		font-weight: 600;
		text-align: center;
	}
	.code {
		margin-top: 6px;
		font-size: 48px;
		font-weight: 800;
		line-height: 56px;
		letter-spacing: 0.16em;
		text-indent: 0.16em;
		text-align: center;
		font-variant-numeric: tabular-nums;
	}
	form {
		display: flex;
		flex-direction: column;
		gap: 12px;
		margin-top: 40px;
	}
	input {
		height: 56px;
		width: 100%;
		padding: 0 16px;
		border: 0;
		border-radius: 10px;
		background: var(--surface);
		color: var(--text);
		box-shadow: inset 0 0 0 1px transparent;
		font-size: 18px;
		font-weight: 600;
		text-align: center;
		transition: box-shadow 120ms;
	}
	input::placeholder {
		color: var(--text-3);
		font-weight: 500;
	}
	input:focus {
		outline: none;
		box-shadow: inset 0 0 0 2px var(--accent);
	}
	input.invalid {
		box-shadow: inset 0 0 0 2px var(--danger-text);
	}
	.error {
		margin-top: -4px;
		color: var(--danger-text);
		font-size: 13px;
		text-align: center;
	}
</style>
