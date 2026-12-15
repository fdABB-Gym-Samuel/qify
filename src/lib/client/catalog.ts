import { browser } from '$app/env';
import { ApiError } from './api';

export type CatalogKind = 'search' | 'artist' | 'album';

const MAX_ENTRIES = 60;
/** Recent responses, so Back to a page renders at once (and scroll can be restored). */
const cache = new Map<string, unknown>();

const urlFor = (kind: CatalogKind, params: Record<string, string>) =>
	`/api/catalog/${kind}?${new URLSearchParams(params)}`;

/** A cached response, if there is one. */
export function peekCatalog<T>(kind: CatalogKind, params: Record<string, string>): T | undefined {
	return cache.get(urlFor(kind, params)) as T | undefined;
}

/**
 * `GET /api/catalog/{kind}`. Throws `ApiError` (`network`, `invalid`, `rate_limited`, …);
 * an abort is rethrown as is.
 */
export async function getCatalog<T>(
	f: typeof fetch,
	kind: CatalogKind,
	params: Record<string, string>,
	signal?: AbortSignal
): Promise<T> {
	const url = urlFor(kind, params);
	if (cache.has(url)) return cache.get(url) as T;
	let res: Response;
	try {
		res = await f(url, { signal });
	} catch (e) {
		if (signal?.aborted) throw e;
		throw new ApiError('network');
	}
	const data = await res.json().catch(() => null);
	if (!res.ok || data === null) {
		throw new ApiError(typeof data?.error === 'string' ? data.error : 'network');
	}
	cache.delete(url);
	cache.set(url, data);
	if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!);
	return data as T;
}

/**
 * For a page's `load`: the cached response, else a promise of it. On the server it stays
 * pending, so the page renders its skeleton and the browser does the fetch.
 */
export function loadCatalogPage<T>(f: typeof fetch, kind: 'artist' | 'album', id: string): T | Promise<T> {
	const hit = peekCatalog<T>(kind, { id });
	if (hit) return hit;
	if (!browser) return new Promise<T>(() => {});
	const p = getCatalog<T>(f, kind, { id });
	// The page shows the error; this only stops an "unhandled rejection" if it has gone.
	p.catch(() => {});
	return p;
}
