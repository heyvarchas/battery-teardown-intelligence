import type {
  ApprovedProcedureView,
  BatteryPack,
  CreateProcedureInput,
  CreateProcedureVersionInput,
  ProcedureDetail,
  ProcedureSummary,
  ProcedureVersion,
  ReviewDecision,
  ReviewQueueItem,
  UpdateProcedureDraftInput,
} from '@battery-teardown/shared';
import { useCallback, useEffect, useState } from 'react';

import { ApiClientError, listBatteries } from '../api/batteries';
import {
  archiveProcedure,
  createProcedure,
  createProcedureVersion,
  getProcedure,
  listApprovedProcedures,
  listProcedures,
  listReviewQueue,
  reviewProcedureVersion,
  submitProcedureVersion,
  updateProcedureDraft,
} from '../api/procedures';
import { ProcedureDetailPanel } from '../components/procedures/ProcedureDetailPanel';
import { ProcedureDraftForm } from '../components/procedures/ProcedureDraftForm';
import { useAuth } from '../context/useAuth';
import { getRouteById, type RouteId } from '../navigation/routes';

interface ProceduresPageProps {
  onNavigate: (routeId: RouteId) => void;
}

type ProceduresTab = 'manage' | 'review-queue' | 'approved';
type EditorMode =
  | { type: 'none' }
  | { type: 'create' }
  | { type: 'edit'; version: ProcedureVersion }
  | { type: 'new-version'; baseVersion: ProcedureVersion };

