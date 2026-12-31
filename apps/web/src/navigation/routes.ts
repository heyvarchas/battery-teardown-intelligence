export type RouteId =
  | 'overview'
  | 'battery-catalogue'
  | 'procedures'
  | 'teardown-sessions'
  | 'incidents'
  | 'analytics'
  | 'evidence'
  | 'activity'
  | 'settings';

export interface NavRoute {
  id: RouteId;
  index: string;
  label: string;
  summary: string;
  emptyTitle: string;
  emptyDescription: string;
  emptyStatusLabel: string;
}

export const NAV_ROUTES: readonly NavRoute[] = [
  {
    id: 'overview',
    index: '01',
    label: 'Overview',
    summary:
      'Central workspace for battery catalogue governance, controlled documentation procedures, teardown session tracking, evidence traceability, and incident workflows.',
    emptyTitle: 'No workspace records available yet',
    emptyDescription:
      'Sign in and select an active organization workspace to view live battery catalogue, procedure, session, evidence, and incident summaries.',
    emptyStatusLabel: 'Workspace ready',
  },
  {
    id: 'battery-catalogue',
    index: '02',
    label: 'Battery Catalogue',
    summary:
      'Structured reference registry of battery packs, modules, and cells documented for teardown analysis.',
    emptyTitle: 'No battery specifications registered',
    emptyDescription:
      'Battery pack architectures, chemistry classifications, and component specifications will be listed here once added to the catalogue.',
    emptyStatusLabel: 'Catalogue empty',
  },
  {
    id: 'procedures',
    index: '03',
    label: 'Procedures',
    summary:
      'Controlled documentation and governance procedures with immutable version history, independent review workflows, and SHA-256 integrity hashing.',
    emptyTitle: 'No governance procedures defined',
    emptyDescription:
      'Controlled documentation templates and version-reviewed procedures will appear here once authored in this workspace.',
    emptyStatusLabel: 'No procedures',
  },
  {
    id: 'teardown-sessions',
    index: '04',
    label: 'Teardown Sessions',
    summary:
      'Chronological operational logs tracking teardown sessions, pinned approved procedure versions, operator assignments, and append-only observations.',
    emptyTitle: 'No teardown sessions recorded',
    emptyDescription:
      'Planned, active, and completed teardown sessions will appear here once scheduled in this workspace.',
    emptyStatusLabel: 'No sessions',
  },
  {
    id: 'incidents',
    index: '05',
    label: 'Incidents',
    summary:
      'Structured incident management log for operational anomalies, process deviations, equipment issues, data integrity exceptions, and safety concerns.',
    emptyTitle: 'No incidents logged',
    emptyDescription:
      'Reported operational incidents, investigation notes, and immutable lifecycle histories will appear here when recorded.',
    emptyStatusLabel: 'No incidents',
  },
  {
    id: 'analytics',
    index: '06',
    label: 'Analytics',
    summary:
      'Operational intelligence aggregated directly from battery catalogue, procedure, teardown session, and incident records.',
    emptyTitle: 'No operational data for selected filters',
    emptyDescription:
      'Charts and summaries reflect real database records only. Adjust your filters or switch dataset scope to inspect DEMO records.',
    emptyStatusLabel: 'No data',
  },
  {
    id: 'evidence',
    index: '07',
    label: 'Evidence',
    summary:
      'Hash-verified photos, inspection documents, and reference files linked relationally to battery packs, procedures, sessions, and incidents.',
    emptyTitle: 'No evidence files available',
    emptyDescription:
      'Authorized uploads, SHA-256 verification records, and linked documentation will appear here once uploaded.',
    emptyStatusLabel: 'No evidence',
  },
  {
    id: 'activity',
    index: '08',
    label: 'Activity',
    summary:
      'Organization-scoped notifications for incident assignments, procedure reviews, teardown session updates, and workspace invitations.',
    emptyTitle: 'No notifications yet',
    emptyDescription:
      'In-app notifications for assignments, procedure reviews, session status changes, and invitations will appear here.',
    emptyStatusLabel: 'All caught up',
  },
  {
    id: 'settings',
    index: '09',
    label: 'Settings',
    summary:
      'Organization workspace management, member roles, invitations, account security, and audit history.',
    emptyTitle: 'Workspace settings',
    emptyDescription:
      'Sign in to manage organizations, invitations, role assignments, and organization-scoped audit logs.',
    emptyStatusLabel: 'Settings ready',
  },
] as const;

export const DEFAULT_ROUTE_ID: RouteId = 'overview';

export function getRouteById(id: RouteId): NavRoute {
  const found = NAV_ROUTES.find((route) => route.id === id);
  return found ?? NAV_ROUTES[0]!;
}

export function resolveRouteFromHash(hash: string): RouteId {
  const normalized = hash.replace(/^#\/?/, '').trim().toLowerCase();
  const match = NAV_ROUTES.find((route) => route.id === normalized);
  return match ? match.id : DEFAULT_ROUTE_ID;
}
