import type { AuditLogEntry, OrganizationSummary } from '@battery-teardown/shared';
import { useCallback, useEffect, useState } from 'react';

import { ApiClientError } from '../../api/batteries';
import {
  listPlatformAuditLogs,
  listPlatformOrganizations,
  reactivatePlatformOrganization,
  suspendPlatformOrganization,
} from '../../api/organizations';
import { useAuth } from '../../context/useAuth';

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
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

export function PlatformAdminPanel() {
  const { refreshSession } = useAuth();
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [suspendReasons, setSuspendReasons] = useState<Record<string, string>>({});
  const [busyOrgId, setBusyOrgId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadPlatformData = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const [orgsRes, logsRes] = await Promise.all([
        listPlatformOrganizations(),
        listPlatformAuditLogs(30),
      ]);
      setOrganizations(orgsRes.items);
      setAuditLogs(logsRes.items);
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError ? error.message : 'Failed to load platform metadata.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPlatformData();
  }, [loadPlatformData]);

  const handleSuspend = async (org: OrganizationSummary) => {
    const reason = (suspendReasons[org.id] ?? '').trim();
    if (reason.length < 5) {
      setErrorMessage('Enter a suspension reason of at least 5 characters.');
      return;
    }

    setBusyOrgId(org.id);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const updated = await suspendPlatformOrganization(org.id, reason);
      setOrganizations((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setSuspendReasons((prev) => ({ ...prev, [org.id]: '' }));
      setStatusMessage(`Suspended organization "${updated.name}".`);
      await Promise.all([refreshSession(), loadPlatformData()]);
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError ? error.message : 'Failed to suspend organization.',
      );
    } finally {
      setBusyOrgId(null);
    }
  };

  const handleReactivate = async (org: OrganizationSummary) => {
    setBusyOrgId(org.id);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const updated = await reactivatePlatformOrganization(org.id);
      setOrganizations((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setStatusMessage(`Reactivated organization "${updated.name}".`);
      await Promise.all([refreshSession(), loadPlatformData()]);
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError ? error.message : 'Failed to reactivate organization.',
      );
    } finally {
      setBusyOrgId(null);
    }
  };

  return (
    <div className="stack-6">
      {errorMessage ? (
        <div role="alert" className="catalogue-alert">
          {errorMessage}
        </div>
      ) : null}

      {statusMessage ? (
        <div role="status" className="demo-notice">
          {statusMessage}
        </div>
      ) : null}

      <section className="catalogue-panel stack-4">
        <div className="catalogue-panel-head">
          <div className="stack-1">
            <h2 className="type-heading-md">Platform organization directory</h2>
            <p className="type-small">
              Platform administration is strictly separated from tenant data. Only high-level
              organization metadata and status controls are exposed here.
            </p>
          </div>
          <button
            type="button"
            className="btn-3d btn-3d--secondary btn-3d--sm"
            onClick={() => {
              void loadPlatformData();
            }}
          >
            Refresh
          </button>
        </div>

        {loading ? (
          <p className="type-small" role="status">
            Loading organizations...
          </p>
        ) : organizations.length === 0 ? (
          <p className="type-small">No organizations found.</p>
        ) : (
          <ul className="admin-user-list" role="list">
            {organizations.map((org) => {
              const isBusy = busyOrgId === org.id;
              return (
                <li key={org.id} className="admin-user-card stack-3">
                  <div className="admin-user-top">
                    <div className="stack-1">
                      <p className="type-heading-sm">
                        {org.name} {org.isDemo ? <span className="demo-badge">DEMO</span> : null}
                      </p>
                      <p className="type-small">
                        <span className="proc-hash">{org.slug}</span> · {org.memberCount} member
                        {org.memberCount === 1 ? '' : 's'} · Created {formatDateTime(org.createdAt)}
                      </p>
                    </div>
                    <span
                      className={`proc-status-badge ${
                        org.status === 'ACTIVE' ? 'proc-status--approved' : 'proc-status--rejected'
                      }`}
                    >
                      {org.status}
                    </span>
                  </div>

                  {org.status === 'SUSPENDED' && org.suspensionReason ? (
                    <p className="type-small">
                      Suspended {formatDateTime(org.suspendedAt)} — Reason: {org.suspensionReason}
                    </p>
                  ) : null}

                  {org.status === 'ACTIVE' ? (
                    <div className="org-suspend-row">
                      <label htmlFor={`suspend-reason-${org.id}`} className="sr-only">
                        Suspension reason for {org.name}
                      </label>
                      <input
                        id={`suspend-reason-${org.id}`}
                        type="text"
                        className="form-input"
                        placeholder="Mandatory suspension reason (min 5 chars)"
                        value={suspendReasons[org.id] ?? ''}
                        disabled={isBusy}
                        onChange={(e) =>
                          setSuspendReasons((prev) => ({ ...prev, [org.id]: e.target.value }))
                        }
                      />
                      <button
                        type="button"
                        className="btn-3d btn-3d--danger btn-3d--sm"
                        disabled={isBusy}
                        onClick={() => {
                          void handleSuspend(org);
                        }}
                      >
                        {isBusy ? 'Working...' : 'Suspend'}
                      </button>
                    </div>
                  ) : (
                    <div className="form-actions">
                      <button
                        type="button"
                        className="btn-3d btn-3d--primary btn-3d--sm"
                        disabled={isBusy}
                        onClick={() => {
                          void handleReactivate(org);
                        }}
                      >
                        {isBusy ? 'Working...' : 'Reactivate organization'}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="catalogue-panel stack-4">
        <div className="stack-1">
          <h2 className="type-heading-md">Platform-level audit log</h2>
          <p className="type-small">
            Shows platform-scoped governance events only. Organization-private audit entries remain
            isolated within each tenant.
          </p>
        </div>

        {auditLogs.length === 0 ? (
          <p className="type-small">No platform-level audit events recorded yet.</p>
        ) : (
          <ul className="audit-log-list" role="list">
            {auditLogs.map((entry) => (
              <li key={entry.id} className="audit-log-row">
                <span className="audit-action">{entry.action}</span>
                <span className="type-small">
                  {entry.actorDisplayName ?? entry.actorEmail ?? 'System'} · {entry.resourceType}
                </span>
                <span className="setup-status-note">{formatDateTime(entry.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
