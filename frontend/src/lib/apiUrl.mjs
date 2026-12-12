// The one place the frontend learns where the backend API lives.
// Set NEXT_PUBLIC_API_URL in frontend/.env.local (see .env.example). Next.js
// inlines NEXT_PUBLIC_ values at build time, so changing it needs a rebuild.

// localhost, like the frontend: the session cookie is only sent within one site,
// and localhost and 127.0.0.1 are different sites.
export const DEFAULT_API_URL = 'http://localhost:8000/api';

/** Normalise a configured API URL: trim it, drop trailing slashes, fall back to the dev default. */
export function resolveApiUrl(raw) {
  const value = (raw || '').trim().replace(/\/+$/, '');
  return value || DEFAULT_API_URL;
}

export const API_URL = resolveApiUrl(process.env.NEXT_PUBLIC_API_URL);

/** next/image remote pattern for files the backend serves (product images under /media/). */
export function backendImagePattern(apiUrl = API_URL) {
  const url = new URL(apiUrl);
  return {
    protocol: url.protocol.replace(':', ''),
    hostname: url.hostname,
    ...(url.port ? { port: url.port } : {}),
    pathname: '/media/**',
  };
}
