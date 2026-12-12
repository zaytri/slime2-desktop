import { useLoaderData } from '@tanstack/react-router';
import { nanoid } from 'nanoid';
import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { z } from 'zod/mini';
import { WEBSOCKET_BASE_URL } from '../helpers/serverUrl';
import logZodError from '../helpers/zodError';

const WebSocketEvent = z.object({
	widgetId: z.string(),
	type: z.string(),
	data: z.record(z.string(), z.json()),
});

const ResponseEventData = z.object({
	type: z.string(),
	request_id: z.string(),
	response: z.unknown(),
});
type ResponseEventData = z.infer<typeof ResponseEventData>;

const REQUEST_ATTEMPTS = 6;
const REQUEST_TIMEOUT_MS = 10 * 1000;

/** The request failed because of the connection, not because of the response. */
class TransportError extends Error {}

export default function useSlime2Websocket(
	scriptsLoadedRef: RefObject<Promise<void>>,
) {
	const websocketRef = useRef<WebSocket>(null);
	const requestMapRef = useRef(
		new Map<string, [(value: any) => void, (reason?: any) => void]>(),
	);
	// requests made while disconnected, sent as soon as the socket opens
	const openWaitersRef = useRef(new Set<() => void>());
	const devLogEventsRef = useRef(false);
	const reconnectTimerRef = useRef<number>(null);
	const connectAttemptRef = useRef(0);

	const { widgetId } = useLoaderData({ from: '/$' });
	globalThis.slime2.widgetId = widgetId;

	const connect = useCallback(() => {
		if (websocketRef.current?.readyState === WebSocket.OPEN) {
			// websocket already open
			return;
		}

		const websocket = new WebSocket(WEBSOCKET_BASE_URL);
		websocketRef.current = websocket;

		// send registration message to slime2 upon open connection
		websocket.onopen = () => {
			connectAttemptRef.current = 0;
			console.info('Connected to Slime2!');

			// Slime2 sends the initial events once registered, so wait until the
			// widget scripts have loaded and added their listeners
			scriptsLoadedRef.current.then(() => {
				if (websocket.readyState !== WebSocket.OPEN) return;

				websocket.send(
					JSON.stringify({
						type: 'register',
						data: {
							id: widgetId,
							channels: [],
						},
					}),
				);
			});

			openWaitersRef.current.forEach(send => send());
			openWaitersRef.current.clear();
		};

		// listen to websocket messages from slime2 to widget
		websocket.onmessage = async (messageEvent: MessageEvent<any>) => {
			try {
				const { widgetId, type, data } = WebSocketEvent.parse(
					JSON.parse(messageEvent.data),
				);

				if (type === 'widget-response') {
					// resolve the request promise from the widget
					try {
						const { request_id, response } = ResponseEventData.parse(data);

						// find and resolve the related promise
						const resolveReject = requestMapRef.current.get(request_id);
						if (!resolveReject) return;

						const [resolve, reject] = resolveReject;

						if (response instanceof Object && 'error' in response) {
							reject(response.error);
						} else {
							resolve(response);
						}
					} catch (error) {
						logZodError(error);
					}
				} else if (type === 'widget-core-change') {
					location.reload();
				} else if (type === 'log-events') {
					devLogEventsRef.current = !!data?.logEvents;
				} else {
					const newType = `slime2:${type}`;
					const newData = { widget_id: widgetId, ...data };

					if (devLogEventsRef.current) {
						console.info(
							`%c${newType}`,
							[
								['display', 'block'],
								['padding', '2px 8px'],
								['border-radius', '4px'],
								['background-color', '#d8fa99'],
								['color', '#0d542b'],
								['font-weight', 'bold'],
								['font-size', '14px'],
								['border', '2px solid #0d542b'],
							]
								.map(([property, value]) => `${property}: ${value};`)
								.join(' '),
							'event.detail:',
							newData,
						);
					}

					// for any other type, create events for the widget to listen to
					const customEvent = new CustomEvent(newType, { detail: newData });
					dispatchEvent(customEvent);
				}
			} catch (error) {
				console.error('Websocket Message Error');
				logZodError(error);
			}
		};

		websocket.onerror = () => {
			websocket.close();
		};

		websocket.onclose = () => {
			// responses to in-flight requests can't arrive anymore, fail them so
			// they get retried on the next connection
			requestMapRef.current.forEach(([, reject]) =>
				reject(new TransportError('Websocket closed')),
			);

			reconnect();
		};
	}, [widgetId, scriptsLoadedRef]);

	const reconnect = useCallback(() => {
		if (reconnectTimerRef.current !== null) {
			// websocket already reconnecting
			return;
		}

		// exponential delay, up to 30 seconds
		const baseDelay = Math.min(500 * 2 ** connectAttemptRef.current, 30 * 1000);

		// deviate delay from -500 to 500 milliseconds
		const deviation = Math.random() * 1000 - 500;

		const reconnectDelay = Math.max(0, Math.floor(baseDelay + deviation));

		connectAttemptRef.current += 1;
		console.info(
			'Disconnected from Slime2! Reconnect attempt:',
			connectAttemptRef.current,
			'Reconnecting in',
			reconnectDelay,
			'milliseconds.',
		);

		reconnectTimerRef.current = setTimeout(() => {
			connect();
			reconnectTimerRef.current = null;
		}, reconnectDelay);
	}, [connect]);

	// One attempt: resolves with the response, rejects with the response's error,
	// or with a TransportError if the connection fails or nothing arrives in time.
	const sendRequest = useCallback(
		(requestType: string, payload: Record<string, unknown>) =>
			new Promise<unknown>((resolve, reject) => {
				const requestId = `${requestType}_${nanoid()}_${Date.now()}`;

				const send = () =>
					websocketRef.current?.send(
						JSON.stringify({
							type: 'request',
							data: {
								widget_id: widgetId,
								request_id: requestId,
								request_type: requestType,
								payload,
							},
						}),
					);

				// every outcome (response, error, close, timeout) cleans up the same way
				const settle =
					(finish: (value?: unknown) => void) =>
					(value?: unknown): void => {
						clearTimeout(timer);
						requestMapRef.current.delete(requestId);
						openWaitersRef.current.delete(send);
						finish(value);
					};
				const rejectRequest = settle(reject);
				const timer = setTimeout(
					() => rejectRequest(new TransportError('Request timed out')),
					REQUEST_TIMEOUT_MS,
				);

				requestMapRef.current.set(requestId, [settle(resolve), rejectRequest]);

				if (websocketRef.current?.readyState === WebSocket.OPEN) send();
				else openWaitersRef.current.add(send);
			}),
		[widgetId],
	);

	useEffect(() => {
		// allow widget to make requests to slime2 using the slime2 var
		globalThis.slime2.request = async (
			requestType_or_legacyAccountId: string,
			payload_or_legacyRequestType?: string | Record<string, unknown>,
			legacyPayload?: Record<string, unknown>,
		) => {
			const [requestType, payload] =
				typeof payload_or_legacyRequestType === 'string'
					? [
							payload_or_legacyRequestType ?? '',
							{
								account_id: requestType_or_legacyAccountId,
								...(legacyPayload ?? {}),
							},
						]
					: [
							requestType_or_legacyAccountId,
							payload_or_legacyRequestType ?? {},
						];

			for (let attempt = 0; attempt < REQUEST_ATTEMPTS; attempt++) {
				try {
					return await sendRequest(requestType, payload);
				} catch (error) {
					// errors from the response itself go back to the widget
					if (!(error instanceof TransportError)) throw error;
					console.warn('Slime2 request failed, retrying:', error.message);
				}

				await new Promise(resolve =>
					setTimeout(resolve, Math.min(1000 * 2 ** attempt, 15 * 1000)),
				);
			}

			return null;
		};

		connect();

		return () => {
			clearTimeout(reconnectTimerRef.current ?? undefined);

			websocketRef.current?.close(3000, 'Component Unmounted');
			globalThis.slime2.request = async () => null;
		};
	}, [connect, sendRequest]);
}
