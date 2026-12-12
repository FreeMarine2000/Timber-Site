'use client';

import { useEffect, useState } from 'react';
import { apiErrorMessage, quoteOrder } from '@/lib/api';

/**
 * Ask the server to price `items` in `currency`, `delay` ms after they stop changing.
 *
 * The server is the only place prices are worked out: callers show `quote` as
 * it is and never compute a price themselves. While a newer request is on its
 * way `status` is 'loading' and the last quote stays available (show it as
 * updating); on a rate limit the last quote is kept too.
 *
 * status: 'idle' (nothing to price) | 'loading' | 'ready' | 'error'
 */
export function useQuote(items, currency, { enabled = true, delay = 300 } = {}) {
  const key = enabled && currency && items && items.length ? JSON.stringify([items, currency]) : '';
  const [result, setResult] = useState({ key: '', quote: null });
  const [failure, setFailure] = useState({ key: '', error: '' });

  useEffect(() => {
    if (!key) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      const [body, cur] = JSON.parse(key);
      quoteOrder(body, cur)
        .then((quote) => { if (current) setResult({ key, quote }); })
        .catch((error) => {
          if (!current) return;
          const message = error?.response?.status === 429
            ? 'Prices are updating too often; showing the last price for a moment.'
            : apiErrorMessage(error, 'We could not price this right now.');
          setFailure({ key, error: message });
        });
    }, delay);
    return () => {
      current = false; // a newer request (or unmount) makes this one's answer irrelevant
      clearTimeout(timer);
    };
  }, [key, delay]);

  if (!key) return { status: 'idle', quote: null, lastQuote: null, error: '' };
  if (result.key === key) return { status: 'ready', quote: result.quote, lastQuote: result.quote, error: '' };
  if (failure.key === key) return { status: 'error', quote: null, lastQuote: result.quote, error: failure.error };
  return { status: 'loading', quote: null, lastQuote: result.quote, error: '' };
}

/** The price to show for a quoted line: the server's total, or what is happening instead. */
export function quotedLineLabel(priced, pricedLine, formatMoney) {
  if (priced.status === 'idle') return '—';
  if (pricedLine) return formatMoney(pricedLine.line_total);
  if (priced.status === 'error') return 'Unavailable';
  return 'Pricing…';
}
