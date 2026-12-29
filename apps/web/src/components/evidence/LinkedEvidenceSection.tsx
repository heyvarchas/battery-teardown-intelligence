import { EVIDENCE_CATEGORY_LABELS, type EvidenceDetail } from '@battery-teardown/shared';
import { useEffect, useState } from 'react';

import { getEvidenceDownloadUrl, listEvidence, type ListEvidenceParams } from '../../api/evidence';

interface LinkedEvidenceSectionProps {
  title?: string;
  filter: Pick<
    ListEvidenceParams,
    'batteryPackId' | 'teardownSessionId' | 'incidentId' | 'procedureId'
  >;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function LinkedEvidenceSection({
  title = 'Linked evidence & media',
  filter,
}: LinkedEvidenceSectionProps) {
  const [items, setItems] = useState<EvidenceDetail[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const { batteryPackId, teardownSessionId, incidentId, procedureId } = filter;

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    void listEvidence(
      { batteryPackId, teardownSessionId, incidentId, procedureId },
      controller.signal,
    )
      .then((res) => {
        setItems(res.items);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setItems([]);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => controller.abort();
  }, [batteryPackId, teardownSessionId, incidentId, procedureId]);

  return (
    <section className="stack-2" aria-label={title}>
      <h3 className="type-label">
        {title} ({items.length})
      </h3>

      {isLoading ? (
        <p className="setup-status-note">Loading linked evidence...</p>
      ) : items.length === 0 ? (
        <p className="type-small">No evidence files linked to this record.</p>
      ) : (
        <ul className="proc-step-list" role="list">
          {items.map((item) => (
            <li key={item.id} className="proc-subcard stack-2">
              <div className="catalogue-item-top">
                <div className="catalogue-badge-row">
                  {item.isDemo ? <span className="demo-badge">DEMO</span> : null}
                  <span className="badge-pill">{item.evidenceCode}</span>
                  <span className="badge-pill">{EVIDENCE_CATEGORY_LABELS[item.category]}</span>
                  {item.storageStatus === 'ARCHIVED' ? (
                    <span className="proc-status proc-status--archived">ARCHIVED</span>
                  ) : null}
                </div>
                <a
                  href={getEvidenceDownloadUrl(item.id, false)}
                  className="btn-3d btn-3d--secondary btn-3d--sm"
                >
                  Download
                </a>
              </div>
              <p className="type-small">
                <strong>{item.originalFilename}</strong> ({item.mimeType},{' '}
                {formatBytes(item.fileSizeBytes)})
              </p>
              {item.isPreviewableImage ? (
                <img
                  src={getEvidenceDownloadUrl(item.id, true)}
                  alt={`${item.originalFilename} evidence preview`}
                  className="evidence-thumb"
                  loading="lazy"
                />
              ) : null}
              <p className="setup-status-note proc-hash">
                SHA-256: {item.sha256Hash.slice(0, 24)}…
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
