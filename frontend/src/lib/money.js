// Money arrives from the API as { amount: "12.34", currency: "USD" }: the
// amount is an exact decimal string worked out by the server. The frontend
// only formats it; it never does arithmetic on prices.

/** Format a Money object (or a bare amount in `fallbackCurrency`) for display. */
export function formatMoney(value, fallbackCurrency = 'USD', { whole = false } = {}) {
  if (value === null || value === undefined || value === '') return '';
  const isMoney = typeof value === 'object';
  const amount = isMoney ? value.amount : value;
  const currency = (isMoney && value.currency) || fallbackCurrency;
  const digits = whole ? 0 : 2;
  const formatter = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  // Intl formats decimal strings exactly; older engines fall back to Number for display.
  try {
    return formatter.format(String(amount));
  } catch {
    return formatter.format(Number(amount));
  }
}

/** A tax rate fraction from the server ("0.0700") as a percentage label ("7%"). */
export function formatRate(fraction) {
  if (fraction === null || fraction === undefined || fraction === '') return '';
  return new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 2 }).format(String(fraction));
}
