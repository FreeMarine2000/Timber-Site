'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2, LogOut, Package } from 'lucide-react';
import PageShell, { PageIntro, card, secondaryButton } from '@/components/PageShell';
import VerifyEmailNotice from '@/components/VerifyEmailNotice';
import { useAuth } from '@/Context/AuthContext';
import { useCurrency } from '@/Context/CurrencyContext';
import { apiErrorMessage, getMyOrders } from '@/lib/api';

const STATUS_STYLES = {
  received: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  confirmed: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200',
  ready: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  completed: 'bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300',
  cancelled: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
};

export default function AccountPage() {
  const { user, status, logout } = useAuth();
  const { formatMoney } = useCurrency();
  const router = useRouter();
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (status === 'signed-out') router.replace('/login?next=/account');
  }, [status, router]);

  useEffect(() => {
    if (status !== 'signed-in') return undefined;
    let active = true;
    getMyOrders()
      .then((data) => { if (active) setOrders(data); })
      .catch((err) => { if (active) setError(apiErrorMessage(err, 'We could not load your orders.')); });
    return () => { active = false; };
  }, [status]);

  if (status !== 'signed-in') {
    return (
      <PageShell>
        <div className="flex items-center gap-2 text-stone-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading your account…</div>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <PageIntro eyebrow="Your account" title={`Hello, ${user.name || 'there'}.`}>
        Signed in as {user.email}.
      </PageIntro>

      <div className="mb-8 empty:hidden"><VerifyEmailNotice /></div>

      <div className="flex items-center justify-between mb-4">
        <h2 className="text-2xl font-serif">Order history</h2>
        <button onClick={async () => { await logout(); router.replace('/'); }} className={secondaryButton}>
          <LogOut className="w-4 h-4" /> Sign out
        </button>
      </div>

      {error && <p className="text-red-600 dark:text-red-400" role="alert">{error}</p>}
      {!orders && !error && <div className="flex items-center gap-2 text-stone-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading orders…</div>}
      {orders && orders.length === 0 && (
        <div className={`${card} p-8 flex flex-col sm:flex-row items-start sm:items-center gap-6`}>
          <Package className="w-10 h-10 text-stone-400" />
          <div>
            <p className="font-semibold">No orders yet.</p>
            <p className="text-sm text-stone-500 mt-1">Orders you place while signed in appear here.</p>
          </div>
          <Link href="/#stock" className="sm:ml-auto underline underline-offset-2 text-sm font-semibold">Browse stock</Link>
        </div>
      )}
      {orders && orders.length > 0 && (
        <ul className="space-y-4">
          {orders.map((order) => (
            <li key={order.reference} className={`${card} p-6`}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-sm text-stone-500">
                    {new Date(order.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}
                    {' · '}
                    <span className="font-mono">{order.reference.slice(0, 8).toUpperCase()}</span>
                  </p>
                  <p className="mt-1 font-semibold">
                    {order.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}
                  </p>
                </div>
                <div className="text-right">
                  <span className={`inline-block rounded-full px-3 py-1 text-xs font-semibold capitalize ${STATUS_STYLES[order.status] || STATUS_STYLES.received}`}>{order.status}</span>
                  <p className="mt-2 text-lg font-bold">{formatMoney(order.total, order.currency)}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-stone-500">
                <span>Deliver to {order.city}{order.country ? `, ${order.country}` : ''}</span>
                <Link href={`/order-confirmation?ref=${order.reference}`} className="font-semibold text-stone-900 dark:text-white underline underline-offset-2">View order</Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
