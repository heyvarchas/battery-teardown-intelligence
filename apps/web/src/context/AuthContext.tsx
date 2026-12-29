import {
  hasPermission,
  type AuthSessionResponse,
  type LoginInput,
  type Permission,
  type PublicUser,
  type RegisterInput,
  type UserOrganizationMembership,
} from '@battery-teardown/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { fetchCurrentSession, loginAccount, logoutAccount, registerAccount } from '../api/auth';
import { acceptOrganizationInvitation, switchOrganization } from '../api/organizations';
import { AuthContext, type AuthContextValue } from './useAuth';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [activeOrganization, setActiveOrganization] = useState<UserOrganizationMembership | null>(
    null,
  );
  const [memberships, setMemberships] = useState<UserOrganizationMembership[]>([]);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const applySession = useCallback((session: AuthSessionResponse | null) => {
    setUser(session?.user ?? null);
    setActiveOrganization(session?.activeOrganization ?? null);
    setMemberships(session?.memberships ?? []);
    setExpiresAt(session?.expiresAt ?? null);
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const session = await fetchCurrentSession();
      applySession(session);
    } catch {
      applySession(null);
    } finally {
      setIsLoading(false);
    }
  }, [applySession]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const login = useCallback(
    async (input: LoginInput): Promise<PublicUser> => {
      const session = await loginAccount(input);
      applySession(session);
      return session.user;
    },
    [applySession],
  );

  const register = useCallback(
    async (input: RegisterInput): Promise<PublicUser> => {
      const session = await registerAccount(input);
      applySession(session);
      return session.user;
    },
    [applySession],
  );

  const logout = useCallback(async () => {
    await logoutAccount();
    applySession(null);
  }, [applySession]);

  const switchOrg = useCallback(
    async (organizationId: string) => {
      const session = await switchOrganization(organizationId);
      applySession(session);
    },
    [applySession],
  );

  const acceptInvitation = useCallback(
    async (token: string) => {
      const session = await acceptOrganizationInvitation(token);
      applySession(session);
    },
    [applySession],
  );

  const can = useCallback(
    (permission: Permission): boolean => {
      if (!user || !activeOrganization) {
        return false;
      }
      if (
        activeOrganization.organizationStatus !== 'ACTIVE' ||
        activeOrganization.membershipStatus !== 'ACTIVE'
      ) {
        return false;
      }
      return hasPermission(activeOrganization.roles, permission);
    },
    [user, activeOrganization],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      activeOrganization,
      memberships,
      expiresAt,
      isLoading,
      login,
      register,
      logout,
      refreshSession,
      switchOrg,
      acceptInvitation,
      can,
    }),
    [
      user,
      activeOrganization,
      memberships,
      expiresAt,
      isLoading,
      login,
      register,
      logout,
      refreshSession,
      switchOrg,
      acceptInvitation,
      can,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
