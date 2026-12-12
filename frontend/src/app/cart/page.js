'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Minus, Plus, Trash2, ShoppingBag, ClipboardList, Loader2 } from 'lucide-react';
import PageShell, { PageIntro, card, inputClass, labelClass } from '@/components/PageShell';
import { toOrderItem, useCart } from '@/Context/CartContext';
import { useCurrency } from '@/Context/CurrencyContext';
import { useAuth } from '@/Context/AuthContext';
import { apiErrorMessage, createOrder } from '@/lib/api';
import VerifyEmailNotice from '@/components/VerifyEmailNotice';
import { formatRate } from '@/lib/money';
import { useQuote } from '@/lib/useQuote';
import { useCanDraw, useSpecies } from '@/lib/species';
import { getWoodSwatch } from '@/lib/woodGrain';

const TEXTURE_BANK = ['/wood1.png', '/wood2.png', '/wood3.png', '/wood4.png'];
const FORM_KEY = 'timberCheckoutDetails';
const EMPTY_FORM = {
  customer_name: '', email: '', phone: '', address_line1: '', address_line2: '',
  city: '', state: '', postal_code: '', country: '',
};
const FIELDS = [
  { name: 'customer_name', label: 'Full name', autoComplete: 'name', required: true, span: 2 },
  { name: 'email', label: 'Email', type: 'email', autoComplete: 'email', required: true },
  { name: 'phone', label: 'Phone (optional)', type: 'tel', autoComplete: 'tel' },
  { name: 'address_line1', label: 'Address', autoComplete: 'address-line1', required: true, span: 2 },
  { name: 'address_line2', label: 'Apartment, unit (optional)', autoComplete: 'address-line2', span: 2 },
  { name: 'city', label: 'City', autoComplete: 'address-level2', required: true },
  { name: 'state', label: 'State / region', autoComplete: 'address-level1' },
  { name: 'postal_code', label: 'Postal code', autoComplete: 'postal-code', required: true },
  { name: 'country', label: 'Country', autoComplete: 'country-name', required: true },
];

function CustomDetails({ custom }) {
  const [open, setOpen] = useState(false);
  const pieces = custom?.pieces || [];
  const describe = (p) => {
    if (p.shape === 'log') return `Round log ${p.length_ft}' × ${p.diameter_in}" dia.`;
    if (p.shape === 'log_piece') return `Log slab, ${p.diameter_in}" log`;
    if (p.shape === 'polygon') return `Shaped piece, ${p.thickness_in}" thick`;
    return `${p.quantity || 1} × ${p.name || 'Part'} ${p.length_ft}' × ${p.width_in}" × ${p.thickness_in}"`;
  };
  return (
    <div className="text-sm">
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="text-stone-500 dark:text-stone-400 underline underline-offset-2 hover:text-stone-900 dark:hover:text-white">
        {open ? 'Hide' : 'Show'} {pieces.length} piece{pieces.length === 1 ? '' : 's'}
      </button>
      {open && (
        <ul className="mt-2 space-y-1 text-stone-600 dark:text-stone-400 max-h-40 overflow-y-auto">
          {pieces.map((p, i) => <li key={i}>{describe(p)}</li>)}
        </ul>
      )}
    </div>
  );
}

// The exchange rate arrives as an exact string ("92.420000"); show it compactly.
const formatRateNumber = (rate) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 4 }).format(String(rate));

