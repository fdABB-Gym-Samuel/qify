import { getApp } from '../../../../lib/server/app';
import { requireMember } from '../../../../lib/server/guard';

const PING_MS = 25_000;

export const GET = ({ params, locals, request }) => {
	const app = getApp();
	const { room, memberId } = requireMember(app, params.code, locals);
	const enc = new TextEncoder();
	let cleanup = () => {};

	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			let closed = false;
			const unsub = app.hub.subscribe(room.id, memberId, (v) => {
				controller.enqueue(enc.encode(`event: room\ndata: ${JSON.stringify(v)}\n\n`));
			});
			const ping = setInterval(() => {
				try {
					controller.enqueue(enc.encode(': ping\n\n'));
				} catch {
					cleanup();
				}
			}, PING_MS);
			cleanup = () => {
				if (closed) return;
				closed = true;
				clearInterval(ping);
				unsub();
				try {
					controller.close();
				} catch {
					// already closed
				}
			};
			request.signal.addEventListener('abort', cleanup);
			controller.enqueue(
				enc.encode(`event: room\ndata: ${JSON.stringify(app.hub.view(room.id, memberId))}\n\n`)
			);
		},
		cancel() {
			cleanup();
		}
	});

	return new Response(stream, {
		headers: {
			'Content-Type': 'text/event-stream',
			'Cache-Control': 'no-cache, no-transform',
			Connection: 'keep-alive',
			'X-Accel-Buffering': 'no'
		}
	});
};
