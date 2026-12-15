export type Fetch = typeof fetch;

export type SpotifyReason =
	| 'auth'
	| 'premium_required'
	| 'no_device'
	| 'rate_limited'
	| 'network'
	| 'http';

export class SpotifyError extends Error {
	status: number;
	retryAfterMs?: number;
	reason?: SpotifyReason;
	constructor(message: string, status: number, reason?: SpotifyReason, retryAfterMs?: number) {
		super(message);
		this.name = 'SpotifyError';
		this.status = status;
		this.reason = reason;
		this.retryAfterMs = retryAfterMs;
	}
}

/** Performs a request and maps failures to SpotifyError. Returns the (ok) response. */
export async function request(f: Fetch, url: string, init?: RequestInit): Promise<Response> {
	let res: Response;
	try {
		res = await f(url, init);
	} catch (e) {
		throw new SpotifyError(`network error: ${(e as Error).message}`, 0, 'network');
	}
	if (res.ok) return res;
	let apiReason: string | undefined;
	try {
		const body = await res.json();
		apiReason = body?.error?.reason;
	} catch {
		// non-JSON error body
	}
	if (res.status === 401) throw new SpotifyError('unauthorized', 401, 'auth');
	if (res.status === 403 && apiReason === 'PREMIUM_REQUIRED')
		throw new SpotifyError('premium required', 403, 'premium_required');
	if (res.status === 404 && apiReason === 'NO_ACTIVE_DEVICE')
		throw new SpotifyError('no active device', 404, 'no_device');
	if (res.status === 429) {
		const secs = Number(res.headers.get('Retry-After'));
		throw new SpotifyError(
			'rate limited',
			429,
			'rate_limited',
			Number.isFinite(secs) ? secs * 1000 : undefined
		);
	}
	throw new SpotifyError(`spotify ${res.status}`, res.status, 'http');
}

export async function json<T>(f: Fetch, url: string, init?: RequestInit): Promise<T> {
	return (await request(f, url, init)).json() as Promise<T>;
}
