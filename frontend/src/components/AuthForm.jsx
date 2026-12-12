'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import PageShell, { card, inputClass, labelClass, primaryButton } from '@/components/PageShell';
import { useAuth } from '@/Context/AuthContext';
import { apiErrorMessage } from '@/lib/api';

// Only follow same-site paths after signing in.
const safeNext = (value) => (value && value.startsWith('/') && !value.startsWith('//') ? value : '/account');

export default function AuthForm({ mode }) {
  const isSignup = mode === 'signup';
  const { login, register } = useAuth();
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const [values, setValues] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const set = (field) => (e) => {
    setValues((prev) => ({ ...prev, [field]: e.target.value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const submit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setErrors({});
    setFormError('');
    try {
      if (isSignup) await register(values);
      else await login({ email: values.email, password: values.password });
      router.replace(next);
    } catch (error) {
      const data = error?.response?.data;
      const fieldErrors = {};
      if (data && typeof data === 'object') {
        ['name', 'email', 'password'].forEach((k) => {
          if (Array.isArray(data[k])) fieldErrors[k] = data[k].join(' ');
        });
      }
      setErrors(fieldErrors);
      if (!Object.keys(fieldErrors).length) setFormError(apiErrorMessage(error));
      setSubmitting(false);
    }
  };

  const field = (name, label, props) => (
    <div>
      <label htmlFor={name} className={labelClass}>{label}</label>
      <input
        id={name}
        name={name}
        value={values[name]}
        onChange={set(name)}
        aria-invalid={!!errors[name]}
        aria-describedby={errors[name] ? `${name}-error` : undefined}
        className={`${inputClass} ${errors[name] ? 'border-red-500' : ''}`}
        required
        {...props}
      />
      {errors[name] && <p id={`${name}-error`} className="mt-1 text-xs text-red-600 dark:text-red-400">{errors[name]}</p>}
    </div>
  );

  return (
    <PageShell width="max-w-md">
      <div className={`${card} p-8`}>
        <h1 className="text-3xl font-serif mb-2">{isSignup ? 'Create an account' : 'Sign in'}</h1>
        <p className="text-sm text-stone-500 dark:text-stone-400 mb-6">
          {isSignup ? 'Keep your orders in one place and check out faster.' : 'See your orders and check out faster.'}
        </p>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {isSignup && field('name', 'Name', { autoComplete: 'name', maxLength: 150 })}
          {field('email', 'Email', { type: 'email', autoComplete: 'email', maxLength: 150 })}
          {field('password', 'Password', {
            type: 'password',
            autoComplete: isSignup ? 'new-password' : 'current-password',
            minLength: isSignup ? 8 : undefined,
            maxLength: 128,
          })}
          {isSignup && <p className="text-xs text-stone-500">At least 8 characters, not only numbers, and not a common password.</p>}
          {!isSignup && (
            <p className="text-sm">
              <Link href="/forgot-password" className="text-stone-600 dark:text-stone-400 underline underline-offset-2">Forgot your password?</Link>
            </p>
          )}
          {formError && <p className="text-sm text-red-600 dark:text-red-400" role="alert">{formError}</p>}
          <button type="submit" disabled={submitting} className={`${primaryButton} w-full`}>
            {submitting ? 'Please wait…' : isSignup ? 'Create account' : 'Sign in'}
          </button>
        </form>
        <p className="mt-6 text-sm text-stone-600 dark:text-stone-400">
          {isSignup ? 'Already have an account? ' : 'New here? '}
          <Link href={`${isSignup ? '/login' : '/signup'}?next=${encodeURIComponent(next)}`} className="font-semibold underline underline-offset-2">
            {isSignup ? 'Sign in' : 'Create an account'}
          </Link>
        </p>
        {!isSignup && <p className="mt-2 text-xs text-stone-500">Ordered as a guest? Your order emails have a link to each order.</p>}
      </div>
    </PageShell>
  );
}
