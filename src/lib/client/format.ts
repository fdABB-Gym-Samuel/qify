/** Track length or position: "9:53", or "1:02:03" past an hour. Partial seconds are dropped. */
export function formatDuration(ms: number): string {
	const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
	const h = Math.floor(total / 3600);
	const m = Math.floor((total % 3600) / 60);
	const s = String(total % 60).padStart(2, '0');
	return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** Time until a song plays: "next" under a minute, else "~X min" rounded up. */
export function formatEta(ms: number): string {
	if (!(ms >= 60_000)) return 'next';
	return `~${Math.ceil(ms / 60_000)} min`;
}
