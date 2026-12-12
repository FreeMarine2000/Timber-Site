import { describe, expect, it } from 'vitest';
import { DEFAULT_API_URL, backendImagePattern, resolveApiUrl } from '@/lib/apiUrl.mjs';

describe('resolveApiUrl', () => {
  it('falls back to the local backend when unset or blank', () => {
    expect(resolveApiUrl(undefined)).toBe(DEFAULT_API_URL);
    expect(resolveApiUrl('   ')).toBe(DEFAULT_API_URL);
  });

  it('trims spaces and trailing slashes', () => {
    expect(resolveApiUrl(' https://api.example.com/api/ ')).toBe('https://api.example.com/api');
  });
});

describe('backendImagePattern', () => {
  it('allows media from the API host, keeping a port when present', () => {
    expect(backendImagePattern('http://127.0.0.1:8000/api')).toEqual({
      protocol: 'http', hostname: '127.0.0.1', port: '8000', pathname: '/media/**',
    });
    expect(backendImagePattern('https://api.example.com/api')).toEqual({
      protocol: 'https', hostname: 'api.example.com', pathname: '/media/**',
    });
  });
});
