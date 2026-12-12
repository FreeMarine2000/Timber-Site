'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getLocationCurrency } from '@/lib/api';
import { formatMoney as formatMoneyValue } from '@/lib/money';

const CurrencyContext = createContext();

const regionFromLocale = (locale) => {
  try {
    return new Intl.Locale(locale).maximize().region || '';
  } catch {
    return '';
  }
};

/**
 * Which currency to show prices in, chosen by the server from the visitor's
 * location. Prices themselves always come from the server in that currency:
 * nothing here converts or calculates money.
 */
export function CurrencyProvider({ children }) {
  const [state, setState] = useState({
    currency: 'USD',
    status: 'loading',
    rate: null, // USD -> currency, for the "1 USD = ..." notice only
    rateFetchedAt: null,
    rateStale: false,
    unavailableCurrency: null,
  });

  useEffect(() => {
    let active = true;
    const locale = navigator.language || 'en-US';
    const hints = {
      locale,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
      countryCode: regionFromLocale(locale),
    };
    getLocationCurrency(hints)
      .then((data) => {
        if (!active) return;
        setState({
          currency: data.currency === 'INR' ? 'INR' : 'USD',
          status: 'ready',
          rate: data.rate ?? null,
          rateFetchedAt: data.rate_fetched_at ?? null,
          rateStale: Boolean(data.rate_stale),
          unavailableCurrency: data.unavailable_currency ?? null,
        });
      })
      .catch((error) => {
        console.error('Currency detection failed; showing USD:', error);
        if (active) setState((s) => ({ ...s, currency: 'USD', status: 'fallback' }));
      });
    return () => { active = false; };
  }, []);

  /** Format a Money object from the server, or a bare amount in the display currency. */
  const formatMoney = useCallback(
    (value, currency = state.currency, options) => formatMoneyValue(value, currency, options),
    [state.currency],
  );

  const value = useMemo(() => ({ ...state, formatMoney }), [state, formatMoney]);
  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

export const useCurrency = () => useContext(CurrencyContext);
