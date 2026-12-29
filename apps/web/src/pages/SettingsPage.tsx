import {
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  ROLES,
  type AuditLogEntry,
  type PublicUser,
  type Role,
} from '@battery-teardown/shared';
import { useCallback, useEffect, useState } from 'react';

import { listAuditLogs, listUsers, updateUserRoles, updateUserStatus } from '../api/auth';
import { ApiClientError } from '../api/batteries';
import { AuthFormPanel } from '../components/auth/AuthFormPanel';
import { useAuth } from '../context/useAuth';
import { getRouteById } from '../navigation/routes';

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function SettingsPage() {
  const route = getRouteById('settings');
  const { user, expiresAt, isLoading: authLoading, logout, refreshSession, can } = useAuth();

  const [users, setUsers] = useState<PublicUser[]>([]);
  const [roleDrafts, setRoleDrafts] = useState<Record<string, Role[]>>({});
  const [usersLoading, setUsersLoading] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [adminStatus, setAdminStatus] = useState<string | null>(null);
  const [savingUserId, setSavingUserId] = useState<string | null>(null);

  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  const canManageUsers = can('users:manage');
  const canReadAudit = can('audit:read');

  const loadAdminData = useCallback(async () => {
    if (canManageUsers) {
      setUsersLoading(true);
      setAdminError(null);
      try {
        const result = await listUsers();
        setUsers(result.items);
        const drafts: Record<string, Role[]> = {};
        for (const item of result.items) {
          drafts[item.id] = [...item.roles];
        }
        setRoleDrafts(drafts);
      } catch (error) {
        setAdminError(error instanceof ApiClientError ? error.message : 'Failed to load users.');
      } finally {
        setUsersLoading(false);
      }
    }

    if (canReadAudit) {
      setAuditLoading(true);
      try {
        const result = await listAuditLogs(20);
        setAuditLogs(result.items);
      } catch {
        // Non-blocking for audit display
      } finally {
        setAuditLoading(false);
      }
    }
  }, [canManageUsers, canReadAudit]);

  useEffect(() => {
    if (user && (canManageUsers || canReadAudit)) {
      void loadAdminData();
    } else {
      setUsers([]);
      setAuditLogs([]);
    }
  }, [user, canManageUsers, canReadAudit, loadAdminData]);

  const toggleDraftRole = (userId: string, role: Role) => {
    setAdminError(null);
    setAdminStatus(null);
    setRoleDrafts((prev) => {
      const current = prev[userId] ?? [];
      const exists = current.includes(role);
      const next = exists ? current.filter((r) => r !== role) : [...current, role];
      return { ...prev, [userId]: next };
    });
  };

  const handleSaveRoles = async (targetUser: PublicUser) => {
    const nextRoles = roleDrafts[targetUser.id] ?? [];
    if (nextRoles.length === 0) {
      setAdminError('Each user must hold at least one role.');
      return;
    }

    setSavingUserId(targetUser.id);
    setAdminError(null);
    setAdminStatus(null);
    try {
      const updated = await updateUserRoles(targetUser.id, nextRoles);
      setUsers((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setRoleDrafts((prev) => ({ ...prev, [updated.id]: [...updated.roles] }));
      setAdminStatus(`Updated roles for ${updated.displayName}.`);
      if (user && updated.id === user.id) {
        await refreshSession();
      }
      if (canReadAudit) {
        const logs = await listAuditLogs(20);
        setAuditLogs(logs.items);
      }
    } catch (error) {
      setAdminError(
        error instanceof ApiClientError ? error.message : 'Failed to update user roles.',
      );
    } finally {
      setSavingUserId(null);
    }
  };

  const handleToggleUserStatus = async (targetUser: PublicUser) => {
    setSavingUserId(targetUser.id);
    setAdminError(null);
    setAdminStatus(null);
    try {
      const updated = await updateUserStatus(targetUser.id, !targetUser.isActive);
      setUsers((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setAdminStatus(
        `${updated.displayName} has been ${updated.isActive ? 'reactivated' : 'deactivated'}.`,
      );
      if (canReadAudit) {
        const logs = await listAuditLogs(20);
        setAuditLogs(logs.items);
      }
    } catch (error) {
      setAdminError(
        error instanceof ApiClientError ? error.message : 'Failed to update account status.',
      );
    } finally {
      setSavingUserId(null);
    }
  };

  return (
    <div className="catalogue-root stack-6">
      <header className="catalogue-header">
        <div className="stack-2">
          <h1 id="main-content" tabIndex={-1} className="type-heading">
            {route.label}
          </h1>
          <p className="type-lead">
            Manage authentication, active session details, and role-based access control.
          </p>
        </div>

        {user ? (
          <button
            type="button"
            className="btn-3d btn-3d--secondary"
            onClick={() => {
              void logout();
            }}
          >
            Sign out
          </button>
        ) : null}
      </header>

      {authLoading ? (
        <div className="catalogue-state-box" role="status" aria-busy="true">
          <p className="type-small">Checking active session...</p>
        </div>
      ) : !user ? (
        <AuthFormPanel />
      ) : (
        <div className="stack-6">
          {/* Active User Profile & Permissions */}
          <section className="catalogue-panel stack-4">
            <div className="catalogue-panel-head">
              <div className="stack-1">
                <h2 className="type-heading-md">{user.displayName}</h2>
                <p className="type-small">{user.email}</p>
              </div>
              <span className="badge-pill">Active session</span>
            </div>

            <div className="stack-2">
              <h3 className="type-label">Assigned roles</h3>
              <div className="catalogue-badge-row">
                {user.roles.map((role) => (
                  <span key={role} className="role-badge">
                    {ROLE_LABELS[role]}
                  </span>
                ))}
              </div>
            </div>

            <dl className="detail-list">
              <div className="detail-row">
                <dt className="detail-term">Session expires</dt>
                <dd className="detail-value">{expiresAt ? formatDateTime(expiresAt) : 'Active'}</dd>
              </div>
              <div className="detail-row">
                <dt className="detail-term">Effective permissions</dt>
                <dd className="detail-value">{user.permissions.join(', ')}</dd>
              </div>
            </dl>
          </section>

          {/* Administrator User & Role Management */}
          {canManageUsers ? (
            <section className="catalogue-panel stack-4">
              <div className="catalogue-panel-head">
                <div className="stack-1">
                  <h2 className="type-heading-md">User and role management</h2>
                  <p className="type-small">
                    Assign one or more roles per user. Permissions are enforced on the backend.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-3d btn-3d--secondary btn-3d--sm"
                  onClick={() => {
                    void loadAdminData();
                  }}
                >
                  Refresh
                </button>
              </div>

              {adminError ? (
                <div role="alert" className="catalogue-alert">
                  {adminError}
                </div>
              ) : null}

              {adminStatus ? (
                <div role="status" className="demo-notice">
                  {adminStatus}
                </div>
              ) : null}

              {usersLoading ? (
                <p className="type-small" role="status">
                  Loading workspace users...
                </p>
              ) : (
                <ul className="admin-user-list" role="list">
                  {users.map((item) => {
                    const draft = roleDrafts[item.id] ?? item.roles;
                    const isSaving = savingUserId === item.id;
                    return (
                      <li key={item.id} className="admin-user-card stack-3">
                        <div className="admin-user-top">
                          <div>
                            <p className="type-heading-sm">
                              {item.displayName}{' '}
                              {item.id === user.id ? <span className="badge-pill">You</span> : null}
                            </p>
                            <p className="type-small">{item.email}</p>
                          </div>
                          <span className="badge-pill">
                            {item.isActive ? 'Active' : 'Deactivated'}
                          </span>
                        </div>

                        <fieldset className="role-checkbox-grid">
                          <legend className="sr-only">Roles for {item.displayName}</legend>
                          {ROLES.map((role) => {
                            const checkboxId = `role-${item.id}-${role}`;
                            const checked = draft.includes(role);
                            return (
                              <label
                                key={role}
                                htmlFor={checkboxId}
                                className="role-checkbox-item"
                                title={ROLE_DESCRIPTIONS[role]}
                              >
                                <input
                                  id={checkboxId}
                                  type="checkbox"
                                  checked={checked}
                                  disabled={isSaving}
                                  onChange={() => toggleDraftRole(item.id, role)}
                                />
                                <span>{ROLE_LABELS[role]}</span>
                              </label>
                            );
                          })}
                        </fieldset>

                        <div className="form-actions">
                          <button
                            type="button"
                            className="btn-3d btn-3d--primary btn-3d--sm"
                            disabled={isSaving}
                            onClick={() => {
                              void handleSaveRoles(item);
                            }}
                          >
                            {isSaving ? 'Saving...' : 'Save roles'}
                          </button>
                          <button
                            type="button"
                            className="btn-3d btn-3d--secondary btn-3d--sm"
                            disabled={isSaving}
                            onClick={() => {
                              void handleToggleUserStatus(item);
                            }}
                          >
                            {item.isActive ? 'Deactivate' : 'Reactivate'}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ) : null}

          {/* Acting User Audit Trail */}
          {canReadAudit ? (
            <section className="catalogue-panel stack-4">
              <div className="catalogue-panel-head">
                <div className="stack-1">
                  <h2 className="type-heading-md">Recent activity log</h2>
                  <p className="type-small">
                    Recorded acting users for authentication, administration, and catalogue changes.
                  </p>
                </div>
              </div>

              {auditLoading ? (
                <p className="type-small" role="status">
                  Loading audit log...
                </p>
              ) : auditLogs.length === 0 ? (
                <p className="type-small">No audit entries recorded yet.</p>
              ) : (
                <ul className="audit-log-list" role="list">
                  {auditLogs.map((entry) => (
                    <li key={entry.id} className="audit-log-row">
                      <span className="audit-action">{entry.action}</span>
                      <span className="type-small">
                        {entry.actorDisplayName ?? entry.actorEmail ?? 'System'} ·{' '}
                        {entry.resourceType}
                      </span>
                      <span className="setup-status-note">{formatDateTime(entry.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
