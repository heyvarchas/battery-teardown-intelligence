import { useCallback, useEffect, useMemo, useState } from 'react';

import { fetchUnreadCount } from '../api/notifications';
import { useAuth } from './useAuth';
import { NotificationContext, type NotificationContextValue } from './useNotifications';

const POLL_INTERVAL_MS = 30_000;

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { user, activeOrganization } = useAuth();
  const [unreadCount, setUnreadCount] = useState(0);

  const canPoll = Boolean(
    user &&
    activeOrganization &&
    activeOrganization.organizationStatus === 'ACTIVE' &&
    activeOrganization.membershipStatus === 'ACTIVE',
  );

  const refreshUnreadCount = useCallback(async () => {
    if (!canPoll) {
      setUnreadCount(0);
      return;
    }
    try {
      const res = await fetchUnreadCount();
      setUnreadCount(res.unreadCount);
    } catch {
      // Non-blocking background refresh
    }
  }, [canPoll]);

  useEffect(() => {
    if (!canPoll) {
      setUnreadCount(0);
      return;
    }

    void refreshUnreadCount();

    const interval = window.setInterval(() => {
      void refreshUnreadCount();
    }, POLL_INTERVAL_MS);

    const handleFocus = () => {
      void refreshUnreadCount();
    };
    window.addEventListener('focus', handleFocus);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
    };
  }, [canPoll, activeOrganization?.organizationId, refreshUnreadCount]);

  const value = useMemo<NotificationContextValue>(
    () => ({
      unreadCount,
      refreshUnreadCount,
      setUnreadCount,
    }),
    [unreadCount, refreshUnreadCount],
  );

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}
