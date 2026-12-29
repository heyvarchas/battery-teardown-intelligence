import { NOTIFICATION_CATEGORY_LABELS, type NotificationItem } from '@battery-teardown/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiClientError } from '../../api/batteries';
import {
  checkNotificationTarget,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../api/notifications';
import { useAuth } from '../../context/useAuth';
import { useNotifications } from '../../context/useNotifications';
import type { RouteId } from '../../navigation/routes';
import { ArrowRightIcon, BellIcon } from '../Icons';

interface NotificationBellMenuProps {
  onNavigate: (routeId: RouteId) => void;
  onBeforeOpen?: () => void;
}

const NOTIF_PANEL_ID = 'workspace-notifications-panel';

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function NotificationBellMenu({ onNavigate, onBeforeOpen }: NotificationBellMenuProps) {
  const { user, activeOrganization } = useAuth();
  const { unreadCount, setUnreadCount } = useNotifications();

  const [isOpen, setIsOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isMarkingAll, setIsMarkingAll] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const isOrgReady = Boolean(
    user &&
    activeOrganization &&
    activeOrganization.organizationStatus === 'ACTIVE' &&
    activeOrganization.membershipStatus === 'ACTIVE',
  );

  const loadRecent = useCallback(async () => {
    if (!isOrgReady) {
      setItems([]);
      return;
    }
    setIsLoading(true);
    setNotice(null);
    try {
      const res = await listNotifications({ page: 1, pageSize: 8, status: 'ALL' });
      setItems(res.items);
      setUnreadCount(res.unreadCount);
    } catch (error) {
      setNotice(error instanceof ApiClientError ? error.message : 'Unable to load notifications.');
    } finally {
      setIsLoading(false);
    }
  }, [isOrgReady, setUnreadCount]);

  useEffect(() => {
    setIsOpen(false);
    setItems([]);
    setNotice(null);
  }, [activeOrganization?.organizationId]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  if (!isOrgReady) {
    return null;
  }

  const handleToggle = () => {
    const next = !isOpen;
    if (next) {
      onBeforeOpen?.();
      void loadRecent();
    }
    setIsOpen(next);
  };

  const handleMarkRead = async (item: NotificationItem) => {
    if (item.readAt) return;
    setBusyId(item.id);
    try {
      const updated = await markNotificationRead(item.id);
      setItems((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
      setUnreadCount(Math.max(0, unreadCount - 1));
    } catch (error) {
      setNotice(
        error instanceof ApiClientError ? error.message : 'Failed to mark notification as read.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    setIsMarkingAll(true);
    setNotice(null);
    try {
      const res = await markAllNotificationsRead();
      const nowIso = new Date().toISOString();
      setItems((prev) => prev.map((n) => (n.readAt ? n : { ...n, readAt: nowIso })));
      setUnreadCount(res.unreadCount);
    } catch (error) {
      setNotice(
        error instanceof ApiClientError ? error.message : 'Failed to mark notifications as read.',
      );
    } finally {
      setIsMarkingAll(false);
    }
  };

  const handleOpenNotification = async (item: NotificationItem) => {
    setBusyId(item.id);
    setNotice(null);
    try {
      // Recheck resource permission and availability on the backend before navigating
      const target = await checkNotificationTarget(item.id);
      if (!item.readAt) {
        const updated = await markNotificationRead(item.id);
        setItems((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
        setUnreadCount(Math.max(0, unreadCount - 1));
      }

      if (target.accessible && target.route) {
        setIsOpen(false);
        onNavigate(target.route);
      } else {
        setNotice(target.message);
      }
    } catch (error) {
      setNotice(
        error instanceof ApiClientError
          ? error.message
          : 'Unable to open linked notification resource.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const badgeLabel = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <div ref={containerRef} className="account-menu-anchor">
      <button
        ref={triggerRef}
        type="button"
        className="os-icon-control os-bell-trigger"
        aria-label={
          unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications (no unread)'
        }
        aria-expanded={isOpen}
        aria-controls={NOTIF_PANEL_ID}
        title="Notifications"
        onClick={handleToggle}
      >
        <BellIcon className="os-btn-icon" />
        {unreadCount > 0 ? (
          <span className="os-bell-badge" aria-hidden="true">
            {badgeLabel}
          </span>
        ) : null}
      </button>

      {isOpen ? (
        <div
          id={NOTIF_PANEL_ID}
          role="region"
          aria-label="Recent notifications"
          className="account-popover notif-popover stack-3"
        >
          <div className="notif-popover-head">
            <div>
              <p className="type-heading-sm">Notifications</p>
              <p className="type-small">
                {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
              </p>
            </div>
            {unreadCount > 0 ? (
              <button
                type="button"
                className="btn-3d btn-3d--secondary btn-3d--sm"
                disabled={isMarkingAll}
                onClick={() => {
                  void handleMarkAllRead();
                }}
              >
                {isMarkingAll ? 'Marking...' : 'Mark all read'}
              </button>
            ) : null}
          </div>

          {notice ? (
            <div role="status" className="catalogue-alert">
              {notice}
            </div>
          ) : null}

          {isLoading ? (
            <p className="type-small" role="status">
              Loading notifications...
            </p>
          ) : items.length === 0 ? (
            <p className="type-small">No notifications for this workspace yet.</p>
          ) : (
            <ul className="notif-dropdown-list" role="list">
              {items.map((item) => {
                const isUnread = item.readAt === null;
                const isBusy = busyId === item.id;
                return (
                  <li
                    key={item.id}
                    className={`notif-dropdown-item${isUnread ? ' is-unread' : ''}`}
                  >
                    <button
                      type="button"
                      className="notif-item-open-btn"
                      disabled={isBusy}
                      onClick={() => {
                        void handleOpenNotification(item);
                      }}
                    >
                      <span className="notif-item-meta-row">
                        <span className="notif-cat-tag">
                          {NOTIFICATION_CATEGORY_LABELS[item.category]}
                        </span>
                        <span className="notif-time">{formatShortTime(item.createdAt)}</span>
                      </span>
                      <span className="notif-item-title">
                        {isUnread ? (
                          <span className="notif-unread-dot" aria-label="Unread" />
                        ) : null}
                        {item.title}
                      </span>
                      <span className="notif-item-msg">{item.message}</span>
                    </button>

                    {isUnread ? (
                      <button
                        type="button"
                        className="notif-inline-action"
                        disabled={isBusy}
                        onClick={() => {
                          void handleMarkRead(item);
                        }}
                      >
                        Mark read
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}

          <a
            href="#/activity"
            className="btn-3d btn-3d--secondary btn-3d--sm"
            onClick={(event) => {
              event.preventDefault();
              setIsOpen(false);
              onNavigate('activity');
            }}
          >
            <span>Open Activity Center</span>
            <ArrowRightIcon />
          </a>
        </div>
      ) : null}
    </div>
  );
}
