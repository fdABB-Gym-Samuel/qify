/** What `post` throws: the server's `{ error }` code, or `network` / `unauthorized`. */
export class ApiError extends Error {
	constructor(public error: string) {
		super(error);
		this.name = 'ApiError';
	}
}

/**
 * Runs a room action (`POST /r/{code}/api/{action}`). Resolves with the JSON body, or
 * `undefined` for 204. Throws `ApiError` (which carries `{ error }`).
 */
export async function post(
	code: string,
	action: string,
	body: Record<string, unknown> = {}
): Promise<unknown> {
	let res: Response;
	try {
		res = await fetch(`/r/${code}/api/${action}`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body),
			redirect: 'manual'
		});
	} catch {
		throw new ApiError('network');
	}
	// The session is gone: a full load lets the server send us to the join page.
	if (res.type === 'opaqueredirect') {
		location.assign(`/r/${code}/queue`);
		throw new ApiError('unauthorized');
	}
	if (res.status === 204) return undefined;
	const data = await res.json().catch(() => null);
	if (!res.ok) throw new ApiError(typeof data?.error === 'string' ? data.error : 'network');
	return data;
}
