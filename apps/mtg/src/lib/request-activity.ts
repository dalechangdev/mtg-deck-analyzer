/**
 * Counts the browser's in-flight requests to this app, for the bar under the header.
 *
 * It wraps `window.fetch` once (from `src/instrumentation-client.ts`, before
 * hydration) rather than asking each call site to report in: the router, server
 * actions and every component's API call all go through fetch, so a new one is
 * covered without knowing this file exists.
 */
type Listener = () => void;

let inFlight = 0;
const listeners = new Set<Listener>();

function change(delta: number) {
  const wasActive = inFlight > 0;
  inFlight += delta;
  if (inFlight > 0 === wasActive) return;
  // Deferred because the router may start a fetch while React is rendering, and
  // updating another component at that moment is an error.
  queueMicrotask(() => listeners.forEach((listener) => listener()));
}

export function subscribeToActivity(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const isActive = () => inFlight > 0;

/** Requests the user is waiting on: same-origin, and neither a prefetch nor dev tooling. */
export function isForeground(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  origin: string,
) {
  const request = input instanceof Request ? input : null;
  const url = new URL(request ? request.url : String(input), origin);
  if (url.origin !== origin || url.pathname.startsWith("/__nextjs")) return false;

  const headers = new Headers(init?.headers ?? request?.headers);
  return !headers.has("next-router-prefetch") && !headers.has("next-router-segment-prefetch");
}

export function trackFetch(original: typeof fetch, origin: string): typeof fetch {
  return async (input, init) => {
    let foreground = false;
    try {
      foreground = isForeground(input, init, origin);
    } catch {
      // Malformed input: let the real fetch produce the error.
    }
    if (!foreground) return original(input, init);

    change(1);
    try {
      const response = await original(input, init);
      // Page navigations and price searches stream, so the headers arrive long
      // before the work is finished. Hold the count until the body ends.
      void drain(response).finally(() => change(-1));
      return response;
    } catch (error) {
      change(-1);
      throw error;
    }
  };
}

async function drain(response: Response) {
  try {
    await response.clone().body?.pipeTo(new WritableStream());
  } catch {
    // Aborted or dropped mid-body; the caller's own copy reports it.
  }
}
