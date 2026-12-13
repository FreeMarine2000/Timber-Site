import { fileURLToPath } from 'node:url';
import { BACKEND_ORIGIN, backendImagePattern, backendRewrites } from './src/lib/apiUrl.mjs';

// Rewrites are fixed when the app is built, so BACKEND_ORIGIN must be set for
// the build (on Vercel: a project environment variable; changing it needs a
// redeploy). A Vercel build without it would forward to localhost: refuse.
if (!process.env.BACKEND_ORIGIN?.trim()) {
  if (process.env.VERCEL) {
    throw new Error('Set BACKEND_ORIGIN (e.g. https://your-api.onrender.com) in the Vercel project settings.');
  }
  if (process.env.NODE_ENV === 'production') {
    console.warn(`BACKEND_ORIGIN is not set; this build forwards /api to ${BACKEND_ORIGIN}.`);
  }
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Pin the project root to this folder, so a stray lockfile higher up the disk is ignored.
  turbopack: { root: fileURLToPath(new URL('.', import.meta.url)) },
  // Django's URLs end in a slash; don't let Next redirect it away.
  skipTrailingSlashRedirect: true,
  // The browser calls /api/... here; Next forwards it to the backend.
  async rewrites() {
    return backendRewrites();
  },
  experimental: {
    // `next start` gives up on the backend after 30 s by default. A sleeping
    // free-tier backend takes about a minute to wake; Vercel allows 120 s.
    proxyTimeout: 120_000,
  },
  images: {
    remotePatterns: [
      backendImagePattern(),
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
    ],
  },
};

export default nextConfig;
