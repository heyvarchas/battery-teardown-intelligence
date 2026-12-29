import {
  hasPermission,
  type LoginInput,
  type Permission,
  type PublicUser,
  type RegisterInput,
} from '@battery-teardown/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { fetchCurrentSession, loginAccount, logoutAccount, registerAccount } from '../api/auth';
import { AuthContext, type AuthContextValue } from './useAuth';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    try {
      const session = await fetchCurrentSession();
      setUser(session?.user ?? null);
      setExpiresAt(session?.expiresAt ?? null);
    } catch {
      setUser(null);
      setExpiresAt(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const login = useCallback(async (input: LoginInput): Promise<PublicUser> => {
    const session = await loginAccount(input);
    setUser(session.user);
    setExpiresAt(session.expiresAt);
    return session.user;
  }, []);

  const register = useCallback(async (input: RegisterInput): Promise<PublicUser> => {
    const session = await registerAccount(input);
    setUser(session.user);
    setExpiresAt(session.expiresAt);
    return session.user;
  }, []);

  const logout = useCallback(async () => {
    await logoutAccount();
    setUser(null);
    setExpiresAt(null);
  }, []);

  const can = useCallback(
    (permission: Permission): boolean => {
      if (!user) {
        return false;
      }
      return hasPermission(user.roles, permission);
    },
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      expiresAt,
      isLoading,
      login,
      register,
      logout,
      refreshSession,
      can,
    }),
    [user, expiresAt, isLoading, login, register, logout, refreshSession, can],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
