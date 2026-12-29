import type {
  LoginInput,
  Permission,
  PublicUser,
  RegisterInput,
  UserOrganizationMembership,
} from '@battery-teardown/shared';
import { createContext, useContext } from 'react';

export interface AuthContextValue {
  user: PublicUser | null;
  activeOrganization: UserOrganizationMembership | null;
  memberships: UserOrganizationMembership[];
  expiresAt: string | null;
  isLoading: boolean;
  login: (input: LoginInput) => Promise<PublicUser>;
  register: (input: RegisterInput) => Promise<PublicUser>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  switchOrg: (organizationId: string) => Promise<void>;
  acceptInvitation: (token: string) => Promise<void>;
  can: (permission: Permission) => boolean;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return context;
}
