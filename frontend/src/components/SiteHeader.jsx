'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Calculator, Moon, ShoppingBag, Sun, UserRound } from 'lucide-react';
import { useCart } from '@/Context/CartContext';
import { useAuth } from '@/Context/AuthContext';
import { useCurrency } from '@/Context/CurrencyContext';
import { useTheme } from '@/components/Providers';

const NAV = [
  { href: '/#sawmill', label: 'Sawmill' },
  { href: '/calculator', label: 'Calculator', icon: Calculator },
  { href: '/#stock', label: 'Stock' },
];

const formatRateDate = (iso) =>
  (iso ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(iso)) : 'a while ago');

export default function SiteHeader() {
  const pathname = usePathname();
  const { cartCount, loaded } = useCart();
  const { user, status } = useAuth();
  const { darkMode, toggleTheme } = useTheme();
  const { currency, rateStale, rateFetchedAt } = useCurrency();

  return (
    <header className="sticky top-0 z-50 bg-[#FDFCF8]/90 dark:bg-stone-950/90 backdrop-blur-md border-b border-stone-100 dark:border-stone-800 transition-colors duration-500">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 sm:h-20 flex items-center justify-between gap-3">
        <Link href="/" className="text-xl sm:text-2xl font-bold tracking-tighter font-serif dark:text-white shrink-0">
          TimberCraft<span className="text-orange-600">.</span>
        </Link>

        <nav aria-label="Main" className="hidden md:flex items-center gap-1">
          {NAV.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors ${pathname === href ? 'text-stone-900 dark:text-white bg-stone-100 dark:bg-stone-800' : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'}`}
            >
              {label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-1 sm:gap-2">
          <Link href="/calculator" className="md:hidden p-2.5 rounded-full hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-600 dark:text-stone-300" aria-label="Board-foot calculator">
            <Calculator className="w-5 h-5" />
          </Link>
          <button
            onClick={toggleTheme}
            className="p-2.5 rounded-full hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors text-stone-600 dark:text-stone-300"
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>
          <Link
            href={status === 'signed-in' ? '/account' : '/login'}
            className="inline-flex items-center gap-2 p-2.5 sm:px-3 rounded-full hover:bg-stone-100 dark:hover:bg-stone-800 text-sm font-medium text-stone-600 dark:text-stone-300"
            aria-label={status === 'signed-in' ? 'Your account' : 'Sign in'}
          >
            <UserRound className="w-5 h-5" />
            <span className="hidden sm:inline max-w-[8rem] truncate">
              {status === 'signed-in' ? user?.name || 'Account' : 'Sign in'}
            </span>
          </Link>
          <Link href="/cart" className="group relative p-2.5 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-full transition-colors" aria-label={`Cart, ${cartCount} items`}>
            <ShoppingBag className="w-5 h-5 text-stone-600 dark:text-stone-300 group-hover:text-black dark:group-hover:text-white transition-colors" />
            {loaded && cartCount > 0 && (
              <span className="absolute top-0.5 right-0.5 bg-orange-600 text-white text-[10px] font-bold min-w-4 h-4 px-1 rounded-full flex items-center justify-center">
                {cartCount > 99 ? '99+' : cartCount}
              </span>
            )}
          </Link>
        </div>
      </div>
      {currency !== 'USD' && rateStale && (
        <p role="status" className="border-t border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/60 px-4 py-1.5 text-center text-xs text-amber-900 dark:text-amber-200">
          {currency} prices use the exchange rate from {formatRateDate(rateFetchedAt)}, which may be out of date.
        </p>
      )}
    </header>
  );
}
