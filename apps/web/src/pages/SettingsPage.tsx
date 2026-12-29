import { ROLE_LABELS, type AuditLogEntry } from '@battery-teardown/shared';
import { useCallback, useEffect, useState } from 'react';

import { listAuditLogs } from '../api/auth';
import { AuthFormPanel } from '../components/auth/AuthFormPanel';
import { InvitationsPanel } from '../components/organizations/InvitationsPanel';
import { PlatformAdminPanel } from '../components/organizations/PlatformAdminPanel';
import { WorkspacePanel } from '../components/organizations/WorkspacePanel';
import { useAuth } from '../context/useAuth';
import { getRouteById } from '../navigation/routes';

type SettingsTab = 'workspace' | 'invitations' | 'account' | 'platform';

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
  const { user, activeOrganization, expiresAt, isLoading: authLoading, logout, can } = useAuth();

  const [activeTab, setActiveTab] = useState<SettingsTab>('workspace');
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  const canReadAudit = can('audit:read');

  const loadAuditLogs = useCallback(async () => {
    if (!canReadAudit) {
      setAuditLogs([]);
      return;
    }
    setAuditLoading(true);
    try {
      const result = await listAuditLogs(25);
      setAuditLogs(result.items);
    } catch {
      // Non-blocking for audit display
    } finally {
      setAuditLoading(false);
    }
  }, [canReadAudit]);

  useEffect(() => {
    if (user && activeTab === 'account' && canReadAudit) {
      void loadAuditLogs();
    }
  }, [user, activeTab, canReadAudit, loadAuditLogs]);

  const effectiveTab: SettingsTab =
    activeTab === 'platform' && !user?.isPlatformAdmin ? 'workspace' : activeTab;

  return (
    <div className="catalogue-root stack-6">
      <header className="catalogue-header">
        <div className="stack-2">
          <h1 id="main-content" tabIndex={-1} className="type-heading">
            {route.label} &amp; Organizations
          </h1>
          <p className="type-lead">
            Manage organizations, workspace switching, invitations, organization-scoped roles, and
            account security.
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
        <div className="purple-tabs-section">
          <div
            role="tablist"
            aria-label="Organization and settings sections"
            className="purple-tablist"
          >
            <button
              id="settings-tab-workspace"
              type="button"
              role="tab"
              className="purple-tab"
              aria-selected={effectiveTab === 'workspace'}
              aria-controls="settings-tabpanel"
              onClick={() => setActiveTab('workspace')}
            >
              Workspace &amp; Members
            </button>
            <button
              id="settings-tab-invitations"
              type="button"
              role="tab"
              className="purple-tab"
              aria-selected={effectiveTab === 'invitations'}
              aria-controls="settings-tabpanel"
              onClick={() => setActiveTab('invitations')}
            >
              Invitations
            </button>
            <button
              id="settings-tab-account"
              type="button"
              role="tab"
              className="purple-tab"
              aria-selected={effectiveTab === 'account'}
              aria-controls="settings-tabpanel"
              onClick={() => setActiveTab('account')}
            >
              Account &amp; Audit
            </button>
            {user.isPlatformAdmin ? (
              <button
                id="settings-tab-platform"
                type="button"
                role="tab"
                className="purple-tab"
                aria-selected={effectiveTab === 'platform'}
                aria-controls="settings-tabpanel"
                onClick={() => setActiveTab('platform')}
              >
                Platform Admin
              </button>
            ) : null}
          </div>

          <div
            id="settings-tabpanel"
            role="tabpanel"
            aria-labelledby={`settings-tab-${effectiveTab}`}
            className="purple-tabpanel"
          >
            {effectiveTab === 'workspace' ? (
              <WorkspacePanel />
            ) : effectiveTab === 'invitations' ? (
              <InvitationsPanel />
            ) : effectiveTab === 'platform' && user.isPlatformAdmin ? (
              <PlatformAdminPanel />
            ) : (
              <div className="stack-6">
                {/* Active User Profile & Organization-Scoped Permissions */}
                <section className="catalogue-panel stack-4">
                  <div className="catalogue-panel-head">
                    <div className="stack-1">
                      <h2 className="type-heading-md">{user.displayName}</h2>
                      <p className="type-small">{user.email}</p>
                    </div>
                    <div className="catalogue-badge-row">
                      {user.isPlatformAdmin ? (
                        <span className="role-badge">Platform Administrator</span>
                      ) : null}
                      <span className="badge-pill">Active session</span>
                    </div>
                  </div>

                  <div className="stack-2">
                    <h3 className="type-label">
                      Active organization roles{' '}
                      {activeOrganization ? `(${activeOrganization.organizationName})` : ''}
                    </h3>
                    <div className="catalogue-badge-row">
                      {user.roles.length > 0 ? (
                        user.roles.map((role) => (
                          <span key={role} className="role-badge">
                            {ROLE_LABELS[role]}
                          </span>
                        ))
                      ) : (
                        <span className="type-small">No active roles in current organization.</span>
                      )}
                    </div>
                  </div>

                  <dl className="detail-list">
                    <div className="detail-row">
                      <dt className="detail-term">Active organization</dt>
                      <dd className="detail-value">
                        {activeOrganization
                          ? `${activeOrganization.organizationName} (${activeOrganization.organizationStatus})`
                          : 'None selected'}
                      </dd>
                    </div>
                    <div className="detail-row">
                      <dt className="detail-term">Session expires</dt>
                      <dd className="detail-value">
                        {expiresAt ? formatDateTime(expiresAt) : 'Active'}
                      </dd>
                    </div>
                    <div className="detail-row">
                      <dt className="detail-term">Effective permissions</dt>
                      <dd className="detail-value">
                        {user.permissions.length > 0 ? user.permissions.join(', ') : 'None'}
                      </dd>
                    </div>
                  </dl>
                </section>

                {/* Organization-Scoped Audit Trail */}
                {canReadAudit ? (
                  <section className="catalogue-panel stack-4">
                    <div className="catalogue-panel-head">
                      <div className="stack-1">
                        <h2 className="type-heading-md">Organization audit log</h2>
                        <p className="type-small">
                          Recorded actions scoped strictly to{' '}
                          {activeOrganization?.organizationName ?? 'the active organization'}.
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn-3d btn-3d--secondary btn-3d--sm"
                        onClick={() => {
                          void loadAuditLogs();
                        }}
                      >
                        Refresh
                      </button>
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
                            <span className="setup-status-note">
                              {formatDateTime(entry.createdAt)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                ) : null}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
