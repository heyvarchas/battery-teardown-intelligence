import {
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  ROLES,
  createOrganizationInvitationSchema,
  type OrganizationInvitation,
  type Role,
} from '@battery-teardown/shared';
import { useCallback, useEffect, useState } from 'react';

import { ApiClientError } from '../../api/batteries';
import {
  createOrganizationInvitation,
  listOrganizationInvitations,
  revokeOrganizationInvitation,
} from '../../api/organizations';
import { useAuth } from '../../context/useAuth';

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

export function InvitationsPanel() {
  const { activeOrganization, acceptInvitation, can } = useAuth();
  const canManageOrg = can('users:manage');

  const [invitations, setInvitations] = useState<OrganizationInvitation[]>([]);
  const [loadingList, setLoadingList] = useState(false);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRoles, setInviteRoles] = useState<Role[]>(['TECHNICIAN']);
  const [expiresInHours, setExpiresInHours] = useState(72);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [issuedToken, setIssuedToken] = useState<{
    email: string;
    token: string;
    expiresAt: string;
  } | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  const [acceptToken, setAcceptToken] = useState('');
  const [accepting, setAccepting] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadInvitations = useCallback(async () => {
    if (
      !canManageOrg ||
      !activeOrganization ||
      activeOrganization.organizationStatus !== 'ACTIVE'
    ) {
      setInvitations([]);
      return;
    }
    setLoadingList(true);
    try {
      const result = await listOrganizationInvitations();
      setInvitations(result.items);
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError ? error.message : 'Failed to load invitations.',
      );
    } finally {
      setLoadingList(false);
    }
  }, [canManageOrg, activeOrganization]);

  useEffect(() => {
    void loadInvitations();
  }, [loadInvitations]);

  const toggleInviteRole = (role: Role) => {
    setInviteRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role],
    );
  };

  const handleCreateInvitation = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    setIssuedToken(null);
    setCopiedToken(false);

    const parsed = createOrganizationInvitationSchema.safeParse({
      email: inviteEmail,
      roles: inviteRoles,
      expiresInHours,
    });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? 'Check invitation fields.');
      return;
    }

    setCreatingInvite(true);
    try {
      const result = await createOrganizationInvitation({
        email: inviteEmail,
        roles: inviteRoles,
        expiresInHours,
      });
      setIssuedToken({
        email: result.invitation.email,
        token: result.invitationToken,
        expiresAt: result.invitation.expiresAt,
      });
      setInviteEmail('');
      setInviteRoles(['TECHNICIAN']);
      setStatusMessage(`Invitation issued for ${result.invitation.email}.`);
      await loadInvitations();
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError ? error.message : 'Failed to create invitation.',
      );
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleRevoke = async (invitationId: string) => {
    setRevokingId(invitationId);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await revokeOrganizationInvitation(invitationId);
      setStatusMessage('Invitation revoked.');
      await loadInvitations();
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError ? error.message : 'Failed to revoke invitation.',
      );
    } finally {
      setRevokingId(null);
    }
  };

  const handleAcceptToken = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    const trimmed = acceptToken.trim();
    if (trimmed.length < 16) {
      setErrorMessage('Enter a valid invitation token.');
      return;
    }

    setAccepting(true);
    try {
      await acceptInvitation(trimmed);
      setAcceptToken('');
      setStatusMessage('Invitation accepted. Switched to the invited organization.');
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError ? error.message : 'Failed to accept invitation.',
      );
    } finally {
      setAccepting(false);
    }
  };

  const handleCopyToken = async () => {
    if (!issuedToken) return;
    try {
      await navigator.clipboard.writeText(issuedToken.token);
      setCopiedToken(true);
    } catch {
      setCopiedToken(false);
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

      {/* Accept Invitation Token (available to any authenticated user) */}
      <section className="catalogue-panel stack-4">
        <div className="stack-1">
          <h2 className="type-heading-md">Accept an organization invitation</h2>
          <p className="type-small">
            Paste an invitation token sent to your account email address to join another
            organization with the roles assigned by its Administrator.
          </p>
        </div>

        <form className="stack-3" onSubmit={handleAcceptToken} noValidate>
          <div className="form-field">
            <label htmlFor="accept-invite-token" className="form-label">
              Invitation token
            </label>
            <input
              id="accept-invite-token"
              type="text"
              autoComplete="off"
              className="form-input"
              placeholder="Paste one-time invitation token"
              value={acceptToken}
              onChange={(e) => setAcceptToken(e.target.value)}
              required
            />
          </div>
          <div className="form-actions">
            <button
              type="submit"
              className="btn-3d btn-3d--primary btn-3d--sm"
              disabled={accepting}
            >
              {accepting ? 'Accepting...' : 'Accept invitation'}
            </button>
          </div>
        </form>
      </section>

      {/* Invite Members & Manage Pending Invitations (Org Admin only) */}
      {canManageOrg && activeOrganization?.organizationStatus === 'ACTIVE' ? (
        <>
          <section className="catalogue-panel stack-4">
            <div className="stack-1">
              <h2 className="type-heading-md">
                Invite member to {activeOrganization.organizationName}
              </h2>
              <p className="type-small">
                Invitation tokens expire automatically and are stored on the server only as
                HMAC-SHA-256 hashes. Raw tokens are never logged or shown again after creation.
              </p>
            </div>

            {issuedToken ? (
              <div className="demo-notice stack-2" role="status">
                <p className="type-heading-sm">One-time invitation token for {issuedToken.email}</p>
                <p className="type-small">
                  Copy and share this token securely. It expires{' '}
                  {formatDateTime(issuedToken.expiresAt)} and cannot be retrieved again once
                  dismissed.
                </p>
                <code className="proc-hash org-token-box">{issuedToken.token}</code>
                <div className="form-actions">
                  <button
                    type="button"
                    className="btn-3d btn-3d--secondary btn-3d--sm"
                    onClick={() => {
                      void handleCopyToken();
                    }}
                  >
                    {copiedToken ? 'Copied' : 'Copy token'}
                  </button>
                  <button
                    type="button"
                    className="btn-3d btn-3d--secondary btn-3d--sm"
                    onClick={() => setIssuedToken(null)}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ) : null}

            <form className="stack-3" onSubmit={handleCreateInvitation} noValidate>
              <div className="analytics-two-col">
                <div className="form-field">
                  <label htmlFor="invite-email" className="form-label">
                    Invitee email address
                  </label>
                  <input
                    id="invite-email"
                    type="email"
                    className="form-input"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="invite-expiry" className="form-label">
                    Expires in (hours, 1–168)
                  </label>
                  <input
                    id="invite-expiry"
                    type="number"
                    min={1}
                    max={168}
                    className="form-input"
                    value={expiresInHours}
                    onChange={(e) => setExpiresInHours(Number(e.target.value) || 72)}
                  />
                </div>
              </div>

              <fieldset className="role-checkbox-grid">
                <legend className="form-label">Organization-scoped roles</legend>
                {ROLES.map((role) => {
                  const id = `invite-role-${role}`;
                  return (
                    <label
                      key={role}
                      htmlFor={id}
                      className="role-checkbox-item"
                      title={ROLE_DESCRIPTIONS[role]}
                    >
                      <input
                        id={id}
                        type="checkbox"
                        checked={inviteRoles.includes(role)}
                        onChange={() => toggleInviteRole(role)}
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
                  disabled={creatingInvite}
                >
                  {creatingInvite ? 'Issuing...' : 'Issue invitation'}
                </button>
              </div>
            </form>
          </section>

          <section className="catalogue-panel stack-4">
            <div className="catalogue-panel-head">
              <div className="stack-1">
                <h2 className="type-heading-md">Invitation log</h2>
                <p className="type-small">
                  Pending, accepted, revoked, and expired invitations for this workspace.
                </p>
              </div>
              <button
                type="button"
                className="btn-3d btn-3d--secondary btn-3d--sm"
                onClick={() => {
                  void loadInvitations();
                }}
              >
                Refresh
              </button>
            </div>

            {loadingList ? (
              <p className="type-small" role="status">
                Loading invitations...
              </p>
            ) : invitations.length === 0 ? (
              <p className="type-small">No invitations issued for this organization yet.</p>
            ) : (
              <ul className="admin-user-list" role="list">
                {invitations.map((inv) => (
                  <li key={inv.id} className="admin-user-card stack-2">
                    <div className="admin-user-top">
                      <div>
                        <p className="type-heading-sm">{inv.email}</p>
                        <p className="type-small">
                          Invited by {inv.invitedBy.displayName} · Expires{' '}
                          {formatDateTime(inv.expiresAt)}
                        </p>
                      </div>
                      <span
                        className={`proc-status-badge ${
                          inv.status === 'PENDING'
                            ? 'proc-status--review'
                            : inv.status === 'ACCEPTED'
                              ? 'proc-status--approved'
                              : 'proc-status--archived'
                        }`}
                      >
                        {inv.status}
                      </span>
                    </div>
                    <div className="catalogue-badge-row">
                      {inv.roles.map((role) => (
                        <span key={role} className="role-badge">
                          {ROLE_LABELS[role]}
                        </span>
                      ))}
                    </div>
                    {inv.status === 'PENDING' ? (
                      <div className="form-actions">
                        <button
                          type="button"
                          className="btn-3d btn-3d--danger btn-3d--sm"
                          disabled={revokingId === inv.id}
                          onClick={() => {
                            void handleRevoke(inv.id);
                          }}
                        >
                          {revokingId === inv.id ? 'Revoking...' : 'Revoke'}
                        </button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
