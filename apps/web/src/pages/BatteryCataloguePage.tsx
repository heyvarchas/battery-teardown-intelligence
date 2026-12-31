import type { BatteryPack, CreateBatteryPackInput } from '@battery-teardown/shared';
import { useCallback, useEffect, useState } from 'react';

import {
  ApiClientError,
  createBattery,
  deleteBattery,
  listBatteries,
  updateBattery,
} from '../api/batteries';
import { BatteryDetailPanel } from '../components/catalogue/BatteryDetailPanel';
import { BatteryForm } from '../components/catalogue/BatteryForm';
import { useAuth } from '../context/useAuth';
import { getRouteById, type RouteId } from '../navigation/routes';

type ActivePane = 'detail' | 'create' | 'edit';

interface BatteryCataloguePageProps {
  onNavigate: (routeId: RouteId) => void;
}

export function BatteryCataloguePage({ onNavigate }: BatteryCataloguePageProps) {
  const route = getRouteById('battery-catalogue');
  const { user, isLoading: authLoading, can } = useAuth();
  const canWrite = can('batteries:write');

  const [items, setItems] = useState<BatteryPack[]>([]);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activePane, setActivePane] = useState<ActivePane>('detail');
  const [reloadCounter, setReloadCounter] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (authLoading) {
      return;
    }

    if (!user) {
      setItems([]);
      setSelectedId(null);
      setIsLoading(false);
      setErrorMessage(null);
      return;
    }

    const controller = new AbortController();

    async function fetchCatalogue() {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const result = await listBatteries(debouncedSearch, controller.signal);
        setItems(result.items);
        setSelectedId((prev) => {
          if (prev && result.items.some((item) => item.id === prev)) {
            return prev;
          }
          return result.items[0]?.id ?? null;
        });
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }
        if (error instanceof ApiClientError) {
          setErrorMessage(error.message);
        } else {
          setErrorMessage('Failed to load the battery catalogue.');
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    void fetchCatalogue();
    return () => controller.abort();
  }, [authLoading, user, debouncedSearch, reloadCounter]);

  const selectedBattery = items.find((item) => item.id === selectedId) ?? null;

  const triggerReload = useCallback(() => {
    setReloadCounter((count) => count + 1);
  }, []);

  const handleCreateSubmit = async (payload: CreateBatteryPackInput) => {
    const created = await createBattery(payload);
    setSelectedId(created.id);
    setActivePane('detail');
    triggerReload();
  };

  const handleEditSubmit = async (payload: CreateBatteryPackInput) => {
    if (!selectedBattery) {
      return;
    }
    const updated = await updateBattery(selectedBattery.id, payload);
    setItems((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    setSelectedId(updated.id);
    setActivePane('detail');
  };

  const handleDelete = async (id: string) => {
    await deleteBattery(id);
    setItems((prev) => {
      const remaining = prev.filter((item) => item.id !== id);
      setSelectedId(remaining[0]?.id ?? null);
      return remaining;
    });
    setActivePane('detail');
  };

  return (
    <div className="catalogue-root stack-5">
      {/* Catalogue Header & Primary Action */}
      <header className="catalogue-header">
        <div className="stack-2">
          <h1 id="main-content" tabIndex={-1} className="type-heading">
            {route.label}
          </h1>
          <p className="type-lead">{route.summary}</p>
        </div>

        {user && canWrite ? (
          <button
            type="button"
            className="btn-3d btn-3d--primary"
            onClick={() => setActivePane('create')}
          >
            + Add battery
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
            <h2 className="type-heading-md">Sign in to view the Battery Catalogue</h2>
            <p className="type-body">
              Battery specifications and catalogue actions are protected by role-based access
              control. Sign in or create an account in Settings to continue.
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
        <>
          {/* Search Bar */}
          <div className="catalogue-toolbar">
            <div className="catalogue-search-group">
              <label htmlFor="catalogue-search" className="sr-only">
                Search batteries by manufacturer or model name
              </label>
              <input
                id="catalogue-search"
                type="search"
                className="form-input catalogue-search-input"
                placeholder="Search by manufacturer or model name..."
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
              />
              {searchInput.length > 0 ? (
                <button
                  type="button"
                  className="btn-3d btn-3d--secondary btn-3d--sm"
                  onClick={() => setSearchInput('')}
                >
                  Clear
                </button>
              ) : null}
            </div>

            <p className="type-small" aria-live="polite">
              {isLoading
                ? 'Loading battery catalogue...'
                : `${items.length} ${items.length === 1 ? 'record' : 'records'}${
                    debouncedSearch ? ` matching "${debouncedSearch}"` : ''
                  }`}
            </p>
          </div>

          {/* Error State */}
          {errorMessage ? (
            <div role="alert" className="catalogue-error-panel stack-3">
              <div className="stack-2">
                <h2 className="type-heading-sm">Unable to load battery catalogue</h2>
                <p className="type-small">{errorMessage}</p>
              </div>
              <div>
                <button
                  type="button"
                  className="btn-3d btn-3d--secondary btn-3d--sm"
                  onClick={triggerReload}
                >
                  Retry
                </button>
              </div>
            </div>
          ) : null}

          {/* Main Split Workspace: List + Detail / Form */}
          <div className="catalogue-workspace">
            <section className="catalogue-list-column" aria-label="Battery pack list">
              {isLoading ? (
                <div className="catalogue-state-box" role="status" aria-busy="true">
                  <p className="type-small">Loading battery specifications...</p>
                </div>
              ) : items.length === 0 ? (
                <div className="catalogue-state-box stack-3">
                  <h2 className="type-heading-sm">
                    {debouncedSearch ? 'No matching battery packs' : route.emptyTitle}
                  </h2>
                  <p className="type-small">
                    {debouncedSearch
                      ? `No records matched "${debouncedSearch}". Try a different manufacturer or model name.`
                      : route.emptyDescription}
                  </p>
                  <div className="pill-actions">
                    {debouncedSearch ? (
                      <button
                        type="button"
                        className="btn-3d btn-3d--secondary btn-3d--sm"
                        onClick={() => setSearchInput('')}
                      >
                        Clear search
                      </button>
                    ) : canWrite ? (
                      <button
                        type="button"
                        className="btn-3d btn-3d--primary btn-3d--sm"
                        onClick={() => setActivePane('create')}
                      >
                        Add first battery
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : (
                <ul className="catalogue-list" role="list">
                  {items.map((battery) => {
                    const isSelected = activePane !== 'create' && battery.id === selectedId;
                    return (
                      <li key={battery.id}>
                        <button
                          type="button"
                          className={`catalogue-list-item${
                            isSelected ? ' catalogue-list-item--selected' : ''
                          }`}
                          aria-pressed={isSelected}
                          onClick={() => {
                            setSelectedId(battery.id);
                            setActivePane('detail');
                          }}
                        >
                          <div className="catalogue-item-top">
                            <span className="catalogue-item-manufacturer">
                              {battery.manufacturer}
                            </span>
                            {battery.isDemo ? <span className="demo-badge">DEMO</span> : null}
                          </div>
                          <span className="catalogue-item-model">{battery.modelName}</span>
                          <div className="catalogue-item-meta">
                            <span>{battery.chemistry ?? 'Chemistry unspecified'}</span>
                            <span>·</span>
                            <span>
                              {battery.nominalVoltageV !== null
                                ? `${battery.nominalVoltageV} V`
                                : 'Voltage unspecified'}
                            </span>
                            {battery.energyCapacityKwh !== null ? (
                              <>
                                <span>·</span>
                                <span>{battery.energyCapacityKwh} kWh</span>
                              </>
                            ) : null}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="catalogue-detail-column" aria-label="Battery details and editor">
              {activePane === 'create' && canWrite ? (
                <BatteryForm
                  key="create"
                  mode="create"
                  onSubmit={handleCreateSubmit}
                  onCancel={() => setActivePane('detail')}
                />
              ) : activePane === 'edit' && canWrite && selectedBattery ? (
                <BatteryForm
                  key={`edit-${selectedBattery.id}`}
                  mode="edit"
                  initialBattery={selectedBattery}
                  onSubmit={handleEditSubmit}
                  onCancel={() => setActivePane('detail')}
                />
              ) : selectedBattery ? (
                <BatteryDetailPanel
                  key={selectedBattery.id}
                  battery={selectedBattery}
                  canWrite={canWrite}
                  onEdit={() => setActivePane('edit')}
                  onDelete={handleDelete}
                  onOpenSessions={
                    can('sessions:manage') || can('sessions:execute')
                      ? () => onNavigate('teardown-sessions')
                      : undefined
                  }
                />
              ) : (
                <div className="catalogue-state-box stack-3">
                  <h2 className="type-heading-sm">Select a battery pack</h2>
                  <p className="type-small">
                    Choose a record from the catalogue to inspect specifications
                    {canWrite ? ', edit details, or add a new battery pack.' : '.'}
                  </p>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
