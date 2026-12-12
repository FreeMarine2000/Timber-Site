'use client';

import { useState } from 'react';
import { MailWarning } from 'lucide-react';
import { useAuth } from '@/Context/AuthContext';
import { apiErrorMessage, resendVerification } from '@/lib/api';

/** Shown to a signed-in customer who has not confirmed their email yet. */
export default function VerifyEmailNotice({ children = 'You can browse and price timber, but you need to confirm it before placing an order.' }) {
  const { user, status, refresh } = useAuth();
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  if (status !== 'signed-in' || !user || user.email_verified) return null;

  const resend = async () => {
    setSending(true);
    try {
      const { detail } = await resendVerification();
      setMessage(detail);
      if (/already/i.test(detail)) await refresh();
    } catch (error) {
      setMessage(apiErrorMessage(error));
    } finally {
      setSending(false);
    }
  };

  return (
    <div role="status" className="flex gap-3 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/50 p-4 text-sm text-amber-900 dark:text-amber-100">
      <MailWarning className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
      <div>
        <p className="font-semibold">Please confirm your email address.</p>
        <p className="mt-1">We sent a link to {user.email}. {children}</p>
        <p className="mt-2">
          <button type="button" onClick={resend} disabled={sending} className="font-semibold underline underline-offset-2 disabled:opacity-60">
            {sending ? 'Sending…' : 'Send a new link'}
          </button>
          {message && <span className="ml-2">{message}</span>}
        </p>
      </div>
    </div>
  );
}
