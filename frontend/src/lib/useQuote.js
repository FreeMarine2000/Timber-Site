'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiErrorMessage, quoteOrder } from '@/lib/api';

const RATE_LIMIT_RETRY_MS = 5000;

/** How long the server asked us to wait after a 429, in ms (Retry-After is in seconds). */
const retryDelay = (error) => {
  const seconds = Number(error?.response?.headers?.['retry-after']);
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 60) * 1000 : RATE_LIMIT_RETRY_MS;
};

/**
 * Ask the server to price `items` in `currency`, `delay` ms after they stop changing.
 *
 * The server is the only place prices are worked out: callers show the quote
 * as it is and never compute a price themselves.
 *
 * status:
 *   'idle'    nothing to price
 *   'loading' a request is on its way (or waiting out a rate limit and retrying);
 *             `lastQuote` is the previous answer, to show dimmed as "updating"
 *   'ready'   `quote` prices exactly these items
 *   'error'   the server could not price them: show no price at all; `retry()` asks again
 */
export function useQuote(items, currency, { enabled = true, delay = 300 } = {}) {
  const key = enabled && currency && items && items.length ? JSON.stringify([items, currency]) : '';
  const [result, setResult] = useState({ key: '', quote: null });
  const [failure, setFailure] = useState({ key: '', attempt: -1, error: '', rateLimited: false });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!key) return undefined;
    let current = true;
    let retryTimer;
    const timer = setTimeout(() => {
      const [body, cur] = JSON.parse(key);
      quoteOrder(body, cur)
        .then((quote) => { if (current) setResult({ key, quote }); })
        .catch((error) => {
          if (!current) return;
          if (error?.response?.status === 429) {
            setFailure({ key, attempt, error: 'Prices are updating too often; trying again shortly.', rateLimited: true });
            retryTimer = setTimeout(() => { if (current) setAttempt((n) => n + 1); }, retryDelay(error));
          } else {
            setFailure({ key, attempt, error: apiErrorMessage(error, 'We could not price this right now.'), rateLimited: false });
          }
        });
    }, delay);
    return () => {
      current = false; // a newer request (or unmount) makes this one's answer irrelevant
      clearTimeout(timer);
      clearTimeout(retryTimer);
    };
  }, [key, delay, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...quoteState(key, result, failure, attempt), retry };
}

/** What a quote request looks like to the page, from what has come back so far. */
export function quoteState(key, result, failure, attempt) {
  if (!key) return { status: 'idle', quote: null, lastQuote: null, error: '' };
  if (result.key === key) return { status: 'ready', quote: result.quote, lastQuote: result.quote, error: '' };
  const failedNow = failure.key === key && failure.attempt === attempt;
  if (failedNow && !failure.rateLimited) {
    // Never fall back to an older price: it belongs to a different cart or design.
    return { status: 'error', quote: null, lastQuote: null, error: failure.error };
  }
  const note = failure.key === key && failure.rateLimited ? failure.error : '';
  return { status: 'loading', quote: null, lastQuote: result.quote, error: note };
}

/** The price to show for a quoted line: the server's total, or what is happening instead. */
export function quotedLineLabel(priced, pricedLine, formatMoney) {
  if (priced.status === 'idle') return '—';
  if (priced.status === 'error') return 'Unavailable';
  if (pricedLine) return formatMoney(pricedLine.line_total);
  return 'Pricing…';
}