export default function CartPage() {
  const { cart, loaded, updateQuantity, removeFromCart, clearCart } = useCart();
  const { currency, status: currencyStatus, unavailableCurrency, formatMoney } = useCurrency();
  const { user, status: authStatus, refresh: refreshAuth } = useAuth();
  // Accounts must confirm their email before ordering (guests need not).
  const mustVerify = authStatus === 'signed-in' && user && !user.email_verified;
  const speciesList = useSpecies();
  const canDraw = useCanDraw();
  const swatchOf = (s) => (canDraw ? getWoodSwatch(s) : '');
  const router = useRouter();

  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const orderItems = useMemo(() => cart.map(toOrderItem), [cart]);

  // The server prices the cart whenever it or the currency changes. While a new
  // quote is on its way the last one stays on screen, dimmed.
  const priced = useQuote(orderItems, currency, { enabled: loaded && currencyStatus !== 'loading', delay: 250 });
  const quote = priced.quote || priced.lastQuote;
  const quoting = priced.status === 'loading';
  const quoteFailed = priced.status === 'error'; // then no price is shown at all
  const quoteError = priced.error;
  // Lines asking for more than is in stock (custom cuts are always available).
  const shortLines = (quote?.items || []).filter((line) => line.in_stock === false);

  // Restore saved delivery details, then fill gaps from the account.
  useEffect(() => {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(FORM_KEY) || '{}') || {};
    } catch {
      saved = {};
    }
    setForm((prev) => { // eslint-disable-line react-hooks/set-state-in-effect -- restoring browser storage after mount
      const next = { ...prev };
      Object.keys(EMPTY_FORM).forEach((k) => {
        if (!next[k] && typeof saved[k] === 'string') next[k] = saved[k];
      });
      return next;
    });
  }, []);

  useEffect(() => {
    if (authStatus !== 'signed-in' || !user) return;
    setForm((prev) => ({ // eslint-disable-line react-hooks/set-state-in-effect -- filling the form once the account has loaded
      ...prev,
      // The account's details win over ones remembered from an earlier guest order.
      customer_name: user.name || prev.customer_name,
      email: user.email || prev.email,
    }));
  }, [authStatus, user]);

  const quoteLines = quote?.items?.length === cart.length ? quote.items : null;

  const handleChange = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }));
    setFieldErrors((prev) => ({ ...prev, [name]: undefined }));
  };

  const handleCheckout = async (event) => {
    event.preventDefault();
    if (cart.length === 0 || isSubmitting) return;
    setIsSubmitting(true);
    setSubmitError('');
    setFieldErrors({});
    try {
      try {
        // Remember delivery details on this device for next time.
        localStorage.setItem(FORM_KEY, JSON.stringify(form));
      } catch {
        // not remembered
      }
      const order = await createOrder({ ...form, items: orderItems, currency });
      clearCart();
      router.push(`/order-confirmation?ref=${encodeURIComponent(order.reference)}`);
    } catch (error) {
      const data = error?.response?.data;
      if (data && typeof data === 'object') {
        const errors = {};
        Object.keys(EMPTY_FORM).forEach((k) => {
          if (Array.isArray(data[k])) errors[k] = data[k][0];
        });
        setFieldErrors(errors);
      }
      if (error?.response?.data?.code === 'email_unverified') refreshAuth().catch(() => {});
      if (error?.response?.data?.code === 'out_of_stock') priced.retry(); // re-quote to show what is left
      setSubmitError(apiErrorMessage(error, 'We could not place your order. Please try again.'));
      setIsSubmitting(false);
    }
  };

  const speciesByKey = Object.fromEntries(speciesList.map((s) => [s.key, s]));
  const lineImage = (item, index) => {
    if (item.kind === 'custom') {
      const s = speciesByKey[item.custom?.species];
      return s ? { swatch: swatchOf(s), color: s.color } : { color: '#c19a6b' };
    }
    return { src: TEXTURE_BANK[index % TEXTURE_BANK.length] };
  };

  const money = (value) => formatMoney(value, quote?.currency || currency);

  return (
    <PageShell>
      <PageIntro eyebrow="Your Cart" title="Ready for the kiln.">
        Review your timber and custom cuts, then send us your order. No payment is taken online: we email you to arrange payment and delivery.
      </PageIntro>

      {!loaded ? (
        <div className="flex items-center gap-2 text-stone-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading your cart…</div>
      ) : cart.length === 0 ? (
        <section className="bg-white dark:bg-stone-900/60 border border-stone-200/70 dark:border-stone-800 rounded-3xl p-10 md:p-14 shadow-xl">
          <div className="flex flex-col md:flex-row items-center gap-10">
            <div className="w-28 h-28 rounded-2xl bg-stone-100 dark:bg-stone-800 flex items-center justify-center">
              <ShoppingBag className="w-10 h-10 text-stone-400" />
            </div>
            <div className="flex-1">
              <h2 className="text-2xl font-serif mb-2">Your cart is empty.</h2>
              <p className="text-stone-600 dark:text-stone-400 mb-6">
                Add kiln-dried stock, design a custom cut in the sawmill, or price a whole project with the calculator.
              </p>
              <div className="flex flex-wrap gap-3">
                <Link href="/#stock" className="inline-flex items-center gap-2 bg-stone-900 text-white dark:bg-white dark:text-stone-900 px-6 py-3 rounded-lg font-medium hover:bg-black dark:hover:bg-stone-200 transition-colors">Browse stock</Link>
                <Link href="/calculator" className="inline-flex items-center gap-2 border border-stone-300 dark:border-stone-700 px-6 py-3 rounded-lg font-medium">Open the calculator</Link>
              </div>
            </div>
          </div>
        </section>
      ) : (
        <form onSubmit={handleCheckout} className="grid grid-cols-1 lg:grid-cols-3 gap-10" noValidate>
          <div className="lg:col-span-2 space-y-6">
            {cart.map((item, index) => {
              const pricedLine = quoteLines?.[index];
              const image = lineImage(item, index);
              return (
                <div key={item.lineId} className={`group ${card} p-5 sm:p-6`}>
                  <div className="flex flex-col sm:flex-row gap-5">
                    <div className="relative w-full sm:w-32 h-32 rounded-xl overflow-hidden bg-stone-100 dark:bg-stone-800 shrink-0" style={image.src ? undefined : { backgroundColor: image.color, backgroundImage: image.swatch ? `url(${image.swatch})` : undefined, backgroundSize: 'cover' }}>
                      {image.src && <Image src={image.src} alt="" fill sizes="128px" className="object-cover group-hover:scale-105 transition-transform duration-500" />}
                    </div>
                    <div className="flex-1 min-w-0 space-y-3">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <h3 className="text-xl font-serif text-stone-900 dark:text-white">{pricedLine?.name || item.name}</h3>
                          <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
                            {item.kind === 'custom'
                              ? (pricedLine?.rate_per_board_foot ? `${pricedLine.board_feet} board ft at ${money(pricedLine.rate_per_board_foot)}/bf` : item.summary)
                              : (item.wood_type || 'Premium hardwood')}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-lg font-bold text-stone-900 dark:text-white">
                            {pricedLine ? <span className={quoting ? 'opacity-60' : ''}>{money(pricedLine.line_total)}</span> : <span className="text-sm font-normal text-stone-400">{quoteFailed ? 'Unavailable' : 'Pricing…'}</span>}
                          </p>
                          {item.quantity > 1 && (
                            pricedLine && <p className="text-xs text-stone-500">{money(pricedLine.unit_price)} each</p>
                          )}
                          {pricedLine && pricedLine.in_stock === false && (
                            <p className="text-xs font-semibold text-red-600 dark:text-red-400" role="alert">
                              {pricedLine.available > 0 ? `Only ${pricedLine.available} left` : 'Out of stock'}
                            </p>
                          )}
                        </div>
                      </div>
                      {item.kind === 'custom' && <CustomDetails custom={item.custom} />}
                      <div className="flex flex-wrap items-center gap-4">
                        <div className="inline-flex items-center rounded-full border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900">
                          <button type="button" onClick={() => updateQuantity(item.lineId, item.quantity - 1)} disabled={item.quantity <= 1} className="h-10 w-10 flex items-center justify-center text-stone-600 dark:text-stone-300 hover:text-black dark:hover:text-white disabled:opacity-40" aria-label="Decrease quantity">
                            <Minus className="w-4 h-4" />
                          </button>
                          <span className="px-3 text-sm font-semibold" aria-label="Quantity">{item.quantity}</span>
                          <button type="button" onClick={() => updateQuantity(item.lineId, item.quantity + 1)} className="h-10 w-10 flex items-center justify-center text-stone-600 dark:text-stone-300 hover:text-black dark:hover:text-white" aria-label="Increase quantity">
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                        <button type="button" onClick={() => removeFromCart(item.lineId)} className="inline-flex items-center gap-2 text-sm font-medium text-stone-500 dark:text-stone-400 hover:text-red-600 dark:hover:text-red-400 transition-colors">
                          <Trash2 className="w-4 h-4" /> Remove
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Delivery details */}
            <section className={`${card} p-6`} aria-labelledby="details-heading">
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-5">
                <h2 id="details-heading" className="text-2xl font-serif">Your details</h2>
                {authStatus === 'signed-out' && (
                  <p className="text-sm text-stone-500">
                    <Link href="/login?next=/cart" className="underline underline-offset-2">Sign in</Link> to keep this order in your history, or continue as a guest.
                  </p>
                )}
                {authStatus === 'signed-in' && <p className="text-sm text-stone-500">Signed in as {user?.email}. This order will appear in your account.</p>}
              </div>
              <div className="mb-5 empty:hidden"><VerifyEmailNotice>Your cart is saved; you can place the order once it is confirmed.</VerifyEmailNotice></div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {FIELDS.map((f) => (
                  <div key={f.name} className={f.span === 2 ? 'sm:col-span-2' : ''}>
                    <label htmlFor={f.name} className={labelClass}>{f.label}</label>
                    <input
                      id={f.name}
                      name={f.name}
                      type={f.type || 'text'}
                      autoComplete={f.autoComplete}
                      required={f.required}
                      value={form[f.name]}
                      onChange={(e) => handleChange(f.name, e.target.value)}
                      aria-invalid={!!fieldErrors[f.name]}
                      aria-describedby={fieldErrors[f.name] ? `${f.name}-error` : undefined}
                      className={`${inputClass} ${fieldErrors[f.name] ? 'border-red-500' : ''}`}
                    />
                    {fieldErrors[f.name] && <p id={`${f.name}-error`} className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors[f.name]}</p>}
                  </div>
                ))}
              </div>
            </section>
          </div>

          <aside className="bg-stone-900 text-white dark:bg-white dark:text-stone-900 rounded-3xl p-8 shadow-2xl h-fit lg:sticky lg:top-28">
            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 rounded-xl bg-white/10 dark:bg-stone-100 flex items-center justify-center">
                <ClipboardList className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-white/60 dark:text-stone-500">Order Summary</p>
                <h2 className="text-2xl font-serif">Totals</h2>
              </div>
            </div>

            <div className="space-y-4 text-sm">
              <div className="flex items-center justify-between gap-4">
                <span className="text-white/70 dark:text-stone-500">Currency</span>
                <span className="rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold tracking-wide dark:border-stone-300 dark:bg-stone-100">{currency}</span>
              </div>
              <p className="text-[11px] text-white/60 dark:text-stone-500">
                {currencyStatus === 'loading' ? 'Checking your currency…'
                  : currency === 'INR' ? `Prices in rupees for your location${quote?.rate ? ` (1 USD = ${formatRateNumber(quote.rate)} INR)` : ''}.`
                  : unavailableCurrency ? `Prices in US dollars: ${unavailableCurrency} prices are not available right now.`
                  : 'Prices in US dollars.'}
              </p>
              {quote ? (
                <div className={`space-y-4 ${quoting ? 'opacity-60' : ''}`}>
                  <div className="flex items-center justify-between"><span className="text-white/70 dark:text-stone-500">Subtotal</span><span className="font-semibold">{money(quote.subtotal)}</span></div>
                  <div className="flex items-center justify-between"><span className="text-white/70 dark:text-stone-500">Shipping</span><span className="font-semibold">{money(quote.shipping)}</span></div>
                  <div className="flex items-center justify-between"><span className="text-white/70 dark:text-stone-500">Tax{quote.tax_rate ? ` (${formatRate(quote.tax_rate)})` : ''}</span><span className="font-semibold">{money(quote.tax)}</span></div>
                  <div className="h-px bg-white/10 dark:bg-stone-200/60" />
                  <div className="flex items-center justify-between text-lg"><span className="font-semibold">Total</span><span className="font-bold">{money(quote.total)}</span></div>
                </div>
              ) : (
                !quoteFailed && <p className="text-white/70 dark:text-stone-500">Pricing your cart…</p>
              )}
              {quoting && <p className="text-xs text-white/60 dark:text-stone-500 flex items-center gap-2"><Loader2 className="w-3 h-3 animate-spin" /> Updating prices…</p>}
              {quoteError && (
                <p className="text-xs text-red-300 dark:text-red-600" role="alert">
                  {quoteError}{' '}
                  {quoteFailed && <button type="button" onClick={priced.retry} className="underline underline-offset-2 font-semibold">Try again</button>}
                </p>
              )}
            </div>

            <button type="submit" disabled={isSubmitting || mustVerify || shortLines.length > 0 || priced.status !== 'ready'} className="mt-8 w-full inline-flex items-center justify-center gap-2 bg-white text-stone-900 dark:bg-stone-900 dark:text-white py-3 rounded-xl font-semibold hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors disabled:opacity-60 disabled:cursor-not-allowed">
              {isSubmitting ? 'Placing order…' : 'Place order'}
            </button>
            {shortLines.length > 0 && <p className="mt-4 text-xs text-red-300 dark:text-red-600" role="alert">Some items are short of stock. Lower the quantity or remove them to place the order.</p>}
            {mustVerify && <p className="mt-4 text-xs text-white/80 dark:text-stone-600">Confirm your email address to place this order.</p>}
            {submitError && <p className="mt-4 text-xs text-red-300 dark:text-red-600" role="alert">{submitError}</p>}
            <p className="text-xs text-white/60 dark:text-stone-500 mt-4">
              You pay nothing now. We confirm stock and email you to arrange payment and delivery.
            </p>
          </aside>
        </form>
      )}
    </PageShell>
  );
}
