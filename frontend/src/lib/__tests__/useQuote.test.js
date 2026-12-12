import { describe, expect, it } from 'vitest';
import { quoteState, quotedLineLabel } from '@/lib/useQuote';

const old = { key: 'cart-a', quote: { items: [{ line_total: { amount: '10.00', currency: 'USD' } }] } };
const noFailure = { key: '', attempt: -1, error: '', rateLimited: false };
const format = (m) => `${m.currency} ${m.amount}`;

describe('quoteState', () => {
  it('is ready only for the items that were priced', () => {
    expect(quoteState('cart-a', old, noFailure, 0).status).toBe('ready');
    const changed = quoteState('cart-b', old, noFailure, 0);
    expect(changed.status).toBe('loading');
    expect(changed.quote).toBeNull();
    expect(changed.lastQuote).toBe(old.quote); // shown dimmed while updating
  });

  it('never shows an older price after a hard error', () => {
    const failed = quoteState('cart-b', old, { key: 'cart-b', attempt: 0, error: 'Server down', rateLimited: false }, 0);
    expect(failed).toMatchObject({ status: 'error', quote: null, lastQuote: null, error: 'Server down' });
    expect(quotedLineLabel(failed, failed.lastQuote?.items?.[0], format)).toBe('Unavailable');
  });

  it('keeps the last price while waiting out a rate limit', () => {
    const limited = quoteState('cart-b', old, { key: 'cart-b', attempt: 0, error: 'Too often', rateLimited: true }, 0);
    expect(limited.status).toBe('loading');
    expect(limited.lastQuote).toBe(old.quote);
  });

  it('a retry clears the previous failure', () => {
    const retrying = quoteState('cart-b', old, { key: 'cart-b', attempt: 0, error: 'Server down', rateLimited: false }, 1);
    expect(retrying.status).toBe('loading');
  });
});
