import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_LABELS,
  NOTIFICATION_EVENT_LABELS,
  type NotificationCategory,
  type NotificationItem,
  type NotificationPreferences,
  type NotificationReadFilter,
} from '@battery-teardown/shared';
import { useCallback, useEffect, useState } from 'react';

import { ApiClientError } from '../api/batteries';
import {
  checkNotificationTarget,
  dismissNotification,
  getNotificationPreferences,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  updateNotificationPreferences,
} from '../api/notifications';
import { AuthFormPanel } from '../components/auth/AuthFormPanel';
import { useAuth } from '../context/useAuth';
import { useNotifications } from '../context/useNotifications';
import { getRouteById, type RouteId } from '../navigation/routes';

interface ActivityCenterPageProps {
  onNavigate: (routeId: RouteId) => void;
}

type ActivityTab = 'inbox' | 'preferences';

const PAGE_SIZE = 15;

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ActivityCenterPage({ onNavigate }: ActivityCenterPageProps) {
  const route = getRouteById('activity');
  const { user, activeOrganization, isLoading: authLoading } = useAuth();
  const { unreadCount, setUnreadCount } = useNotifications();

  const [activeTab, setActiveTab] = useState<ActivityTab>('inbox');

  // Inbox state
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [statusFilter, setStatusFilter] = useState<NotificationReadFilter>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<NotificationCategory | 'ALL'>('ALL');
  const [inboxLoading, setInboxLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [inboxError, setInboxError] = useState<string | null>(null);
  const [inboxNotice, setInboxNotice] = useState<string | null>(null);

  // Preferences state
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [prefsLoading, setPrefsLoading] = useState(false);
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [prefsError, setPrefsError] = useState<string | null>(null);
  const [prefsStatus, setPrefsStatus] = useState<string | null>(null);

  const isOrgReady = Boolean(
    user &&
    activeOrganization &&
    activeOrganization.organizationStatus === 'ACTIVE' &&
    activeOrganization.membershipStatus === 'ACTIVE',
  );

  const loadInbox = useCallback(async () => {
    if (!isOrgReady) {
      setItems([]);
      setTotal(0);
      setHasMore(false);
      return;
    }
    setInboxLoading(true);
    setInboxError(null);
    try {
      const res = await listNotifications({
        page,
        pageSize: PAGE_SIZE,
        status: statusFilter,
        ...(categoryFilter !== 'ALL' ? { category: categoryFilter } : {}),
      });
      setItems(res.items);
      setTotal(res.total);
      setHasMore(res.hasMore);
      setUnreadCount(res.unreadCount);
    } catch (error) {
      setInboxError(
        error instanceof ApiClientError ? error.message : 'Failed to load notifications.',
      );
    } finally {
      setInboxLoading(false);
    }
  }, [isOrgReady, page, statusFilter, categoryFilter, setUnreadCount]);

  const loadPreferences = useCallback(async () => {
    if (!isOrgReady) {
      setPrefs(null);
      return;
    }
    setPrefsLoading(true);
    setPrefsError(null);
    try {
      const res = await getNotificationPreferences();
      setPrefs(res);
    } catch (error) {
      setPrefsError(
        error instanceof ApiClientError
          ? error.message
          : 'Failed to load notification preferences.',
      );
    } finally {
      setPrefsLoading(false);
    }
  }, [isOrgReady]);

  useEffect(() => {
    if (activeTab === 'inbox') {
      void loadInbox();
    } else {
      void loadPreferences();
    }
  }, [activeTab, loadInbox, loadPreferences]);

  const handleMarkRead = async (item: NotificationItem) => {
    if (item.readAt) return;
    setBusyId(item.id);
    setInboxError(null);
    setInboxNotice(null);
    try {
      const updated = await markNotificationRead(item.id);
      setItems((prev) => {
        if (statusFilter === 'UNREAD') {
          return prev.filter((n) => n.id !== updated.id);
        }
        return prev.map((n) => (n.id === updated.id ? updated : n));
      });
      if (statusFilter === 'UNREAD') {
        setTotal((t) => Math.max(0, t - 1));
      }
      setUnreadCount(Math.max(0, unreadCount - 1));
    } catch (error) {
      setInboxError(
        error instanceof ApiClientError ? error.message : 'Failed to mark notification as read.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDismiss = async (item: NotificationItem) => {
    setBusyId(item.id);
    setInboxError(null);
    setInboxNotice(null);
    try {
      await dismissNotification(item.id);
      setItems((prev) => prev.filter((n) => n.id !== item.id));
      setTotal((t) => Math.max(0, t - 1));
      if (!item.readAt) {
        setUnreadCount(Math.max(0, unreadCount - 1));
      }
    } catch (error) {
      setInboxError(
        error instanceof ApiClientError ? error.message : 'Failed to dismiss notification.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    setMarkingAll(true);
    setInboxError(null);
    setInboxNotice(null);
    try {
      const res = await markAllNotificationsRead(
        categoryFilter !== 'ALL' ? categoryFilter : undefined,
      );
      setUnreadCount(res.unreadCount);
      setInboxNotice(
        res.updatedCount > 0
          ? `Marked ${res.updatedCount} notification${res.updatedCount === 1 ? '' : 's'} as read.`
          : 'No unread notifications matched the current filter.',
      );
      await loadInbox();
    } catch (error) {
      setInboxError(
        error instanceof ApiClientError ? error.message : 'Failed to mark notifications as read.',
      );
    } finally {
      setMarkingAll(false);
    }
  };

  const handleOpenResource = async (item: NotificationItem) => {
    setBusyId(item.id);
    setInboxError(null);
    setInboxNotice(null);
    try {
      const target = await checkNotificationTarget(item.id);
      if (!item.readAt) {
        const updated = await markNotificationRead(item.id);
        setItems((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
        setUnreadCount(Math.max(0, unreadCount - 1));
      }

      if (target.accessible && target.route) {
        onNavigate(target.route);
      } else {
        setInboxNotice(target.message);
      }
    } catch (error) {
      setInboxError(
        error instanceof ApiClientError
          ? error.message
          : 'Unable to verify access to the linked resource.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleSavePreferences = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!prefs) return;
    setPrefsSaving(true);
    setPrefsError(null);
    setPrefsStatus(null);
    try {
      const updated = await updateNotificationPreferences({
        inAppEnabled: prefs.inAppEnabled,
        incidentAssigned: prefs.incidentAssigned,
        procedureSubmitted: prefs.procedureSubmitted,
        procedureReviewed: prefs.procedureReviewed,
        sessionAssigned: prefs.sessionAssigned,
        sessionStatusChanged: prefs.sessionStatusChanged,
        organizationInvitation: prefs.organizationInvitation,
      });
      setPrefs(updated);
      setPrefsStatus('Notification preferences saved for this workspace.');
    } catch (error) {
      setPrefsError(
        error instanceof ApiClientError ? error.message : 'Failed to save preferences.',
      );
    } finally {
      setPrefsSaving(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="catalogue-root stack-6">
      <header className="catalogue-header">
        <div className="stack-2">
          <h1 id="main-content" tabIndex={-1} className="type-heading">
            Activity Center
          </h1>
          <p className="type-lead">{route.summary}</p>
        </div>
        {isOrgReady ? (
          <div className="catalogue-badge-row">
            <span className="badge-pill">{unreadCount} unread</span>
          </div>
        ) : null}
      </header>

      {authLoading ? (
        <div className="catalogue-state-box" role="status" aria-busy="true">
          <p className="type-small">Checking active session...</p>
        </div>
      ) : !user ? (
        <AuthFormPanel />
      ) : !isOrgReady ? (
        <div role="alert" className="catalogue-alert">
          Select an active organization workspace in Settings to view notifications.
        </div>
      ) : (
        <div className="purple-tabs-section">
          <div role="tablist" aria-label="Activity Center sections" className="purple-tablist">
            <button
              id="activity-tab-inbox"
              type="button"
              role="tab"
              className="purple-tab"
              aria-selected={activeTab === 'inbox'}
              aria-controls="activity-tabpanel"
              onClick={() => setActiveTab('inbox')}
            >
              Inbox {unreadCount > 0 ? `(${unreadCount})` : ''}
            </button>
            <button
              id="activity-tab-preferences"
              type="button"
              role="tab"
              className="purple-tab"
              aria-selected={activeTab === 'preferences'}
              aria-controls="activity-tabpanel"
              onClick={() => setActiveTab('preferences')}
            >
              Preferences
            </button>
          </div>

          <div
            id="activity-tabpanel"
            role="tabpanel"
            aria-labelledby={`activity-tab-${activeTab}`}
            className="purple-tabpanel"
          >
            {activeTab === 'inbox' ? (
              <div className="stack-4">
                <div className="notif-toolbar">
                  <div className="notif-filters">
                    <div className="form-field">
                      <label htmlFor="notif-filter-status" className="form-label">
                        Status
                      </label>
                      <select
                        id="notif-filter-status"
                        className="form-input"
                        value={statusFilter}
                        onChange={(e) => {
                          setStatusFilter(e.target.value as NotificationReadFilter);
                          setPage(1);
                        }}
                      >
                        <option value="ALL">All</option>
                        <option value="UNREAD">Unread</option>
                        <option value="READ">Read</option>
                      </select>
                    </div>

                    <div className="form-field">
                      <label htmlFor="notif-filter-category" className="form-label">
                        Category
                      </label>
                      <select
                        id="notif-filter-category"
                        className="form-input"
                        value={categoryFilter}
                        onChange={(e) => {
                          setCategoryFilter(e.target.value as NotificationCategory | 'ALL');
                          setPage(1);
                        }}
                      >
                        <option value="ALL">All categories</option>
                        {NOTIFICATION_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {NOTIFICATION_CATEGORY_LABELS[cat]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="form-actions">
                    <button
                      type="button"
                      className="btn-3d btn-3d--secondary btn-3d--sm"
                      disabled={inboxLoading}
                      onClick={() => {
                        void loadInbox();
                      }}
                    >
                      Refresh
                    </button>
                    <button
                      type="button"
                      className="btn-3d btn-3d--primary btn-3d--sm"
                      disabled={markingAll || unreadCount === 0}
                      onClick={() => {
                        void handleMarkAllRead();
                      }}
                    >
                      {markingAll ? 'Marking...' : 'Mark all as read'}
                    </button>
                  </div>
                </div>

                {inboxError ? (
                  <div role="alert" className="catalogue-alert">
                    {inboxError}
                  </div>
                ) : null}

                {inboxNotice ? (
                  <div role="status" className="demo-notice">
                    {inboxNotice}
                  </div>
                ) : null}

                {inboxLoading ? (
                  <p className="type-small" role="status">
                    Loading activity feed...
                  </p>
                ) : items.length === 0 ? (
                  <div className="catalogue-state-box stack-2">
                    <p className="type-heading-sm">{route.emptyTitle}</p>
                    <p className="type-small">{route.emptyDescription}</p>
                  </div>
                ) : (
                  <>
                    <ul className="admin-user-list" role="list">
                      {items.map((item) => {
                        const isUnread = item.readAt === null;
                        const isBusy = busyId === item.id;
                        return (
                          <li
                            key={item.id}
                            className={`admin-user-card notif-card stack-2${isUnread ? ' is-unread' : ''}`}
                          >
                            <div className="admin-user-top">
                              <div className="catalogue-badge-row">
                                {isUnread ? (
                                  <span className="proc-status-badge proc-status--review">
                                    Unread
                                  </span>
                                ) : (
                                  <span className="proc-status-badge proc-status--archived">
                                    Read
                                  </span>
                                )}
                                <span className="role-badge">
                                  {NOTIFICATION_CATEGORY_LABELS[item.category]}
                                </span>
                                <span className="badge-pill">
                                  {NOTIFICATION_EVENT_LABELS[item.eventType]}
                                </span>
                              </div>
                              <span className="setup-status-note">
                                {formatDateTime(item.createdAt)}
                              </span>
                            </div>

                            <div className="stack-1">
                              <p className="type-heading-sm">{item.title}</p>
                              <p className="type-small">{item.message}</p>
                            </div>

                            <div className="form-actions">
                              {item.resourceType && item.resourceId ? (
                                <button
                                  type="button"
                                  className="btn-3d btn-3d--primary btn-3d--sm"
                                  disabled={isBusy}
                                  onClick={() => {
                                    void handleOpenResource(item);
                                  }}
                                >
                                  Open linked record
                                </button>
                              ) : null}
                              {isUnread ? (
                                <button
                                  type="button"
                                  className="btn-3d btn-3d--secondary btn-3d--sm"
                                  disabled={isBusy}
                                  onClick={() => {
                                    void handleMarkRead(item);
                                  }}
                                >
                                  Mark read
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="btn-3d btn-3d--secondary btn-3d--sm"
                                disabled={isBusy}
                                onClick={() => {
                                  void handleDismiss(item);
                                }}
                              >
                                Dismiss
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>

                    <div className="notif-pagination">
                      <span className="type-small">
                        Page {page} of {totalPages} ({total} total)
                      </span>
                      <div className="form-actions">
                        <button
                          type="button"
                          className="btn-3d btn-3d--secondary btn-3d--sm"
                          disabled={page <= 1 || inboxLoading}
                          onClick={() => setPage((p) => Math.max(1, p - 1))}
                        >
                          Previous
                        </button>
                        <button
                          type="button"
                          className="btn-3d btn-3d--secondary btn-3d--sm"
                          disabled={!hasMore || inboxLoading}
                          onClick={() => setPage((p) => p + 1)}
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="stack-4">
                <div className="stack-1">
                  <h2 className="type-heading-md">In-app notification preferences</h2>
                  <p className="type-small">
                    Preferences apply to {activeOrganization?.organizationName ?? 'this workspace'}.
                    Notifications are delivered in-app only; source audit logs are always preserved.
                  </p>
                </div>

                {prefsError ? (
                  <div role="alert" className="catalogue-alert">
                    {prefsError}
                  </div>
                ) : null}

                {prefsStatus ? (
                  <div role="status" className="demo-notice">
                    {prefsStatus}
                  </div>
                ) : null}

                {prefsLoading || !prefs ? (
                  <p className="type-small" role="status">
                    Loading preferences...
                  </p>
                ) : (
                  <form className="stack-4" onSubmit={handleSavePreferences}>
                    <label className="role-checkbox-item">
                      <input
                        type="checkbox"
                        checked={prefs.inAppEnabled}
                        onChange={(e) =>
                          setPrefs((prev) =>
                            prev ? { ...prev, inAppEnabled: e.target.checked } : prev,
                          )
                        }
                      />
                      <span>
                        <strong>Enable in-app notifications</strong> for this organization
                      </span>
                    </label>

                    <fieldset
                      className="role-checkbox-grid"
                      disabled={!prefs.inAppEnabled || prefsSaving}
                    >
                      <legend className="form-label">Event categories</legend>

                      <label className="role-checkbox-item">
                        <input
                          type="checkbox"
                          checked={prefs.incidentAssigned}
                          onChange={(e) =>
                            setPrefs((prev) =>
                              prev ? { ...prev, incidentAssigned: e.target.checked } : prev,
                            )
                          }
                        />
                        <span>Incident assigned or reassigned</span>
                      </label>

                      <label className="role-checkbox-item">
                        <input
                          type="checkbox"
                          checked={prefs.procedureSubmitted}
                          onChange={(e) =>
                            setPrefs((prev) =>
                              prev ? { ...prev, procedureSubmitted: e.target.checked } : prev,
                            )
                          }
                        />
                        <span>Procedure submitted for review</span>
                      </label>

                      <label className="role-checkbox-item">
                        <input
                          type="checkbox"
                          checked={prefs.procedureReviewed}
                          onChange={(e) =>
                            setPrefs((prev) =>
                              prev ? { ...prev, procedureReviewed: e.target.checked } : prev,
                            )
                          }
                        />
                        <span>Procedure approved or rejected</span>
                      </label>

                      <label className="role-checkbox-item">
                        <input
                          type="checkbox"
                          checked={prefs.sessionAssigned}
                          onChange={(e) =>
                            setPrefs((prev) =>
                              prev ? { ...prev, sessionAssigned: e.target.checked } : prev,
                            )
                          }
                        />
                        <span>Teardown session assigned or reassigned</span>
                      </label>

                      <label className="role-checkbox-item">
                        <input
                          type="checkbox"
                          checked={prefs.sessionStatusChanged}
                          onChange={(e) =>
                            setPrefs((prev) =>
                              prev ? { ...prev, sessionStatusChanged: e.target.checked } : prev,
                            )
                          }
                        />
                        <span>Teardown session status changes</span>
                      </label>

                      <label className="role-checkbox-item">
                        <input
                          type="checkbox"
                          checked={prefs.organizationInvitation}
                          onChange={(e) =>
                            setPrefs((prev) =>
                              prev ? { ...prev, organizationInvitation: e.target.checked } : prev,
                            )
                          }
                        />
                        <span>Organization invitations received</span>
                      </label>
                    </fieldset>

                    <div className="form-actions">
                      <button
                        type="submit"
                        className="btn-3d btn-3d--primary btn-3d--sm"
                        disabled={prefsSaving}
                      >
                        {prefsSaving ? 'Saving...' : 'Save preferences'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
