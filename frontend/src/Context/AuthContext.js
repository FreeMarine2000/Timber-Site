'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getSession, loginAccount, logoutAccount, registerAccount } from '@/lib/api';

const AuthContext = createContext();

// Who is signed in lives in an httpOnly session cookie; ask the server.
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | signed-in | signed-out

  const apply = useCallback((account) => {
    setUser(account || null);
    setStatus(account ? 'signed-in' : 'signed-out');
    return account || null;
  }, []);

  const refresh = useCallback(async () => apply((await getSession()).user), [apply]);

  useEffect(() => {
    let active = true;
    getSession()
      .then(({ user: account }) => { if (active) apply(account); })
      .catch(() => { if (active) apply(null); });
    return () => { active = false; };
  }, [apply]);

  const login = useCallback(async (credentials) => apply((await loginAccount(credentials)).user), [apply]);
  const register = useCallback(async (details) => apply((await registerAccount(details)).user), [apply]);

  const logout = useCallback(async () => {
    try {
      await logoutAccount();
    } finally {
      apply(null);
    }
  }, [apply]);

  const value = useMemo(
    () => ({ user, status, login, register, logout, refresh }),
    [user, status, login, register, logout, refresh],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
