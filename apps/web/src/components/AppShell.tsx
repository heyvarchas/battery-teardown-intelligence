import { ROLE_LABELS } from '@battery-teardown/shared';
import { useEffect, useRef, useState } from 'react';

import { useAuth } from '../context/useAuth';
import { getRouteById, type RouteId } from '../navigation/routes';
import { BrandLogo } from './BrandLogo';
import { DesktopBackdrop } from './DesktopBackdrop';
import { DesktopIcons } from './DesktopIcons';
import { DesktopWindow, type WindowOffset } from './DesktopWindow';
import { AccountIcon, ArrowRightIcon, CloseIcon, MenuIcon } from './Icons';
import { NavList } from './NavList';

interface AppShellProps {
  activeRoute: RouteId;
  onNavigate: (routeId: RouteId) => void;
  children: React.ReactNode;
}

const MOBILE_DRAWER_ID = 'mobile-navigation-drawer';
const ACCOUNT_PANEL_ID = 'workspace-account-panel';
const DESKTOP_BREAKPOINT_QUERY = '(min-width: 64rem)';

export function AppShell({ activeRoute, onNavigate, children }: AppShellProps) {
  const { user, logout } = useAuth();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [windowState, setWindowState] = useState<'open' | 'minimised' | 'closed'>('open');
  const [windowOffset, setWindowOffset] = useState<WindowOffset>({ x: 0, y: 0 });

  const dialogRef = useRef<HTMLDialogElement>(null);
  const accountContainerRef = useRef<HTMLDivElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);

  const currentRoute = getRouteById(activeRoute);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    if (isDrawerOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isDrawerOpen && dialog.open) {
      dialog.close();
    }
  }, [isDrawerOpen]);

  useEffect(() => {
    const mediaQuery = window.matchMedia(DESKTOP_BREAKPOINT_QUERY);
    const handleViewportChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setIsDrawerOpen(false);
      } else {
        setWindowState('open');
        setWindowOffset({ x: 0, y: 0 });
      }
    };

    mediaQuery.addEventListener('change', handleViewportChange);
    return () => mediaQuery.removeEventListener('change', handleViewportChange);
  }, []);

  useEffect(() => {
    if (!isAccountOpen) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (
        accountContainerRef.current &&
        !accountContainerRef.current.contains(event.target as Node)
      ) {
        setIsAccountOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsAccountOpen(false);
        accountButtonRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isAccountOpen]);

  const handleSelectRoute = (routeId: RouteId) => {
    onNavigate(routeId);
    setWindowState('open');
    setIsDrawerOpen(false);
    setIsAccountOpen(false);
  };

  const handleResetWindow = () => {
    setWindowState('open');
    setWindowOffset({ x: 0, y: 0 });
  };

  return (
    <div className="desktop-os">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <DesktopBackdrop />

      {/* Thin OS-Style Top Menu Bar */}
      <header className="os-menubar">
        <div className="os-menubar-inner">
          <div className="os-menubar-left">
            <a
              href="#/overview"
              className="os-brand-link"
              onClick={(event) => {
                event.preventDefault();
                handleSelectRoute('overview');
              }}
            >
              <BrandLogo size={16} />
              <span className="os-brand-name">
                Battery Teardown
                <span className="sr-only"> Intelligence Platform</span>
              </span>
            </a>

            <nav className="desktop-nav" aria-label="Primary">
              <NavList activeRoute={activeRoute} onSelect={handleSelectRoute} variant="desktop" />
            </nav>
          </div>

          <div className="os-menubar-right">
            <button
              type="button"
              className="os-icon-control os-desktop-only"
              aria-label="Reset window position"
              title="Reset window position"
              onClick={handleResetWindow}
            >
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <rect
                  x="2"
                  y="3"
                  width="12"
                  height="10"
                  rx="2"
                  stroke="currentColor"
                  strokeWidth="1.6"
                />
                <line x1="2" y1="6.5" x2="14" y2="6.5" stroke="currentColor" strokeWidth="1.4" />
              </svg>
            </button>

            <div ref={accountContainerRef} className="account-menu-anchor">
              <button
                ref={accountButtonRef}
                type="button"
                className="btn-3d btn-3d--primary btn-3d--sm"
                aria-label={user ? `Account: ${user.displayName}` : 'Sign in'}
                aria-expanded={isAccountOpen}
                aria-controls={ACCOUNT_PANEL_ID}
                onClick={() => setIsAccountOpen((open) => !open)}
              >
                <AccountIcon className="os-btn-icon" />
                <span className="account-button-label">{user ? user.displayName : 'Sign in'}</span>
              </button>

              {isAccountOpen ? (
                <div
                  id={ACCOUNT_PANEL_ID}
                  role="region"
                  aria-label="Account status"
                  className="account-popover stack-3"
                >
                  {user ? (
                    <>
                      <div className="stack-2">
                        <p className="type-heading-sm">{user.displayName}</p>
                        <p className="type-small">{user.email}</p>
                        <div className="catalogue-badge-row">
                          {user.roles.map((role) => (
                            <span key={role} className="role-badge">
                              {ROLE_LABELS[role]}
                            </span>
                          ))}
                        </div>
                      </div>
                      <a
                        href="#/settings"
                        className="btn-3d btn-3d--secondary"
                        onClick={(event) => {
                          event.preventDefault();
                          handleSelectRoute('settings');
                        }}
                      >
                        <span>Manage account &amp; roles</span>
                        <ArrowRightIcon />
                      </a>
                      <button
                        type="button"
                        className="btn-3d btn-3d--secondary"
                        onClick={() => {
                          setIsAccountOpen(false);
                          void logout();
                        }}
                      >
                        Sign out
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="stack-2">
                        <span className="badge-pill">Signed out</span>
                        <p className="type-heading-sm">Workspace access</p>
                        <p className="type-small">
                          Sign in or register an account to access the Battery Catalogue and
                          role-based workflows.
                        </p>
                      </div>
                      <a
                        href="#/settings"
                        className="btn-3d btn-3d--primary"
                        onClick={(event) => {
                          event.preventDefault();
                          handleSelectRoute('settings');
                        }}
                      >
                        <span>Sign in / Register</span>
                        <ArrowRightIcon />
                      </a>
                    </>
                  )}
                </div>
              ) : null}
            </div>

            <button
              type="button"
              className="os-icon-control mobile-menu-trigger"
              aria-label="Open navigation menu"
              aria-expanded={isDrawerOpen}
              aria-controls={MOBILE_DRAWER_ID}
              onClick={() => {
                setIsAccountOpen(false);
                setIsDrawerOpen(true);
              }}
            >
              <MenuIcon />
            </button>
          </div>
        </div>
      </header>

      {/* Responsive Mobile Navigation Drawer */}
      <dialog
        ref={dialogRef}
        id={MOBILE_DRAWER_ID}
        className="mobile-drawer"
        aria-label="Navigation"
        onClose={() => setIsDrawerOpen(false)}
        onClick={(event) => {
          if (event.target === dialogRef.current) {
            setIsDrawerOpen(false);
          }
        }}
      >
        <div className="mobile-drawer-header">
          <div className="os-brand-link">
            <BrandLogo size={18} />
            <span className="os-brand-name">Battery Teardown</span>
          </div>

          <button
            type="button"
            className="os-icon-control"
            aria-label="Close navigation menu"
            autoFocus
            onClick={() => setIsDrawerOpen(false)}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="mobile-drawer-body">
          <nav aria-label="Mobile primary" className="stack-3">
            <p className="type-label">Sections</p>
            <NavList activeRoute={activeRoute} onSelect={handleSelectRoute} variant="mobile" />
          </nav>
        </div>

        <div className="mobile-drawer-footer stack-2">
          <p className="type-label">{user ? user.displayName : 'Not signed in'}</p>
          <p className="type-small">
            {user
              ? user.roles.map((r) => ROLE_LABELS[r]).join(', ')
              : 'Open Settings to sign in or register.'}
          </p>
        </div>
      </dialog>

      {/* Retro Desktop Workspace Stage (Icons + Central Draggable Window) */}
      <div className="desktop-stage">
        <DesktopIcons side="left" activeRoute={activeRoute} onSelect={handleSelectRoute} />

        <main className="desktop-window-slot">
          <DesktopWindow
            title={`Battery Teardown — ${currentRoute.label}`}
            windowState={windowState}
            offset={windowOffset}
            onOffsetChange={setWindowOffset}
            onMinimise={() => setWindowState('minimised')}
            onClose={() => setWindowState('closed')}
            onRestore={handleResetWindow}
          >
            {children}
          </DesktopWindow>
        </main>

        <DesktopIcons side="right" activeRoute={activeRoute} onSelect={handleSelectRoute} />
      </div>
    </div>
  );
}
