import { prefersReducedMotion } from 'svelte/motion';

/**
 * A Svelte transition or animation length in ms, or 0 when the user asks for reduced motion.
 * (theme.css stops CSS animations then, but Svelte's transitions run in JS and need this.)
 * Read it in markup or a `$derived`, so it follows the setting if it changes.
 */
export function motion(ms: number): number {
	return prefersReducedMotion.current ? 0 : ms;
}

/** Toasts, reorders and other small moves. */
export const MOVE_MS = 200;
/** Things leaving, a touch quicker than they came. */
export const LEAVE_MS = 160;
