import {
  platformAddOrganizationMemberSchema,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  ROLES,
  type AuditLogEntry,
  type OrganizationSummary,
  type Role,
} from '@battery-teardown/shared';
import { useCallback, useEffect, useState } from 'react';

import { ApiClientError } from '../../api/batteries';
import {
  addPlatformOrganizationMember,
  listPlatformAuditLogs,
  listPlatformOrganizations,
  reactivatePlatformOrganization,
  suspendPlatformOrganization,
} from '../../api/organizations';
import { useAuth } from '../../context/useAuth';

function formatDateTime(iso: string | null): string {
  if (!iso) return '--';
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

function formatAuditMetadataSummary(entry: AuditLogEntry): string | null {
  if (!entry.metadata) return null;
  if (entry.action === 'platform.organization_member_added') {
    const email =
      typeof entry.metadata.targetUserEmail === 'string' ? entry.metadata.targetUserEmail : null;
    const slug =
      typeof entry.metadata.organizationSlug === 'string' ? entry.metadata.organizationSlug : null;
    const roles = Array.isArray(entry.metadata.assignedRoles)
      ? entry.metadata.assignedRoles.filter((r): r is string => typeof r === 'string').join(', ')
      : null;
    const parts = [
      email ? `user ${email}` : null,
      slug ? `org ${slug}` : null,
      roles ? `roles [${roles}]` : null,
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(' · ') : null;
  }
  if (
    entry.action === 'platform.organization_suspended' &&
    typeof entry.metadata.reason === 'string'
  ) {
    return `reason: ${entry.metadata.reason}`;
  }
  return null;
}

export function PlatformAdminPanel() {
  const { user, activeOrganization, memberships, refreshSession, switchOrg } = useAuth();
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [suspendReasons, setSuspendReasons] = useState<Record<string, string>>({});
  const [busyOrgId, setBusyOrgId] = useState<string | null>(null);
  const [switchingOrgId, setSwitchingOrgId] = useState<string | null>(null);
  const [addMemberOrgId, setAddMemberOrgId] = useState<string | null>(null);
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRoles, setMemberRoles] = useState<Role[]>(['ADMINISTRATOR']);
  const [addingMember, setAddingMember] = useState(false);
  const [recentlyJoinedOrg, setRecentlyJoinedOrg] = useState<{ id: string; name: string } | null>(
    null,
  );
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

  const openAddMemberForm = (org: OrganizationSummary) => {
    if (addMemberOrgId === org.id) {
      setAddMemberOrgId(null);
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    setAddMemberOrgId(org.id);
    setMemberEmail('');
    setMemberRoles(org.memberCount === 0 ? ['ADMINISTRATOR'] : ['TECHNICIAN']);
  };

  const toggleMemberRole = (role: Role) => {
    setMemberRoles((prev) =>
      prev.includes(role) ? prev.filter((item) => item !== role) : [...prev, role],
    );
  };

  const handleAddMember = async (
    event: React.FormEvent<HTMLFormElement>,
    org: OrganizationSummary,
  ) => {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    setRecentlyJoinedOrg(null);

    const parsed = platformAddOrganizationMemberSchema.safeParse({
      email: memberEmail.trim(),
      roles: memberRoles,
    });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? 'Check member email and role selection.');
      return;
    }

    setAddingMember(true);
    try {
      const result = await addPlatformOrganizationMember(org.id, {
        email: parsed.data.email,
        roles: parsed.data.roles,
      });
      const roleLabels = result.membership.roles.map((role) => ROLE_LABELS[role]).join(', ');
      setStatusMessage(
        `Added ${result.user.email} to "${result.organization.name}" with organization role(s): ${roleLabels}.`,
      );
      if (user && result.user.id === user.id) {
        setRecentlyJoinedOrg({ id: result.organization.id, name: result.organization.name });
      }
      setAddMemberOrgId(null);
      setMemberEmail('');
      await Promise.all([refreshSession(), loadPlatformData()]);
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError
          ? error.message
          : 'Failed to add existing user to organization.',
      );
    } finally {
      setAddingMember(false);
    }
  };

  const handleSwitchWorkspace = async (orgId: string, orgName: string) => {
    setSwitchingOrgId(orgId);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await switchOrg(orgId);
      setRecentlyJoinedOrg(null);
      setStatusMessage(`Switched active workspace to "${orgName}".`);
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError ? error.message : 'Failed to switch active workspace.',
      );
    } finally {
      setSwitchingOrgId(null);
    }
  };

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
      if (addMemberOrgId === org.id) {
        setAddMemberOrgId(null);
      }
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
        <div role="status" className="demo-notice stack-2">
          <p>{statusMessage}</p>
          {recentlyJoinedOrg && activeOrganization?.organizationId !== recentlyJoinedOrg.id ? (
            <div className="form-actions">
              <button
                type="button"
                className="btn-3d btn-3d--primary btn-3d--sm"
                disabled={switchingOrgId === recentlyJoinedOrg.id}
                onClick={() => {
                  void handleSwitchWorkspace(recentlyJoinedOrg.id, recentlyJoinedOrg.name);
                }}
              >
                {switchingOrgId === recentlyJoinedOrg.id
                  ? 'Switching...'
                  : `Switch to ${recentlyJoinedOrg.name}`}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <section className="catalogue-panel stack-4">
        <div className="catalogue-panel-head">
          <div className="stack-1">
            <h2 className="type-heading-md">Platform organization directory</h2>
            <p className="type-small">
              Platform administration is strictly separated from tenant data. Only high-level
              organization metadata, status controls, and audited existing-user membership
              assignments are exposed here.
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
              const isAddFormOpen = addMemberOrgId === org.id;
              const myMembership = memberships.find((m) => m.organizationId === org.id) ?? null;
              const isActiveWorkspace = activeOrganization?.organizationId === org.id;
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
                      Suspended {formatDateTime(org.suspendedAt)} -- Reason: {org.suspensionReason}
                    </p>
                  ) : null}

                  {org.status === 'ACTIVE' ? (
                    <>
                      <div className="form-actions">
                        <button
                          type="button"
                          className="btn-3d btn-3d--secondary btn-3d--sm"
                          disabled={isBusy || addingMember}
                          aria-expanded={isAddFormOpen}
                          onClick={() => openAddMemberForm(org)}
                        >
                          {isAddFormOpen ? 'Cancel add member' : 'Add existing user'}
                        </button>
                        {myMembership?.membershipStatus === 'ACTIVE' && !isActiveWorkspace ? (
                          <button
                            type="button"
                            className="btn-3d btn-3d--primary btn-3d--sm"
                            disabled={switchingOrgId === org.id}
                            onClick={() => {
                              void handleSwitchWorkspace(org.id, org.name);
                            }}
                          >
                            {switchingOrgId === org.id ? 'Switching...' : 'Switch workspace'}
                          </button>
                        ) : null}
                      </div>

                      {isAddFormOpen ? (
                        <form
                          className="catalogue-panel stack-3"
                          onSubmit={(event) => {
                            void handleAddMember(event, org);
                          }}
                          noValidate
                        >
                          <div className="stack-1">
                            <p className="type-heading-sm">
                              Add existing user to {org.name} ({org.slug})
                            </p>
                            <p className="type-small">
                              Assigns organization-scoped roles only. Never grants Platform
                              Administrator privileges or modifies operational tenant records.
                            </p>
                          </div>

                          <div className="form-field">
                            <label
                              htmlFor={`platform-member-email-${org.id}`}
                              className="form-label"
                            >
                              Existing user email
                            </label>
                            <div className="org-suspend-row">
                              <input
                                id={`platform-member-email-${org.id}`}
                                type="email"
                                className="form-input"
                                placeholder="existing.user@example.com"
                                value={memberEmail}
                                disabled={addingMember}
                                onChange={(e) => setMemberEmail(e.target.value)}
                                required
                              />
                              {user ? (
                                <button
                                  type="button"
                                  className="btn-3d btn-3d--secondary btn-3d--sm"
                                  disabled={addingMember}
                                  onClick={() => setMemberEmail(user.email)}
                                >
                                  Use my email
                                </button>
                              ) : null}
                            </div>
                          </div>

                          <fieldset className="role-checkbox-grid">
                            <legend className="form-label">Organization-scoped roles</legend>
                            {ROLES.map((role) => {
                              const checkboxId = `platform-role-${org.id}-${role}`;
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
                                    checked={memberRoles.includes(role)}
                                    disabled={addingMember}
                                    onChange={() => toggleMemberRole(role)}
                                  />
                                  <span>{ROLE_LABELS[role]}</span>
                                </label>
                              );
                            })}
                          </fieldset>

                          <div className="form-actions">
                            <button
                              type="submit"
                              className="btn-3d btn-3d--primary btn-3d--sm"
                              disabled={addingMember}
                            >
                              {addingMember ? 'Adding...' : 'Add member'}
                            </button>
                            <button
                              type="button"
                              className="btn-3d btn-3d--secondary btn-3d--sm"
                              disabled={addingMember}
                              onClick={() => setAddMemberOrgId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      ) : null}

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
                    </>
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
            {auditLogs.map((entry) => {
              const summary = formatAuditMetadataSummary(entry);
              return (
                <li key={entry.id} className="audit-log-row">
                  <span className="audit-action">{entry.action}</span>
                  <span className="type-small">
                    {entry.actorDisplayName ?? entry.actorEmail ?? 'System'} · {entry.resourceType}
                    {summary ? ` · ${summary}` : ''}
                  </span>
                  <span className="setup-status-note">{formatDateTime(entry.createdAt)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
