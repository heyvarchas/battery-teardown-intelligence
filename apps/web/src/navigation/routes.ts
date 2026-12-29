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
      'Central workspace for structuring battery teardown intelligence, engineering procedures, disassembly records, and safety incident logs.',
    emptyTitle: 'No operational records available',
    emptyDescription:
      'Teardown activity, catalogue summaries, and engineering records will appear here once data sources are connected and entries are recorded.',
    emptyStatusLabel: 'No data connected',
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
      'Standardized disassembly protocols, isolation steps, and inspection checklists for repeatable teardowns.',
    emptyTitle: 'No teardown procedures defined',
    emptyDescription:
      'Standard operating procedures and step-by-step safety protocols will appear here when authored or imported.',
    emptyStatusLabel: 'No procedures',
  },
  {
    id: 'teardown-sessions',
    index: '04',
    label: 'Teardown Sessions',
    summary:
      'Chronological engineering logs capturing physical disassembly runs, measurements, and observations.',
    emptyTitle: 'No teardown sessions recorded',
    emptyDescription:
      'Active and completed teardown sessions will appear here once disassembly runs are initiated and logged.',
    emptyStatusLabel: 'No sessions',
  },
  {
    id: 'incidents',
    index: '05',
    label: 'Incidents',
    summary:
      'Safety event log for thermal anomalies, mechanical hazards, and corrective actions identified during handling.',
    emptyTitle: 'No incidents logged',
    emptyDescription:
      'Reported safety observations and incident investigations will appear here when recorded.',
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
    summary: 'Workspace preferences, unit conventions, and system configuration parameters.',
    emptyTitle: 'No configurable workspace settings yet',
    emptyDescription:
      'Platform configuration options will become available here as backend services and workspace preferences are introduced.',
    emptyStatusLabel: 'Configuration pending',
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
