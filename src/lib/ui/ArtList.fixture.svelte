<script lang="ts">
	// Test fixture: Art inside a keyed list, like the queue rows.
	import Art from './Art.svelte';

	let { songs }: { songs: { id: string; artUrl: string | null }[] } = $props();
</script>

{#each songs as s (s.id)}
	<Art src={s.artUrl} />
{/each}
