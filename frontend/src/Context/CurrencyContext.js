'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getLocationCurrency } from '@/lib/api';

const CurrencyContext = createContext();

const regionFromLocale = (locale) => {
  try {
    return new Intl.Locale(locale).maximize().region || '';
  } catch {
    return '';
  }
};

/** One currency lookup for the whole site. Prices are stored in USD. */
export function CurrencyProvider({ children }) {
  const [state, setState] = useState({ currency: 'USD', rate: 1, status: 'loading' });

  useEffect(() => {
    let active = true;
    const locale = navigator.language || 'en-US';
    const hints = {
      locale,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
      countryCode: regionFromLocale(locale),
    };
    getLocationCurrency(hints)
      .then(({ currency, rate }) => {
        if (!active) return;
        const numericRate = Number(rate);
        if (currency === 'INR' && numericRate > 0) setState({ currency: 'INR', rate: numericRate, status: 'ready' });
        else setState({ currency: 'USD', rate: 1, status: 'ready' });
      })
      .catch((error) => {
        console.error('Currency detection failed; showing USD:', error);
        if (active) setState({ currency: 'USD', rate: 1, status: 'fallback' });
      });
    return () => { active = false; };
  }, []);

  /** Format an amount already in the display currency (e.g. a server quote). */
  const formatMoney = useCallback((amount, currency = state.currency, { whole = false } = {}) => {
    const digits = whole ? 0 : 2;
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(Number(amount) || 0);
  }, [state.currency]);

  /** Convert a USD amount and format it, the way the server will convert it. */
  const formatCurrency = useCallback((usdAmount, options) => {
    const converted = Math.round((Number(usdAmount) || 0) * state.rate * 100) / 100;
    return formatMoney(converted, state.currency, options);
  }, [formatMoney, state.currency, state.rate]);

  const value = useMemo(
    () => ({ ...state, formatCurrency, formatMoney }),
    [state, formatCurrency, formatMoney]
  );
  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

export const useCurrency = () => useContext(CurrencyContext);
