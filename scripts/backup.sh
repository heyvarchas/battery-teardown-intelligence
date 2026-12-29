#!/usr/bin/env bash
# Coordinated backup of PostgreSQL database + persistent evidence storage.
#
# Consistency guarantee:
#   1. Because evidence files are append-only/immutable and written to disk BEFORE
#      the database record commits, taking the PostgreSQL snapshot FIRST and the
#      evidence archive SECOND guarantees every database evidence row has its
#      backing SHA-256-verified object present in the file archive.
#
# Usage:
#   DATABASE_URL="postgresql://..." EVIDENCE_STORAGE_DIR="/var/lib/bti/evidence" \
#     ./scripts/backup.sh ./backups

set -euo pipefail

BACKUP_ROOT="${1:-./backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BUNDLE_DIR="${BACKUP_ROOT}/bti-backup-${TIMESTAMP}"

: "${DATABASE_URL:?DATABASE_URL must be set}"
: "${EVIDENCE_STORAGE_DIR:?EVIDENCE_STORAGE_DIR must be set}"

if [ ! -d "${EVIDENCE_STORAGE_DIR}" ]; then
  echo "[backup] ERROR: EVIDENCE_STORAGE_DIR does not exist: ${EVIDENCE_STORAGE_DIR}" >&2
  exit 1
fi

umask 077
mkdir -p "${BUNDLE_DIR}"

echo "[backup] Step 1/3: Creating consistent PostgreSQL custom-format dump..."
pg_dump \
  --format=custom \
  --no-owner \
  --no-acl \
  --file="${BUNDLE_DIR}/database.dump" \
  "${DATABASE_URL}"

echo "[backup] Step 2/3: Archiving persistent evidence storage (excluding .tmp)..."
tar \
  --exclude='.tmp' \
  -czf "${BUNDLE_DIR}/evidence.tar.gz" \
  -C "${EVIDENCE_STORAGE_DIR}" \
  .

echo "[backup] Step 3/3: Writing SHA-256 manifest..."
(
  cd "${BUNDLE_DIR}"
  sha256sum database.dump evidence.tar.gz > SHA256SUMS
)

cat <<EOF > "${BUNDLE_DIR}/metadata.txt"
created_at_utc=${TIMESTAMP}
backup_order=postgres_then_evidence
format=pg_dump_custom+tar_gz
EOF

echo "[backup] Backup complete: ${BUNDLE_DIR}"
