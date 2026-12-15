/** How long a toast stays up. */
export const TOAST_MS = 4_000;

export type Toast =
	| { id: number; kind: 'added'; songId: string; artUrl: string | null }
	| { id: number; kind: 'note'; text: string };

type ToastInput = { kind: 'added'; songId: string; artUrl: string | null } | { kind: 'note'; text: string };

let current = $state<Toast | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;
let seq = 0;

/**
 * One toast at a time: a new one replaces the old and restarts the 4 s. Only ever set from
 * event handlers in the browser, so the module-level state is never shared during SSR.
 */
export const toast = {
	get current(): Toast | null {
		return current;
	},
	show(t: ToastInput): void {
		clearTimeout(timer);
		const id = ++seq;
		current = { ...t, id };
		timer = setTimeout(() => toast.dismiss(id), TOAST_MS);
	},
	/** Hides the toast (only if it is still the one with `id`, when given). */
	dismiss(id?: number): void {
		if (id !== undefined && current?.id !== id) return;
		clearTimeout(timer);
		current = null;
	}
};
