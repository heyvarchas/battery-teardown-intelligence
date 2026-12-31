import {
  ANALYTICS_DATA_SCOPES,
  EVIDENCE_CATEGORIES,
  EVIDENCE_CATEGORY_LABELS,
  EVIDENCE_STORAGE_STATUSES,
  type AnalyticsDataScope,
  type BatteryPack,
  type EvidenceCategory,
  type EvidenceDetail,
  type EvidenceEvent,
  type EvidenceStorageStatus,
  type IncidentSummary,
  type TeardownSessionSummary,
} from '@battery-teardown/shared';
import { useCallback, useEffect, useState } from 'react';

import { ApiClientError, listBatteries } from '../api/batteries';
import {
  addEvidenceAssociation,
  archiveEvidence,
  getEvidence,
  getEvidenceHistory,
  listEvidence,
  removeEvidenceAssociation,
  uploadEvidence,
  type UploadEvidenceFormPayload,
} from '../api/evidence';
import { listIncidents } from '../api/incidents';
import { listSessions } from '../api/sessions';
import { EvidenceDetailPanel } from '../components/evidence/EvidenceDetailPanel';
import { UploadEvidenceForm } from '../components/evidence/UploadEvidenceForm';
import { useAuth } from '../context/useAuth';
import { getRouteById, type RouteId } from '../navigation/routes';

interface EvidencePageProps {
  onNavigate: (routeId: RouteId) => void;
}

