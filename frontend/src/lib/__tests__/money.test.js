import { describe, expect, it } from 'vitest';
import { formatMoney, formatRate } from '@/lib/money';

describe('formatMoney', () => {
  it('formats server Money objects in their own currency', () => {
    expect(formatMoney({ amount: '1234.50', currency: 'USD' })).toBe('$1,234.50');
    expect(formatMoney({ amount: '123456.78', currency: 'INR' })).toBe('₹1,23,456.78');
  });

  it('keeps exact decimal strings', () => {
    expect(formatMoney({ amount: '0.10', currency: 'USD' })).toBe('$0.10');
    expect(formatMoney({ amount: '2768.01', currency: 'INR' })).toBe('₹2,768.01');
  });

  it('formats bare amounts from older saved orders with a fallback currency', () => {
    expect(formatMoney('151.75', 'USD')).toBe('$151.75');
  });

  it('shows nothing for a missing price', () => {
    expect(formatMoney(null)).toBe('');
  });
});

describe('formatRate', () => {
  it('turns the server tax fraction into a percentage', () => {
    expect(formatRate('0.0700')).toBe('7%');
    expect(formatRate('0.0825')).toBe('8.25%');
  });
});
