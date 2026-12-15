<script lang="ts">
	import { enhance } from '$app/forms';

	let { data, form } = $props();
</script>

<h1>Join room {data.code}</h1>
<form method="POST" use:enhance>
	<label>
		Your name
		<input name="name" maxlength="24" required value={form?.name ?? ''} autocomplete="nickname" />
	</label>
	{#if form?.error}<p role="alert">{form.error}</p>{/if}
	<button>Join</button>
</form>
