interface EmptyStateProps {
  statusLabel: string;
  title: string;
  description: string;
  headingLevel?: 'h2' | 'h3';
  badgeVariant?: 'default' | 'green' | 'aqua';
}

export function EmptyState({
  statusLabel,
  title,
  description,
  headingLevel = 'h2',
  badgeVariant = 'aqua',
}: EmptyStateProps) {
  const Heading = headingLevel;
  const badgeClass =
    badgeVariant === 'green'
      ? 'badge-pill badge-pill--green'
      : badgeVariant === 'aqua'
        ? 'badge-pill badge-pill--aqua'
        : 'badge-pill';

  return (
    <div className="card card--large stack-4">
      <div>
        <span className={badgeClass}>{statusLabel}</span>
      </div>
      <div className="stack-2">
        <Heading className="type-heading-md">{title}</Heading>
        <p className="type-body">{description}</p>
      </div>
    </div>
  );
}
