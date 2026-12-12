'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import PageShell, { card, inputClass, labelClass, primaryButton } from '@/components/PageShell';
import { apiErrorMessage, confirmPasswordReset } from '@/lib/api';
import { useEmailLink } from '@/lib/emailLink';

function ResetPasswordForm() {
  const link = useEmailLink();
  const [password, setPassword] = useState('');
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      setDone((await confirmPasswordReset({ ...link, password })).detail);
    } catch (err) {
      const passwordErrors = err?.response?.data?.password;
      setError(Array.isArray(passwordErrors) ? passwordErrors.join(' ') : apiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (!link) {
    return (
      <p className="text-sm text-stone-600 dark:text-stone-300">
        This page needs the link from your reset email. <Link href="/forgot-password" className="font-semibold underline underline-offset-2">Ask for a new link</Link>.
      </p>
    );
  }
  if (done) {
    return (
      <>
        <p className="text-sm text-stone-600 dark:text-stone-300" role="status">{done}</p>
        <Link href="/login" className={`${primaryButton} w-full mt-6`}>Sign in</Link>
      </>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label htmlFor="password" className={labelClass}>New password</label>
        <input id="password" type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
        <p className="mt-1 text-xs text-stone-500">At least 8 characters, not only numbers, and not a common password.</p>
      </div>
      {error && (
        <p className="text-sm text-red-600 dark:text-red-400" role="alert">
          {error}{' '}
          {/expired|invalid/i.test(error) && <Link href="/forgot-password" className="underline underline-offset-2">Ask for a new link</Link>}
        </p>
      )}
      <button type="submit" disabled={submitting} className={`${primaryButton} w-full`}>
        {submitting ? 'Please wait…' : 'Set new password'}
      </button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <PageShell width="max-w-md">
      <div className={`${card} p-8`}>
        <h1 className="text-3xl font-serif mb-6">Choose a new password</h1>
        <Suspense fallback={null}>
          <ResetPasswordForm />
        </Suspense>
      </div>
    </PageShell>
  );
}
