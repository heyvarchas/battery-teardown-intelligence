import {
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  ROLES,
  createOrganizationSchema,
  updateOrganizationSchema,
  type OrganizationMember,
  type OrganizationSummary,
  type Role,
} from '@battery-teardown/shared';
import { useCallback, useEffect, useState } from 'react';

import { ApiClientError } from '../../api/batteries';
import {
  createOrganization,
  getCurrentOrganization,
  listOrganizationMembers,
  removeOrganizationMember,
  updateCurrentOrganization,
  updateMemberRoles,
  updateMemberStatus,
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

function slugifyName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function WorkspacePanel() {
  const { user, activeOrganization, memberships, refreshSession, switchOrg, can } = useAuth();

  const [orgDetails, setOrgDetails] = useState<OrganizationSummary | null>(null);
  const [orgLoading, setOrgLoading] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [savingOrg, setSavingOrg] = useState(false);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [newDescription, setNewDescription] = useState('');
  const [newIsDemo, setNewIsDemo] = useState(false);
  const [creatingOrg, setCreatingOrg] = useState(false);

  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [roleDrafts, setRoleDrafts] = useState<Record<string, Role[]>>({});
  const [membersLoading, setMembersLoading] = useState(false);
  const [savingMemberId, setSavingMemberId] = useState<string | null>(null);
  const [switchingOrgId, setSwitchingOrgId] = useState<string | null>(null);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const canManageOrg = can('users:manage');

  const loadWorkspace = useCallback(async () => {
    if (!activeOrganization || activeOrganization.organizationStatus !== 'ACTIVE') {
      setOrgDetails(null);
      setMembers([]);
      return;
    }

    setOrgLoading(true);
    setErrorMessage(null);
    try {
      const current = await getCurrentOrganization();
      setOrgDetails(current);
      setEditName(current.name);
      setEditDescription(current.description ?? '');
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError ? error.message : 'Failed to load organization details.',
      );
    } finally {
      setOrgLoading(false);
    }

    if (canManageOrg) {
      setMembersLoading(true);
      try {
        const result = await listOrganizationMembers();
        setMembers(result.items);
        const drafts: Record<string, Role[]> = {};
        for (const member of result.items) {
          drafts[member.userId] = [...member.roles];
        }
        setRoleDrafts(drafts);
      } catch (error) {
        setErrorMessage(
          error instanceof ApiClientError ? error.message : 'Failed to load organization members.',
        );
      } finally {
        setMembersLoading(false);
      }
    } else {
      setMembers([]);
    }
  }, [activeOrganization, canManageOrg]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const handleSaveOrgSettings = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    const parsed = updateOrganizationSchema.safeParse({
      name: editName,
      description: editDescription,
    });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? 'Invalid organization settings.');
      return;
    }

    setSavingOrg(true);
    try {
      const updated = await updateCurrentOrganization({
        name: editName,
        description: editDescription,
      });
      setOrgDetails(updated);
      setEditName(updated.name);
      setEditDescription(updated.description ?? '');
      await refreshSession();
      setStatusMessage(`Updated workspace "${updated.name}".`);
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError ? error.message : 'Failed to update workspace settings.',
      );
    } finally {
      setSavingOrg(false);
    }
  };

  const handleCreateOrg = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    const parsed = createOrganizationSchema.safeParse({
      name: newName,
      slug: newSlug,
      description: newDescription,
      isDemo: newIsDemo,
    });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? 'Check organization fields.');
      return;
    }

    setCreatingOrg(true);
    try {
      const created = await createOrganization({
        name: newName,
        slug: newSlug,
        description: newDescription,
        isDemo: newIsDemo,
      });
      setNewName('');
      setNewSlug('');
      setSlugTouched(false);
      setNewDescription('');
      setNewIsDemo(false);
      setShowCreateForm(false);
      await refreshSession();
      setStatusMessage(
        `Created and switched to "${created.organization.name}" (${created.organization.slug}).`,
      );
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError ? error.message : 'Failed to create organization.',
      );
    } finally {
      setCreatingOrg(false);
    }
  };

  const handleSwitchOrg = async (organizationId: string) => {
    setErrorMessage(null);
    setStatusMessage(null);
    setSwitchingOrgId(organizationId);
    try {
      await switchOrg(organizationId);
      setStatusMessage('Switched active workspace.');
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError ? error.message : 'Unable to switch organization.',
      );
    } finally {
      setSwitchingOrgId(null);
    }
  };

  const toggleDraftRole = (userId: string, role: Role) => {
    setErrorMessage(null);
    setStatusMessage(null);
    setRoleDrafts((prev) => {
      const current = prev[userId] ?? [];
      const next = current.includes(role) ? current.filter((r) => r !== role) : [...current, role];
      return { ...prev, [userId]: next };
    });
  };

  const handleSaveMemberRoles = async (member: OrganizationMember) => {
    const nextRoles = roleDrafts[member.userId] ?? [];
    if (nextRoles.length === 0) {
      setErrorMessage('Each organization member must hold at least one role.');
      return;
    }

    setSavingMemberId(member.userId);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const updated = await updateMemberRoles(member.userId, nextRoles);
      setMembers((prev) => prev.map((m) => (m.userId === updated.userId ? updated : m)));
      setRoleDrafts((prev) => ({ ...prev, [updated.userId]: [...updated.roles] }));
      setStatusMessage(`Updated roles for ${updated.displayName}.`);
      if (user && updated.userId === user.id) {
        await refreshSession();
      }
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError ? error.message : 'Failed to update member roles.',
      );
    } finally {
      setSavingMemberId(null);
    }
  };

  const handleToggleMemberStatus = async (member: OrganizationMember) => {
    const nextStatus = member.membershipStatus === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    setSavingMemberId(member.userId);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const updated = await updateMemberStatus(member.userId, nextStatus);
      setMembers((prev) => prev.map((m) => (m.userId === updated.userId ? updated : m)));
      setStatusMessage(
        `${updated.displayName} membership is now ${updated.membershipStatus.toLowerCase()}.`,
      );
      if (user && updated.userId === user.id) {
        await refreshSession();
      }
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError ? error.message : 'Failed to update membership status.',
      );
    } finally {
      setSavingMemberId(null);
    }
  };

  const handleRemoveMember = async (member: OrganizationMember) => {
    setSavingMemberId(member.userId);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await removeOrganizationMember(member.userId);
      setMembers((prev) => prev.filter((m) => m.userId !== member.userId));
      setStatusMessage(`Removed ${member.displayName} from this organization.`);
      await loadWorkspace();
    } catch (error) {
      setErrorMessage(error instanceof ApiClientError ? error.message : 'Failed to remove member.');
    } finally {
      setSavingMemberId(null);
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

      {/* Organizations Switcher & Creation */}
      <section className="catalogue-panel stack-4">
        <div className="catalogue-panel-head">
          <div className="stack-1">
            <h2 className="type-heading-md">Your organizations</h2>
            <p className="type-small">
              Operational records, procedures, sessions, incidents, analytics, and evidence are
              strictly isolated per organization.
            </p>
          </div>
          <button
            type="button"
            className="btn-3d btn-3d--primary btn-3d--sm"
            onClick={() => setShowCreateForm((open) => !open)}
          >
            {showCreateForm ? 'Cancel' : 'New organization'}
          </button>
        </div>

        {showCreateForm ? (
          <form className="admin-user-card stack-3" onSubmit={handleCreateOrg} noValidate>
            <h3 className="type-heading-sm">Create organization workspace</h3>
            <div className="analytics-two-col">
              <div className="form-field">
                <label htmlFor="org-new-name" className="form-label">
                  Organization name
                </label>
                <input
                  id="org-new-name"
                  type="text"
                  className="form-input"
                  value={newName}
                  onChange={(e) => {
                    const value = e.target.value;
                    setNewName(value);
                    if (!slugTouched) {
                      setNewSlug(slugifyName(value));
                    }
                  }}
                  required
                />
              </div>
              <div className="form-field">
                <label htmlFor="org-new-slug" className="form-label">
                  Workspace slug
                </label>
                <input
                  id="org-new-slug"
                  type="text"
                  className="form-input"
                  placeholder="e.g. north-lab"
                  value={newSlug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setNewSlug(e.target.value.toLowerCase());
                  }}
                  required
                />
              </div>
            </div>
            <div className="form-field">
              <label htmlFor="org-new-desc" className="form-label">
                Description (optional)
              </label>
              <textarea
                id="org-new-desc"
                rows={2}
                className="form-input"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
              />
            </div>
            <label className="role-checkbox-item">
              <input
                type="checkbox"
                checked={newIsDemo}
                onChange={(e) => setNewIsDemo(e.target.checked)}
              />
              <span>Mark as synthetic DEMO workspace</span>
            </label>
            <div className="form-actions">
              <button
                type="submit"
                className="btn-3d btn-3d--primary btn-3d--sm"
                disabled={creatingOrg}
              >
                {creatingOrg ? 'Creating...' : 'Create & switch'}
              </button>
            </div>
          </form>
        ) : null}

        {memberships.length === 0 ? (
          <p className="type-small">
            You do not belong to any organizations yet. Create a new workspace or accept an
            invitation in the Invitations tab.
          </p>
        ) : (
          <ul className="admin-user-list" role="list">
            {memberships.map((m) => {
              const isCurrent = activeOrganization?.organizationId === m.organizationId;
              const canSwitch =
                !isCurrent && m.membershipStatus === 'ACTIVE' && m.organizationStatus === 'ACTIVE';
              return (
                <li key={m.membershipId} className="admin-user-card stack-2">
                  <div className="admin-user-top">
                    <div className="stack-1">
                      <p className="type-heading-sm">
                        {m.organizationName}{' '}
                        {isCurrent ? (
                          <span className="proc-status-badge proc-status--approved">Active</span>
                        ) : null}
                        {m.isDemo ? <span className="demo-badge">DEMO</span> : null}
                        {m.organizationStatus === 'SUSPENDED' ? (
                          <span className="proc-status-badge proc-status--rejected">
                            Org Suspended
                          </span>
                        ) : null}
                        {m.membershipStatus !== 'ACTIVE' ? (
                          <span className="proc-status-badge proc-status--archived">
                            Membership: {m.membershipStatus}
                          </span>
                        ) : null}
                      </p>
                      <p className="type-small proc-hash">{m.organizationSlug}</p>
                    </div>

                    {canSwitch ? (
                      <button
                        type="button"
                        className="btn-3d btn-3d--secondary btn-3d--sm"
                        disabled={switchingOrgId === m.organizationId}
                        onClick={() => {
                          void handleSwitchOrg(m.organizationId);
                        }}
                      >
                        {switchingOrgId === m.organizationId ? 'Switching...' : 'Switch'}
                      </button>
                    ) : null}
                  </div>
                  <div className="catalogue-badge-row">
                    {m.roles.map((role) => (
                      <span key={role} className="role-badge">
                        {ROLE_LABELS[role]}
                      </span>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Active Organization Settings */}
      {activeOrganization ? (
        <section className="catalogue-panel stack-4">
          <div className="catalogue-panel-head">
            <div className="stack-1">
              <h2 className="type-heading-md">Active organization settings</h2>
              <p className="type-small">
                {activeOrganization.organizationName} ({activeOrganization.organizationSlug})
              </p>
            </div>
            <div className="catalogue-badge-row">
              {activeOrganization.isDemo ? <span className="demo-badge">DEMO</span> : null}
              <span
                className={`proc-status-badge ${
                  activeOrganization.organizationStatus === 'ACTIVE'
                    ? 'proc-status--approved'
                    : 'proc-status--rejected'
                }`}
              >
                {activeOrganization.organizationStatus}
              </span>
            </div>
          </div>

          {activeOrganization.organizationStatus === 'SUSPENDED' ? (
            <div role="alert" className="catalogue-alert">
              This organization is currently suspended. Operational actions are blocked until a
              Platform Administrator reactivates it.
            </div>
          ) : orgLoading ? (
            <p className="type-small" role="status">
              Loading organization details...
            </p>
          ) : orgDetails ? (
            <>
              <dl className="detail-list">
                <div className="detail-row">
                  <dt className="detail-term">Organization ID</dt>
                  <dd className="detail-value proc-hash">{orgDetails.id}</dd>
                </div>
                <div className="detail-row">
                  <dt className="detail-term">Members</dt>
                  <dd className="detail-value">{orgDetails.memberCount}</dd>
                </div>
                <div className="detail-row">
                  <dt className="detail-term">Created</dt>
                  <dd className="detail-value">{formatDateTime(orgDetails.createdAt)}</dd>
                </div>
              </dl>

              {canManageOrg ? (
                <form className="stack-3" onSubmit={handleSaveOrgSettings} noValidate>
                  <div className="form-field">
                    <label htmlFor="org-edit-name" className="form-label">
                      Organization name
                    </label>
                    <input
                      id="org-edit-name"
                      type="text"
                      className="form-input"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="org-edit-desc" className="form-label">
                      Description
                    </label>
                    <textarea
                      id="org-edit-desc"
                      rows={2}
                      className="form-input"
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                    />
                  </div>
                  <div className="form-actions">
                    <button
                      type="submit"
                      className="btn-3d btn-3d--primary btn-3d--sm"
                      disabled={savingOrg}
                    >
                      {savingOrg ? 'Saving...' : 'Save settings'}
                    </button>
                  </div>
                </form>
              ) : (
                <p className="type-small">
                  {orgDetails.description ?? 'No workspace description configured.'}
                </p>
              )}
            </>
          ) : null}
        </section>
      ) : null}

      {/* Organization Member & Role Management */}
      {canManageOrg && activeOrganization?.organizationStatus === 'ACTIVE' ? (
        <section className="catalogue-panel stack-4">
          <div className="catalogue-panel-head">
            <div className="stack-1">
              <h2 className="type-heading-md">Organization members &amp; roles</h2>
              <p className="type-small">
                Roles are scoped strictly to {activeOrganization.organizationName}. The last active
                Administrator cannot be demoted, suspended, or removed.
              </p>
            </div>
            <button
              type="button"
              className="btn-3d btn-3d--secondary btn-3d--sm"
              onClick={() => {
                void loadWorkspace();
              }}
            >
              Refresh
            </button>
          </div>

          {membersLoading ? (
            <p className="type-small" role="status">
              Loading organization members...
            </p>
          ) : members.length === 0 ? (
            <p className="type-small">No members found in this organization.</p>
          ) : (
            <ul className="admin-user-list" role="list">
              {members.map((member) => {
                const draft = roleDrafts[member.userId] ?? member.roles;
                const isSaving = savingMemberId === member.userId;
                return (
                  <li key={member.membershipId} className="admin-user-card stack-3">
                    <div className="admin-user-top">
                      <div>
                        <p className="type-heading-sm">
                          {member.displayName}{' '}
                          {user && member.userId === user.id ? (
                            <span className="badge-pill">You</span>
                          ) : null}
                          {member.isPlatformAdmin ? (
                            <span className="role-badge">Platform Admin</span>
                          ) : null}
                        </p>
                        <p className="type-small">
                          {member.email} · Joined {formatDateTime(member.joinedAt)}
                        </p>
                      </div>
                      <span
                        className={`proc-status-badge ${
                          member.membershipStatus === 'ACTIVE'
                            ? 'proc-status--approved'
                            : 'proc-status--rejected'
                        }`}
                      >
                        {member.membershipStatus}
                      </span>
                    </div>

                    <fieldset className="role-checkbox-grid">
                      <legend className="sr-only">
                        Organization roles for {member.displayName}
                      </legend>
                      {ROLES.map((role) => {
                        const checkboxId = `org-role-${member.userId}-${role}`;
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
                              onChange={() => toggleDraftRole(member.userId, role)}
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
                          void handleSaveMemberRoles(member);
                        }}
                      >
                        {isSaving ? 'Saving...' : 'Save roles'}
                      </button>
                      <button
                        type="button"
                        className="btn-3d btn-3d--secondary btn-3d--sm"
                        disabled={isSaving}
                        onClick={() => {
                          void handleToggleMemberStatus(member);
                        }}
                      >
                        {member.membershipStatus === 'ACTIVE' ? 'Suspend member' : 'Reactivate'}
                      </button>
                      <button
                        type="button"
                        className="btn-3d btn-3d--danger btn-3d--sm"
                        disabled={isSaving}
                        onClick={() => {
                          void handleRemoveMember(member);
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