export function EvidencePage({ onNavigate }: EvidencePageProps) {
  const route = getRouteById('evidence');
  const { user, isLoading: authLoading, can } = useAuth();

  const canUpload = Boolean(
    user &&
    (can('batteries:write') ||
      can('procedures:draft_write') ||
      can('sessions:execute') ||
      can('sessions:manage') ||
      can('incidents:report') ||
      can('incidents:manage')),
  );
  const canArchive = Boolean(
    user && (can('sessions:manage') || can('incidents:manage') || can('procedures:archive')),
  );

  const [items, setItems] = useState<EvidenceDetail[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<EvidenceCategory | ''>('');
  const [statusFilter, setStatusFilter] = useState<EvidenceStorageStatus | ''>('ACTIVE');
  const [scopeFilter, setScopeFilter] = useState<AnalyticsDataScope>('ALL');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<EvidenceDetail | null>(null);
  const [selectedEvents, setSelectedEvents] = useState<EvidenceEvent[]>([]);
  const [showUploadForm, setShowUploadForm] = useState(false);

  const [batteries, setBatteries] = useState<BatteryPack[]>([]);
  const [sessions, setSessions] = useState<TeardownSessionSummary[]>([]);
  const [incidents, setIncidents] = useState<IncidentSummary[]>([]);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadEvidenceList = useCallback(async () => {
    if (!user) return;
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await listEvidence({
        search: search || undefined,
        category: categoryFilter || undefined,
        storageStatus: statusFilter || undefined,
        dataScope: scopeFilter,
      });
      setItems(res.items);
      setSelectedId((prev) => {
        if (prev && res.items.some((e) => e.id === prev)) return prev;
        return res.items[0]?.id ?? null;
      });
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError ? error.message : 'Failed to load evidence records.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [user, search, categoryFilter, statusFilter, scopeFilter]);

  useEffect(() => {
    if (!authLoading && user) {
      void loadEvidenceList();
    }
  }, [authLoading, user, loadEvidenceList]);

  const loadTargets = useCallback(async () => {
    if (!user) return;
    const [batRes, sesRes, incRes] = await Promise.all([
      listBatteries().catch(() => ({ items: [] as BatteryPack[], total: 0 })),
      can('sessions:manage') || can('sessions:execute')
        ? listSessions().catch(() => ({ items: [] as TeardownSessionSummary[], total: 0 }))
        : Promise.resolve({ items: [] as TeardownSessionSummary[], total: 0 }),
      can('incidents:manage') || can('incidents:report')
        ? listIncidents().catch(() => ({ items: [] as IncidentSummary[], total: 0 }))
        : Promise.resolve({ items: [] as IncidentSummary[], total: 0 }),
    ]);
    setBatteries(batRes.items);
    setSessions(sesRes.items);
    setIncidents(incRes.items);
  }, [user, can]);

  useEffect(() => {
    if (!authLoading && user) {
      void loadTargets();
    }
  }, [authLoading, user, loadTargets]);

  const loadSelected = useCallback(async (id: string, signal?: AbortSignal) => {
    const [detail, history] = await Promise.all([
      getEvidence(id, signal),
      getEvidenceHistory(id, signal),
    ]);
    setSelectedDetail(detail);
    setSelectedEvents(history.events);
  }, []);

  useEffect(() => {
    if (!selectedId || !user) {
      setSelectedDetail(null);
      setSelectedEvents([]);
      return;
    }
    const controller = new AbortController();
    void loadSelected(selectedId, controller.signal).catch((error) => {
      if (!controller.signal.aborted) {
        setErrorMessage(
          error instanceof ApiClientError ? error.message : 'Failed to load evidence detail.',
        );
      }
    });
    return () => controller.abort();
  }, [selectedId, user, loadSelected]);

  const handleUpload = async (payload: UploadEvidenceFormPayload) => {
    const created = await uploadEvidence(payload);
    setShowUploadForm(false);
    setSelectedId(created.id);
    setSelectedDetail(created);
    await Promise.all([loadEvidenceList(), loadSelected(created.id)]);
  };

  return (
    <div className="catalogue-root stack-5">
      <header className="catalogue-header">
        <div className="stack-2">
          <h1 id="main-content" tabIndex={-1} className="type-heading">
            Evidence &amp; Media
          </h1>
          <p className="type-lead">{route.summary}</p>
        </div>

        {user && canUpload ? (
          <button
            type="button"
            className="btn-3d btn-3d--primary"
            onClick={() => {
              void loadTargets();
              setShowUploadForm(true);
            }}
          >
            + Upload evidence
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
            <h2 className="type-heading-md">Sign in to access Evidence &amp; Media</h2>
            <p className="type-body">
              Evidence uploads, SHA-256 verification records, and authenticated file downloads
              require an active workspace session.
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
        <div className="stack-4">
          <div className="catalogue-toolbar">
            <div className="catalogue-search-group">
              <label htmlFor="evd-search" className="sr-only">
                Search evidence
              </label>
              <input
                id="evd-search"
                type="search"
                className="form-input"
                placeholder="Search by code, filename, or description..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="pill-actions">
              <label htmlFor="evd-cat-filter" className="sr-only">
                Filter by category
              </label>
              <select
                id="evd-cat-filter"
                className="form-input"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as EvidenceCategory | '')}
              >
                <option value="">All categories</option>
                {EVIDENCE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {EVIDENCE_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>

              <label htmlFor="evd-status-filter" className="sr-only">
                Filter by storage status
              </label>
              <select
                id="evd-status-filter"
                className="form-input"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as EvidenceStorageStatus | '')}
              >
                <option value="">All statuses</option>
                {EVIDENCE_STORAGE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <label htmlFor="evd-scope-filter" className="sr-only">
                Filter by dataset scope
              </label>
              <select
                id="evd-scope-filter"
                className="form-input"
                value={scopeFilter}
                onChange={(e) => setScopeFilter(e.target.value as AnalyticsDataScope)}
              >
                {ANALYTICS_DATA_SCOPES.map((s) => (
                  <option key={s} value={s}>
                    {s === 'ALL'
                      ? 'All records'
                      : s === 'OPERATIONAL'
                        ? 'Operational only'
                        : 'DEMO only'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {errorMessage ? (
            <div role="alert" className="catalogue-alert">
              {errorMessage}
            </div>
          ) : null}

          <div className="catalogue-workspace">
            <section aria-label="Evidence list">
              {isLoading ? (
                <div className="catalogue-state-box" role="status">
                  <p className="type-small">Loading evidence files...</p>
                </div>
              ) : items.length === 0 ? (
                <div className="catalogue-state-box stack-3">
                  <h2 className="type-heading-sm">{route.emptyTitle}</h2>
                  <p className="type-small">{route.emptyDescription}</p>
                </div>
              ) : (
                <ul className="catalogue-list" role="list">
                  {items.map((item) => {
                    const isSelected = !showUploadForm && item.id === selectedId;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          className={`catalogue-list-item${
                            isSelected ? ' catalogue-list-item--selected' : ''
                          }`}
                          aria-pressed={isSelected}
                          onClick={() => {
                            setSelectedId(item.id);
                            setShowUploadForm(false);
                          }}
                        >
                          <div className="catalogue-item-top">
                            <span className="catalogue-item-manufacturer">{item.evidenceCode}</span>
                            <div className="catalogue-badge-row">
                              {item.isDemo ? <span className="demo-badge">DEMO</span> : null}
                              <span className="badge-pill">{item.storageStatus}</span>
                            </div>
                          </div>
                          <span className="catalogue-item-model">{item.originalFilename}</span>
                          <span className="catalogue-item-meta">
                            {EVIDENCE_CATEGORY_LABELS[item.category]} · {item.associationCount} link
                            {item.associationCount === 1 ? '' : 's'}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section aria-label="Evidence detail and preview">
              {showUploadForm && canUpload ? (
                <UploadEvidenceForm
                  batteries={batteries}
                  sessions={sessions}
                  incidents={incidents}
                  onSubmit={handleUpload}
                  onCancel={() => setShowUploadForm(false)}
                />
              ) : selectedDetail ? (
                <EvidenceDetailPanel
                  key={`${selectedDetail.id}-${selectedDetail.updatedAt}`}
                  evidence={selectedDetail}
                  events={selectedEvents}
                  batteries={batteries}
                  sessions={sessions}
                  incidents={incidents}
                  canManageAssociations={canUpload}
                  canArchive={canArchive}
                  onAddAssociation={async (targetType, targetId) => {
                    const updated = await addEvidenceAssociation(selectedDetail.id, {
                      targetType,
                      targetId,
                    });
                    setSelectedDetail(updated);
                    await Promise.all([loadSelected(updated.id), loadEvidenceList()]);
                  }}
                  onRemoveAssociation={async (associationId, reason) => {
                    const updated = await removeEvidenceAssociation(
                      selectedDetail.id,
                      associationId,
                      reason,
                    );
                    setSelectedDetail(updated);
                    await Promise.all([loadSelected(updated.id), loadEvidenceList()]);
                  }}
                  onArchive={async (reason) => {
                    const updated = await archiveEvidence(selectedDetail.id, reason);
                    setSelectedDetail(updated);
                    await Promise.all([loadSelected(updated.id), loadEvidenceList()]);
                  }}
                />
              ) : (
                <div className="catalogue-state-box">
                  <p className="type-small">
                    Select an evidence record to inspect SHA-256 metadata, linked records, preview,
                    and download history.
                  </p>
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
