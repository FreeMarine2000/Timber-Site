'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import PageShell, { card, primaryButton } from '@/components/PageShell';
import { useAuth } from '@/Context/AuthContext';
import { apiErrorMessage, verifyEmail } from '@/lib/api';
import { useEmailLink } from '@/lib/emailLink';

// The link in the email opens this page, which then confirms the address
// with a POST: a mail scanner that only fetches the link confirms nothing.
function VerifyEmailResult() {
  const link = useEmailLink();
  const { status, refresh } = useAuth();
  const [result, setResult] = useState({ state: link ? 'working' : 'missing', message: '' });

  useEffect(() => {
    if (!link) return undefined;
    let active = true;
    verifyEmail(link)
      .then(({ detail }) => { if (active) setResult({ state: 'done', message: detail }); })
      .catch((error) => { if (active) setResult({ state: 'failed', message: apiErrorMessage(error) }); });
    return () => { active = false; };
  }, [link]);

  // Once confirmed, update the signed-in view (if this browser is signed in).
  useEffect(() => {
    if (result.state === 'done' && status === 'signed-in') refresh().catch(() => {});
  }, [result.state, status, refresh]);

  if (result.state === 'missing') {
    return <p className="text-sm text-stone-600 dark:text-stone-300">This page needs the link from your confirmation email.</p>;
  }
  if (result.state === 'working') {
    return <p className="flex items-center gap-2 text-sm text-stone-500"><Loader2 className="w-4 h-4 animate-spin" /> Confirming your email…</p>;
  }
  return (
    <>
      <p className={`text-sm ${result.state === 'failed' ? 'text-red-600 dark:text-red-400' : 'text-stone-600 dark:text-stone-300'}`} role={result.state === 'failed' ? 'alert' : 'status'}>
        {result.message}
      </p>
      {result.state === 'failed' && (
        <p className="mt-3 text-sm text-stone-500">Sign in and open your account page to get a new link.</p>
      )}
      <Link href={status === 'signed-in' ? '/cart' : '/login?next=/cart'} className={`${primaryButton} w-full mt-6`}>
        {status === 'signed-in' ? 'Go to your cart' : 'Sign in'}
      </Link>
    </>
  );
}

export default function VerifyEmailPage() {
  return (
    <PageShell width="max-w-md">
      <div className={`${card} p-8`}>
        <h1 className="text-3xl font-serif mb-6">Confirm your email</h1>
        <Suspense fallback={null}>
          <VerifyEmailResult />
        </Suspense>
      </div>
    </PageShell>
  );
}