export function ProceduresPage({ onNavigate }: ProceduresPageProps) {
  const route = getRouteById('procedures');
  const { user, isLoading: authLoading, can } = useAuth();

  const canReadAll = can('procedures:read_all');
  const canDraftWrite = can('procedures:draft_write');
  const canReview = can('procedures:review');
  const canArchive = can('procedures:archive');

  const [activeTab, setActiveTab] = useState<ProceduresTab>('approved');
  const [search, setSearch] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);

  const [procedures, setProcedures] = useState<ProcedureSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<ProcedureDetail | null>(null);
  const [editorMode, setEditorMode] = useState<EditorMode>({ type: 'none' });

  const [reviewQueue, setReviewQueue] = useState<ReviewQueueItem[]>([]);
  const [reviewComments, setReviewComments] = useState<Record<string, string>>({});
  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null);

  const [approvedItems, setApprovedItems] = useState<ApprovedProcedureView[]>([]);
  const [selectedApprovedId, setSelectedApprovedId] = useState<string | null>(null);

  const [batteries, setBatteries] = useState<BatteryPack[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && user) {
      setActiveTab(canReadAll ? 'manage' : 'approved');
    }
  }, [authLoading, user, canReadAll]);

  const loadTabData = useCallback(async () => {
    if (!user) return;
    setIsLoading(true);
    setErrorMessage(null);
    try {
      if (activeTab === 'manage' && canReadAll) {
        const res = await listProcedures({ search, includeArchived });
        setProcedures(res.items);
        setSelectedId((prev) => {
          if (prev && res.items.some((p) => p.id === prev)) return prev;
          return res.items[0]?.id ?? null;
        });
      } else if (activeTab === 'review-queue' && canReview) {
        const res = await listReviewQueue();
        setReviewQueue(res.items);
      } else {
        const res = await listApprovedProcedures(search);
        setApprovedItems(res.items);
        setSelectedApprovedId((prev) => {
          if (prev && res.items.some((p) => p.id === prev)) return prev;
          return res.items[0]?.id ?? null;
        });
      }
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError ? error.message : 'Failed to load procedures.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [user, activeTab, canReadAll, canReview, search, includeArchived]);

  useEffect(() => {
    if (!authLoading && user) {
      void loadTabData();
    }
  }, [authLoading, user, loadTabData]);

  useEffect(() => {
    if (!user || !canDraftWrite) return;
    void listBatteries()
      .then((res) => setBatteries(res.items))
      .catch(() => {
        // Battery dropdown is optional; user can still supply batteryModelLabel
      });
  }, [user, canDraftWrite]);

  useEffect(() => {
    if (activeTab !== 'manage' || !selectedId || !canReadAll) {
      setSelectedDetail(null);
      return;
    }

    const controller = new AbortController();
    void getProcedure(selectedId, controller.signal)
      .then((detail) => setSelectedDetail(detail))
      .catch((error) => {
        if (!controller.signal.aborted) {
          setErrorMessage(
            error instanceof ApiClientError ? error.message : 'Failed to load procedure details.',
          );
        }
      });

    return () => controller.abort();
  }, [activeTab, selectedId, canReadAll]);

  const handleCreate = async (payload: CreateProcedureInput) => {
    const created = await createProcedure(payload);
    setSelectedId(created.id);
    setSelectedDetail(created);
    setEditorMode({ type: 'none' });
    await loadTabData();
  };

  const handleUpdateDraft = async (payload: UpdateProcedureDraftInput) => {
    if (!selectedDetail || editorMode.type !== 'edit') return;
    const updated = await updateProcedureDraft(selectedDetail.id, editorMode.version.id, payload);
    setSelectedDetail(updated);
    setEditorMode({ type: 'none' });
    await loadTabData();
  };

  const handleCreateVersion = async (payload: CreateProcedureVersionInput) => {
    if (!selectedDetail) return;
    const updated = await createProcedureVersion(selectedDetail.id, payload);
    setSelectedDetail(updated);
    setEditorMode({ type: 'none' });
    await loadTabData();
  };

  const handleSubmitForReview = async (versionId: string) => {
    if (!selectedDetail) return;
    const updated = await submitProcedureVersion(selectedDetail.id, versionId);
    setSelectedDetail(updated);
    await loadTabData();
  };

  const handleArchive = async () => {
    if (!selectedDetail) return;
    const updated = await archiveProcedure(selectedDetail.id);
    setSelectedDetail(updated);
    await loadTabData();
  };

  const handleReviewDecision = async (item: ReviewQueueItem, decision: ReviewDecision) => {
    const comments = (reviewComments[item.version.id] ?? '').trim();
    if (comments.length < 3) {
      setErrorMessage('Enter at least 3 characters of review comments before deciding.');
      return;
    }
    setErrorMessage(null);
    setReviewBusyId(item.version.id);
    try {
      await reviewProcedureVersion(item.procedure.id, item.version.id, { decision, comments });
      setReviewComments((prev) => {
        const next = { ...prev };
        delete next[item.version.id];
        return next;
      });
      await loadTabData();
    } catch (error) {
      setErrorMessage(error instanceof ApiClientError ? error.message : 'Review action failed.');
    } finally {
      setReviewBusyId(null);
    }
  };

  const selectedApproved =
    approvedItems.find((item) => item.id === selectedApprovedId) ?? approvedItems[0] ?? null;

  return (
    <div className="catalogue-root stack-5">
      <header className="catalogue-header">
        <div className="stack-2">
          <h1 id="main-content" tabIndex={-1} className="type-heading">
            {route.label}
          </h1>
          <p className="type-lead">{route.summary}</p>
        </div>

        {user && canDraftWrite && activeTab === 'manage' ? (
          <button
            type="button"
            className="btn-3d btn-3d--primary"
            onClick={() => setEditorMode({ type: 'create' })}
          >
            + New procedure
          </button>
        ) : null}
      </header>

      {authLoading ? (
        <div className="catalogue-state-box" role="status" aria-busy="true">
          <p className="type-small">Checking session...</p>
        </div>
      ) : !user ? (
        <div className="catalogue-panel stack-4">
          <div className="stack-2">
            <span className="badge-pill">Authentication required</span>
            <h2 className="type-heading-md">Sign in to access Procedures</h2>
            <p className="type-body">
              Procedure authoring, review workflows, and approved technician procedures require an
              authenticated session.
            </p>
          </div>
          <div className="form-actions">
            <a
              href="#/settings"
              className="btn-3d btn-3d--primary"
              onClick={(event) => {
                event.preventDefault();
                onNavigate('settings');
              }}
            >
              Sign in / Register
            </a>
          </div>
        </div>
      ) : (
        <div className="stack-5">
          {/* Role-Aware Tab Navigation */}
          {canReadAll ? (
            <div role="tablist" aria-label="Procedure views" className="purple-tablist">
              <button
                type="button"
                role="tab"
                className="purple-tab"
                aria-selected={activeTab === 'manage'}
                onClick={() => {
                  setEditorMode({ type: 'none' });
                  setActiveTab('manage');
                }}
              >
                All procedures
              </button>
              {canReview ? (
                <button
                  type="button"
                  role="tab"
                  className="purple-tab"
                  aria-selected={activeTab === 'review-queue'}
                  onClick={() => {
                    setEditorMode({ type: 'none' });
                    setActiveTab('review-queue');
                  }}
                >
                  Review queue
                </button>
              ) : null}
              <button
                type="button"
                role="tab"
                className="purple-tab"
                aria-selected={activeTab === 'approved'}
                onClick={() => {
                  setEditorMode({ type: 'none' });
                  setActiveTab('approved');
                }}
              >
                Approved (Technician view)
              </button>
            </div>
          ) : (
            <div className="demo-notice" role="note">
              <strong>Technician view:</strong> Showing active, integrity-verified approved
              procedures only. Draft, in-review, rejected, and archived versions are restricted.
            </div>
          )}

          {errorMessage ? (
            <div role="alert" className="catalogue-alert">
              {errorMessage}
            </div>
          ) : null}

          {/* TAB 1: Management Workspace */}
          {activeTab === 'manage' && canReadAll ? (
            <div className="stack-4">
              <div className="catalogue-toolbar">
                <div className="catalogue-search-group">
                  <label htmlFor="proc-search" className="sr-only">
                    Search procedures
                  </label>
                  <input
                    id="proc-search"
                    type="search"
                    className="form-input"
                    placeholder="Search by code, title, or battery model..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <label className="form-checkbox-row" htmlFor="proc-include-archived">
                  <input
                    id="proc-include-archived"
                    type="checkbox"
                    checked={includeArchived}
                    onChange={(e) => setIncludeArchived(e.target.checked)}
                  />
                  <span className="type-small">Include archived</span>
                </label>
              </div>

              <div className="catalogue-workspace">
                <section aria-label="Procedure list">
                  {isLoading ? (
                    <div className="catalogue-state-box" role="status">
                      <p className="type-small">Loading procedures...</p>
                    </div>
                  ) : procedures.length === 0 ? (
                    <div className="catalogue-state-box stack-3">
                      <h2 className="type-heading-sm">{route.emptyTitle}</h2>
                      <p className="type-small">{route.emptyDescription}</p>
                    </div>
                  ) : (
                    <ul className="catalogue-list" role="list">
                      {procedures.map((proc) => {
                        const isSelected = editorMode.type === 'none' && proc.id === selectedId;
                        return (
                          <li key={proc.id}>
                            <button
                              type="button"
                              className={`catalogue-list-item${
                                isSelected ? ' catalogue-list-item--selected' : ''
                              }`}
                              aria-pressed={isSelected}
                              onClick={() => {
                                setSelectedId(proc.id);
                                setEditorMode({ type: 'none' });
                              }}
                            >
                              <div className="catalogue-item-top">
                                <span className="catalogue-item-manufacturer">{proc.code}</span>
                                <div className="catalogue-badge-row">
                                  {proc.isDemo ? <span className="demo-badge">DEMO</span> : null}
                                  {proc.latestVersion ? (
                                    <span className="badge-pill">
                                      v{proc.latestVersion.versionNumber} ·{' '}
                                      {proc.latestVersion.status}
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                              <span className="catalogue-item-model">{proc.title}</span>
                              <span className="catalogue-item-meta">
                                {proc.batteryPack
                                  ? `${proc.batteryPack.manufacturer} -- ${proc.batteryPack.modelName}`
                                  : (proc.batteryModelLabel ?? 'No battery linked')}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>

                <section aria-label="Procedure detail and editor">
                  {editorMode.type === 'create' ? (
                    <ProcedureDraftForm
                      mode="create"
                      batteries={batteries}
                      onCreate={handleCreate}
                      onCancel={() => setEditorMode({ type: 'none' })}
                    />
                  ) : editorMode.type === 'edit' && selectedDetail ? (
                    <ProcedureDraftForm
                      mode="edit"
                      batteries={batteries}
                      initialProcedure={selectedDetail}
                      initialVersion={editorMode.version}
                      onUpdateDraft={handleUpdateDraft}
                      onCancel={() => setEditorMode({ type: 'none' })}
                    />
                  ) : editorMode.type === 'new-version' && selectedDetail ? (
                    <ProcedureDraftForm
                      mode="new-version"
                      batteries={batteries}
                      initialProcedure={selectedDetail}
                      initialVersion={editorMode.baseVersion}
                      onCreateVersion={handleCreateVersion}
                      onCancel={() => setEditorMode({ type: 'none' })}
                    />
                  ) : selectedDetail ? (
                    <ProcedureDetailPanel
                      key={`${selectedDetail.id}-${selectedDetail.updatedAt}`}
                      procedure={selectedDetail}
                      canDraftWrite={canDraftWrite}
                      canArchive={canArchive}
                      onEditDraft={(version) => setEditorMode({ type: 'edit', version })}
                      onCreateNewVersion={(baseVersion) =>
                        setEditorMode({ type: 'new-version', baseVersion })
                      }
                      onSubmitForReview={handleSubmitForReview}
                      onArchive={handleArchive}
                    />
                  ) : (
                    <div className="catalogue-state-box">
                      <p className="type-small">
                        Select a procedure to view version history or create a new draft.
                      </p>
                    </div>
                  )}
                </section>
              </div>
            </div>
          ) : null}

          {/* TAB 2: Review Queue */}
          {activeTab === 'review-queue' && canReview ? (
            <section className="stack-4" aria-label="Procedure review queue">
              {isLoading ? (
                <div className="catalogue-state-box" role="status">
                  <p className="type-small">Loading review queue...</p>
                </div>
              ) : reviewQueue.length === 0 ? (
                <div className="catalogue-state-box stack-2">
                  <h2 className="type-heading-sm">Review queue is empty</h2>
                  <p className="type-small">
                    Submitted procedure versions awaiting independent review will appear here.
                  </p>
                </div>
              ) : (
                <ul className="admin-user-list" role="list">
                  {reviewQueue.map((item) => {
                    const isBusy = reviewBusyId === item.version.id;
                    return (
                      <li key={item.version.id} className="catalogue-panel stack-4">
                        <div className="catalogue-panel-head">
                          <div className="stack-1">
                            <div className="catalogue-badge-row">
                              {item.procedure.isDemo ? (
                                <span className="demo-badge">DEMO</span>
                              ) : null}
                              <span className="badge-pill">
                                {item.procedure.code} · v{item.version.versionNumber}
                              </span>
                              <span className="proc-status proc-status--review">IN_REVIEW</span>
                            </div>
                            <h2 className="type-heading-md">{item.procedure.title}</h2>
                            <p className="type-small">
                              Author: {item.version.author.displayName} · Steps:{' '}
                              {item.version.steps.length} · References:{' '}
                              {item.version.sourceReferences.length}
                            </p>
                          </div>
                        </div>

                        <p className="type-small">{item.version.scope}</p>

                        <ol className="proc-step-list">
                          {item.version.steps.map((s) => (
                            <li key={s.stepNumber} className="proc-subcard stack-1">
                              <strong className="type-label">
                                {s.stepNumber}. {s.title}
                              </strong>
                              <p className="type-small">{s.description}</p>
                            </li>
                          ))}
                        </ol>

                        {!item.canCurrentUserReview ? (
                          <div className="demo-notice" role="note">
                            Separation of duties: you authored or submitted this version and cannot
                            approve or reject it. Another Reviewer or Safety Officer must review it.
                          </div>
                        ) : (
                          <div className="stack-3">
                            <div className="form-field">
                              <label
                                htmlFor={`review-note-${item.version.id}`}
                                className="form-label"
                              >
                                Review comments <span aria-hidden="true">*</span>
                              </label>
                              <textarea
                                id={`review-note-${item.version.id}`}
                                rows={2}
                                className="form-input form-textarea"
                                placeholder="Document verification rationale or required revisions"
                                value={reviewComments[item.version.id] ?? ''}
                                onChange={(e) =>
                                  setReviewComments((prev) => ({
                                    ...prev,
                                    [item.version.id]: e.target.value,
                                  }))
                                }
                              />
                            </div>
                            <div className="form-actions">
                              <button
                                type="button"
                                className="btn-3d btn-3d--primary"
                                disabled={isBusy}
                                onClick={() => {
                                  void handleReviewDecision(item, 'APPROVED');
                                }}
                              >
                                {isBusy ? 'Processing...' : 'Approve version'}
                              </button>
                              <button
                                type="button"
                                className="btn-3d btn-3d--danger"
                                disabled={isBusy}
                                onClick={() => {
                                  void handleReviewDecision(item, 'REJECTED');
                                }}
                              >
                                Reject version
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ) : null}

          {/* TAB 3: Technician Approved Procedures View */}
          {activeTab === 'approved' ? (
            <div className="stack-4">
              <div className="catalogue-toolbar">
                <div className="catalogue-search-group">
                  <label htmlFor="approved-proc-search" className="sr-only">
                    Search approved procedures
                  </label>
                  <input
                    id="approved-proc-search"
                    type="search"
                    className="form-input"
                    placeholder="Search approved procedures..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <span className="type-small">
                  {approvedItems.length} approved{' '}
                  {approvedItems.length === 1 ? 'procedure' : 'procedures'}
                </span>
              </div>

              <div className="catalogue-workspace">
                <section aria-label="Approved procedures list">
                  {isLoading ? (
                    <div className="catalogue-state-box" role="status">
                      <p className="type-small">Loading approved procedures...</p>
                    </div>
                  ) : approvedItems.length === 0 ? (
                    <div className="catalogue-state-box stack-2">
                      <h2 className="type-heading-sm">No approved procedures available</h2>
                      <p className="type-small">
                        Only active, independently approved, integrity-verified procedures appear
                        here.
                      </p>
                    </div>
                  ) : (
                    <ul className="catalogue-list" role="list">
                      {approvedItems.map((item) => {
                        const isSelected = selectedApproved?.id === item.id;
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              className={`catalogue-list-item${
                                isSelected ? ' catalogue-list-item--selected' : ''
                              }`}
                              aria-pressed={isSelected}
                              onClick={() => setSelectedApprovedId(item.id)}
                            >
                              <div className="catalogue-item-top">
                                <span className="catalogue-item-manufacturer">{item.code}</span>
                                <div className="catalogue-badge-row">
                                  {item.isDemo ? <span className="demo-badge">DEMO</span> : null}
                                  <span className="proc-status proc-status--approved">
                                    v{item.approvedVersion.versionNumber} APPROVED
                                  </span>
                                </div>
                              </div>
                              <span className="catalogue-item-model">{item.title}</span>
                              <span className="catalogue-item-meta">
                                Approved by {item.approvedVersion.approvedBy.displayName}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>

                <section aria-label="Approved procedure detail">
                  {selectedApproved ? (
                    <article className="catalogue-panel stack-4">
                      <div className="catalogue-panel-head">
                        <div className="stack-2">
                          <div className="catalogue-badge-row">
                            {selectedApproved.isDemo ? (
                              <span className="demo-badge">DEMO</span>
                            ) : null}
                            <span className="badge-pill">
                              {selectedApproved.code} · v
                              {selectedApproved.approvedVersion.versionNumber}
                            </span>
                            <span className="proc-status proc-status--approved">
                              Integrity verified
                            </span>
                          </div>
                          <h2 className="type-heading-md">{selectedApproved.title}</h2>
                        </div>
                      </div>

                      {selectedApproved.isDemo ? (
                        <div className="demo-notice" role="note">
                          <strong>DEMO procedure:</strong> Synthetic demonstration workflow only.
                        </div>
                      ) : null}

                      <p className="type-small">{selectedApproved.approvedVersion.scope}</p>

                      <ol className="proc-step-list">
                        {selectedApproved.approvedVersion.steps.map((step) => (
                          <li key={step.stepNumber} className="proc-subcard stack-1">
                            <strong className="type-label">
                              {step.stepNumber}. {step.title}
                            </strong>
                            <p className="type-small">{step.description}</p>
                            {step.safetyNote ? (
                              <p className="proc-safety-note">Safety note: {step.safetyNote}</p>
                            ) : null}
                          </li>
                        ))}
                      </ol>

                      <div className="stack-2">
                        <h3 className="type-label">Source references</h3>
                        <ul className="proc-ref-list" role="list">
                          {selectedApproved.approvedVersion.sourceReferences.map((ref, idx) => (
                            <li key={idx} className="type-small">
                              <strong>{ref.title}</strong> -- {ref.citation}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </article>
                  ) : (
                    <div className="catalogue-state-box">
                      <p className="type-small">Select an approved procedure to view details.</p>
                    </div>
                  )}
                </section>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
