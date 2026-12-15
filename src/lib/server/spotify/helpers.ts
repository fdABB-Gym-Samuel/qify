import type { Fetch } from './http';

export interface Call {
	url: string;
	method: string;
	headers: Record<string, string>;
	body?: string;
}
export type Responder = (c: Call) => Response | Promise<Response>;

export function fakeFetch(respond: Responder): { fetch: Fetch; calls: Call[] } {
	const calls: Call[] = [];
	const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
		const c: Call = {
			url: String(url),
			method: init?.method ?? 'GET',
			headers: (init?.headers ?? {}) as Record<string, string>,
			body: init?.body as string | undefined
		};
		calls.push(c);
		return respond(c);
	}) as Fetch;
	return { fetch, calls };
}

export const j = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify(body), { status, headers });
