import { fileURLToPath } from 'node:url';
import { API_URL, backendImagePattern } from './src/lib/apiUrl.mjs';

if (!process.env.NEXT_PUBLIC_API_URL && process.env.NODE_ENV === 'production') {
  console.warn(`NEXT_PUBLIC_API_URL is not set; this build will call ${API_URL}.`);
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Pin the project root to this folder, so a stray lockfile higher up the disk is ignored.
  turbopack: { root: fileURLToPath(new URL('.', import.meta.url)) },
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
