import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BACKEND_ORIGIN, backendImagePattern, backendRewrites, resolveBackendOrigin,
} from '@/lib/apiUrl.mjs';

describe('resolveBackendOrigin', () => {
  it('falls back to the local backend when unset or blank', () => {
    expect(resolveBackendOrigin(undefined)).toBe(DEFAULT_BACKEND_ORIGIN);
    expect(resolveBackendOrigin('   ')).toBe(DEFAULT_BACKEND_ORIGIN);
  });

  it('trims spaces, trailing slashes and a pasted /api', () => {
    expect(resolveBackendOrigin(' https://timber.onrender.com/ ')).toBe('https://timber.onrender.com');
    expect(resolveBackendOrigin('https://timber.onrender.com/api/')).toBe('https://timber.onrender.com');
  });
});

describe('backendRewrites', () => {
  it('forwards /api and /media to the backend, keeping a trailing slash', () => {
    expect(backendRewrites('https://timber.onrender.com')).toEqual([
      { source: '/api/:path*/', destination: 'https://timber.onrender.com/api/:path*/' },
      { source: '/api/:path*', destination: 'https://timber.onrender.com/api/:path*' },
      { source: '/media/:path*/', destination: 'https://timber.onrender.com/media/:path*/' },
      { source: '/media/:path*', destination: 'https://timber.onrender.com/media/:path*' },
    ]);
  });
});

describe('backendImagePattern', () => {
  it('allows media from the backend host, keeping a port when present', () => {
    expect(backendImagePattern('http://127.0.0.1:8000')).toEqual({
      protocol: 'http', hostname: '127.0.0.1', port: '8000', pathname: '/media/**',
    });
    expect(backendImagePattern('https://api.example.com')).toEqual({
      protocol: 'https', hostname: 'api.example.com', pathname: '/media/**',
    });
  });
});
