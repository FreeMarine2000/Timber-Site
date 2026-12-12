'use client';

import { useState } from 'react';
import Link from 'next/link';
import PageShell, { card, inputClass, labelClass, primaryButton } from '@/components/PageShell';
import { apiErrorMessage, requestPasswordReset } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      setSent((await requestPasswordReset(email)).detail);
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageShell width="max-w-md">
      <div className={`${card} p-8`}>
        <h1 className="text-3xl font-serif mb-2">Reset your password</h1>
        {sent ? (
          <>
            <p className="text-sm text-stone-600 dark:text-stone-300" role="status">{sent}</p>
            <p className="mt-3 text-sm text-stone-500">The link expires in a few hours. Check your spam folder if it does not arrive.</p>
          </>
        ) : (
          <>
            <p className="text-sm text-stone-500 dark:text-stone-400 mb-6">Enter the email you signed up with and we will send you a link to choose a new password.</p>
            <form onSubmit={submit} className="space-y-4">
              <div>
                <label htmlFor="email" className={labelClass}>Email</label>
                <input id="email" type="email" autoComplete="email" required maxLength={150} value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
              </div>
              {error && <p className="text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>}
              <button type="submit" disabled={submitting} className={`${primaryButton} w-full`}>
                {submitting ? 'Please wait…' : 'Send reset link'}
              </button>
            </form>
          </>
        )}
        <p className="mt-6 text-sm"><Link href="/login" className="font-semibold underline underline-offset-2">Back to sign in</Link></p>
      </div>
    </PageShell>
  );
}
