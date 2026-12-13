// Where the backend lives, and how the browser reaches it.
//
// The browser never calls the backend directly: it calls /api/... on the
// frontend's own origin, and Next.js forwards those requests to the backend
// (see `rewrites` in next.config.mjs). So the sign-in cookie belongs to the
// frontend's host and is a first-party cookie, even when the backend runs on a
// different site (e.g. *.onrender.com behind *.vercel.app). Browsers that block
// third-party cookies (Safari, private windows) then keep you signed in.

/** Path the browser uses for every API call. */
export const API_BASE_PATH = '/api';

export const DEFAULT_BACKEND_ORIGIN = 'http://localhost:8000';

/**
 * Normalise BACKEND_ORIGIN: trim it, drop trailing slashes and a trailing /api
 * (a pasted API URL), fall back to the local backend.
 */
export function resolveBackendOrigin(raw) {
  const value = (raw || '').trim().replace(/\/+$/, '').replace(/\/api$/, '');
  return value || DEFAULT_BACKEND_ORIGIN;
}

/**
 * The backend's origin, for server-side code only (next.config.mjs, and any
 * server component or route handler that calls the API). BACKEND_ORIGIN is not
 * a NEXT_PUBLIC_ variable, so it never reaches the browser bundle.
 */
export const BACKEND_ORIGIN = resolveBackendOrigin(process.env.BACKEND_ORIGIN);

/**
 * Base URL for API calls: relative in the browser (through the proxy), the
 * backend itself on the server, where a relative URL means nothing.
 */
export function apiBaseUrl() {
  return typeof window === 'undefined' ? `${BACKEND_ORIGIN}${API_BASE_PATH}` : API_BASE_PATH;
}

/**
 * Next.js rewrites sending /api and /media to the backend. Django's URLs end in
 * a slash, so the slash is kept: the first rule matches paths that have one
 * (next.config sets skipTrailingSlashRedirect so Next does not strip it).
 */
export function backendRewrites(origin = BACKEND_ORIGIN) {
  return ['api', 'media'].flatMap((prefix) => [
    { source: `/${prefix}/:path*/`, destination: `${origin}/${prefix}/:path*/` },
    { source: `/${prefix}/:path*`, destination: `${origin}/${prefix}/:path*` },
  ]);
}

/** next/image remote pattern for files the backend serves (product images under /media/). */
export function backendImagePattern(origin = BACKEND_ORIGIN) {
  const url = new URL(origin);
  return {
    protocol: url.protocol.replace(':', ''),
    hostname: url.hostname,
    ...(url.port ? { port: url.port } : {}),
    pathname: '/media/**',
  };
}
