import { createClient } from '@aws-amplifygen3/backend-client-js';

type BackendClient = ReturnType<typeof createClient>;

let cachedClient: BackendClient | null = null;
let cachedConfigured: boolean | null = null;

// Snapshot an app-owned marker at module load, before Amplify runs. The
// SDK stores its own session in a cookie (cookie mode on same-host, any
// port) or in localStorage (token mode on another host), and either can be
// cleared by the SDK before any React code sees it. This marker stays put
// until we remove it explicitly in `markSignedOut()`, so if it was present
// at mount but `getSession()` returns null, the server rejected the JWT.
const SESSION_MARKER_KEY = 'quota.v1.sessionMarker';
const hadSessionMarkerAtMount: boolean = (() => {
  if (typeof window === 'undefined') return false;
  try { return window.localStorage.getItem(SESSION_MARKER_KEY) === '1'; } catch { /* storage disabled */ }
  return false;
})();

export function sessionWasCached(): boolean {
  return hadSessionMarkerAtMount;
}

/** Called whenever the app observes a live session (initial probe, sign-in
 *  or sign-up). Guest mode never writes the marker. */
export function markSignedIn(): void {
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(SESSION_MARKER_KEY, '1'); } catch { /* ignore */ }
}

/** Called after a manual sign-out so the next reload does not show a
 *  spurious "Your session ended" line. */
export function markSignedOut(): void {
  if (typeof window === 'undefined') return;
  try { window.localStorage.removeItem(SESSION_MARKER_KEY); } catch { /* ignore */ }
}

/** Returns true when an Amplify Gen 3 backend is reachable from this build.
 *  Caches the result after the first call: we try `createClient` once (which
 *  validates URL and key shape) and keep the client. A failure logs one
 *  console.warn and leaves sign-in disabled, so guest mode keeps working. */
export function backendConfigured(): boolean {
  if (cachedConfigured !== null) return cachedConfigured;
  const url = import.meta.env.AMPLIFY_BACKEND_URL;
  const key = import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
  if (!url || !key) {
    cachedConfigured = false;
    return false;
  }
  try {
    cachedClient = createClient(url, key);
    cachedConfigured = true;
  } catch (err) {
    console.warn(
      '[quota] Amplify backend is not configured; sign-in disabled.',
      err instanceof Error ? err.message : String(err),
    );
    cachedConfigured = false;
  }
  return cachedConfigured;
}

/** One client per page. Callers must check `backendConfigured()` first; this
 *  throws if the backend is not available so a mistaken call becomes obvious
 *  in a test instead of silently hitting a null client. */
export function backend(): BackendClient {
  if (!backendConfigured() || !cachedClient) {
    throw new Error('backend() called without backendConfigured() === true.');
  }
  return cachedClient;
}

export type Session = {
  user: { id: string; email?: string; name?: string };
};
