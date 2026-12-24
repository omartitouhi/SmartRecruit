import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { authApi, type RegisterRequest } from '../api/auth';
import { SESSION_EXPIRED_EVENT, tokenStore } from '../api/client';
import { disablePush } from '../lib/push';
import type { Account, TokenResponse } from '../types';
import { AuthContext, type AuthContextValue, type AuthStatus } from './context';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(() => (tokenStore.access ? 'loading' : 'anonymous'));
  const [account, setAccount] = useState<Account | null>(null);

  // Restore the session from the stored token on first load.
  useEffect(() => {
    if (!tokenStore.access) return;
    let cancelled = false;
    authApi
      .me()
      .then((me) => {
        if (cancelled) return;
        setAccount(me);
        setStatus('authenticated');
      })
      .catch(() => {
        if (cancelled) return;
        tokenStore.clear();
        setStatus('anonymous');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onExpired = () => {
      setAccount(null);
      setStatus('anonymous');
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, []);

  const start = useCallback(async (tokens: TokenResponse) => {
    tokenStore.set(tokens);
    try {
      const me = await authApi.me();
      setAccount(me);
      setStatus('authenticated');
      return me;
    } catch (error) {
      tokenStore.clear();
      throw error;
    }
  }, []);

  const login = useCallback(
    async (email: string, password: string, code?: string) =>
      start(await (code ? authApi.login(email.trim(), password, code) : authApi.login(email.trim(), password))),
    [start],
  );

  const loginWithProvider = useCallback(
    async (provider: string, code: string, state: string) => start(await authApi.oauthCallback(provider, code, state)),
    [start],
  );

  const register = useCallback(
    (request: RegisterRequest) => authApi.register({ ...request, email: request.email.trim() }),
    [],
  );

  const logout = useCallback(async () => {
    const refreshToken = tokenStore.refresh;
    tokenStore.clear();
    setAccount(null);
    setStatus('anonymous');
    void disablePush().catch(() => undefined); // this browser no longer receives the notifications of the account
    if (refreshToken) {
      // Revokes the refresh token server-side; the local session is already gone either way.
      await authApi.logout(refreshToken).catch(() => undefined);
    }
  }, []);

  const reloadAccount = useCallback(async () => {
    if (!tokenStore.access) return null;
    await authApi.refreshSession();
    const me = await authApi.me();
    setAccount(me);
    setStatus('authenticated');
    return me;
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ status, account, login, loginWithProvider, register, logout, reloadAccount }),
    [status, account, login, loginWithProvider, register, logout, reloadAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
