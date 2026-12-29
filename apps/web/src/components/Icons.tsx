import type { RouteId } from '../navigation/routes';

interface IconProps {
  className?: string;
}

function SvgFrame({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <svg
      className={className}
      width="18"
      height="18"
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function MenuIcon({ className }: IconProps) {
  return (
    <SvgFrame className={className}>
      <line x1="3" y1="5" x2="15" y2="5" />
      <line x1="3" y1="9" x2="15" y2="9" />
      <line x1="3" y1="13" x2="15" y2="13" />
    </SvgFrame>
  );
}

export function CloseIcon({ className }: IconProps) {
  return (
    <SvgFrame className={className}>
      <line x1="4" y1="4" x2="14" y2="14" />
      <line x1="14" y1="4" x2="4" y2="14" />
    </SvgFrame>
  );
}

export function AccountIcon({ className }: IconProps) {
  return (
    <SvgFrame className={className}>
      <circle cx="9" cy="6" r="2.75" />
      <path d="M3.75 14.75c.7-2.4 2.7-3.75 5.25-3.75s4.55 1.35 5.25 3.75" />
    </SvgFrame>
  );
}

export function ArrowRightIcon({ className }: IconProps) {
  return (
    <SvgFrame className={className}>
      <line x1="3.5" y1="9" x2="14" y2="9" />
      <polyline points="9.5 4.5 14 9 9.5 13.5" />
    </SvgFrame>
  );
}

export function BellIcon({ className }: IconProps) {
  return (
    <SvgFrame className={className}>
      <path d="M13.5 12.25H4.5c.85-1 1.25-2.1 1.25-3.75a3.25 3.25 0 0 1 6.5 0c0 1.65.4 2.75 1.25 3.75Z" />
      <path d="M7.5 14.5a1.5 1.5 0 0 0 3 0" />
    </SvgFrame>
  );
}

export function RouteIcon({ routeId, className }: { routeId: RouteId; className?: string }) {
  switch (routeId) {
    case 'overview':
      return (
        <SvgFrame className={className}>
          <rect x="2.5" y="2.5" width="5.25" height="5.25" rx="1.25" />
          <rect x="10.25" y="2.5" width="5.25" height="5.25" rx="1.25" />
          <rect x="2.5" y="10.25" width="5.25" height="5.25" rx="1.25" />
          <rect x="10.25" y="10.25" width="5.25" height="5.25" rx="1.25" />
        </SvgFrame>
      );
    case 'battery-catalogue':
      return (
        <SvgFrame className={className}>
          <rect x="2.25" y="4.75" width="11.5" height="8.5" rx="1.75" />
          <line x1="15.75" y1="7.5" x2="15.75" y2="10.5" />
          <line x1="6" y1="7.5" x2="6" y2="10.5" />
          <line x1="9.5" y1="7.5" x2="9.5" y2="10.5" />
        </SvgFrame>
      );
    case 'procedures':
      return (
        <SvgFrame className={className}>
          <rect x="3.5" y="2.25" width="11" height="13.5" rx="2" />
          <line x1="6.5" y1="6.25" x2="11.5" y2="6.25" />
          <line x1="6.5" y1="9.25" x2="11.5" y2="9.25" />
          <line x1="6.5" y1="12.25" x2="9.5" y2="12.25" />
        </SvgFrame>
      );
    case 'teardown-sessions':
      return (
        <SvgFrame className={className}>
          <rect x="2.5" y="2.5" width="13" height="13" rx="2" />
          <line x1="2.5" y1="6.75" x2="15.5" y2="6.75" />
          <line x1="7" y1="6.75" x2="7" y2="15.5" />
        </SvgFrame>
      );
    case 'incidents':
      return (
        <SvgFrame className={className}>
          <path d="M9 2.75 15.5 14.5H2.5L9 2.75Z" />
          <line x1="9" y1="7.25" x2="9" y2="10.25" />
          <circle cx="9" cy="12.5" r="0.6" fill="currentColor" stroke="none" />
        </SvgFrame>
      );
    case 'analytics':
      return (
        <SvgFrame className={className}>
          <line x1="3" y1="14.5" x2="15" y2="14.5" />
          <rect x="4" y="9" width="2.5" height="5.5" rx="0.5" />
          <rect x="7.75" y="6" width="2.5" height="8.5" rx="0.5" />
          <rect x="11.5" y="3.5" width="2.5" height="11" rx="0.5" />
        </SvgFrame>
      );
    case 'evidence':
      return (
        <SvgFrame className={className}>
          <rect x="2.5" y="3.5" width="13" height="11" rx="2" />
          <circle cx="6.5" cy="7.5" r="1.25" />
          <path d="M3.5 13l3.25-3 2.5 2.25L12 9.25 14.5 13" />
        </SvgFrame>
      );
    case 'activity':
      return <BellIcon className={className} />;
    case 'settings':
      return (
        <SvgFrame className={className}>
          <line x1="2.5" y1="5.75" x2="15.5" y2="5.75" />
          <circle cx="6.5" cy="5.75" r="1.75" fill="currentColor" />
          <line x1="2.5" y1="12.25" x2="15.5" y2="12.25" />
          <circle cx="11.5" cy="12.25" r="1.75" fill="currentColor" />
        </SvgFrame>
      );
  }
}
