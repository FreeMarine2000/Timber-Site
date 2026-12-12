'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getMe, getToken, loginAccount, logoutAccount, registerAccount, setToken } from '@/lib/api';

const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | signed-in | signed-out

  useEffect(() => {
    let active = true;
    if (!getToken()) {
      setStatus('signed-out'); // eslint-disable-line react-hooks/set-state-in-effect -- reading browser storage after mount
      return undefined;
    }
    getMe()
      .then((me) => {
        if (!active) return;
        if (getToken()) {
          setUser(me);
          setStatus('signed-in');
        } else {
          setStatus('signed-out'); // the token had expired
        }
      })
      .catch(() => {
        if (active) setStatus('signed-out');
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const onExpired = () => {
      setUser(null);
      setStatus('signed-out');
    };
    window.addEventListener('timber-auth-expired', onExpired);
    return () => window.removeEventListener('timber-auth-expired', onExpired);
  }, []);

  const finish = useCallback(({ token, user: account }) => {
    setToken(token);
    setUser(account);
    setStatus('signed-in');
    return account;
  }, []);

  const login = useCallback(async (credentials) => finish(await loginAccount(credentials)), [finish]);
  const register = useCallback(async (details) => finish(await registerAccount(details)), [finish]);

  const logout = useCallback(async () => {
    try {
      await logoutAccount();
    } catch {
      // Signing out locally is enough if the server cannot be reached.
    }
    setToken('');
    setUser(null);
    setStatus('signed-out');
  }, []);

  const value = useMemo(() => ({ user, status, login, register, logout }), [user, status, login, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
