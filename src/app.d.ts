// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			member: { roomId: string; memberId: string } | null;
		}
		// interface PageData {}
		interface PageState {
			/** Full-screen lyrics are open (a history entry, so Back closes them). */
			lyrics?: boolean;
		}
		// interface Platform {}
	}
}

export {};
