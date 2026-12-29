#!/usr/bin/env bash
# Coordinated restore of PostgreSQL database + persistent evidence storage.
#
# Usage:
#   DATABASE_URL="postgresql://..." EVIDENCE_STORAGE_DIR="/var/lib/bti/evidence" \
#     ./scripts/restore.sh ./backups/bti-backup-20261229T120000Z --confirm-restore

set -euo pipefail

BUNDLE_DIR="${1:-}"
CONFIRM_FLAG="${2:-}"

if [ -z "${BUNDLE_DIR}" ] || [ "${CONFIRM_FLAG}" != "--confirm-restore" ]; then
  echo "Usage: DATABASE_URL=... EVIDENCE_STORAGE_DIR=... $0 <backup-bundle-dir> --confirm-restore" >&2
  exit 1
fi

: "${DATABASE_URL:?DATABASE_URL must be set}"
: "${EVIDENCE_STORAGE_DIR:?EVIDENCE_STORAGE_DIR must be set}"

if [ ! -f "${BUNDLE_DIR}/SHA256SUMS" ]; then
  echo "[restore] ERROR: Missing SHA256SUMS manifest in ${BUNDLE_DIR}" >&2
  exit 1
fi

echo "[restore] Step 1/3: Verifying SHA-256 backup integrity..."
(
  cd "${BUNDLE_DIR}"
  sha256sum -c SHA256SUMS
)

echo "[restore] Step 2/3: Restoring evidence files into ${EVIDENCE_STORAGE_DIR}..."
mkdir -p "${EVIDENCE_STORAGE_DIR}"
chmod 700 "${EVIDENCE_STORAGE_DIR}"
tar -xzf "${BUNDLE_DIR}/evidence.tar.gz" -C "${EVIDENCE_STORAGE_DIR}"

echo "[restore] Step 3/3: Restoring PostgreSQL database..."
pg_restore \
  --clean \
  --if-exists \
  --no-owner \
  --no-acl \
  --dbname="${DATABASE_URL}" \
  "${BUNDLE_DIR}/database.dump"

echo "[restore] Restore complete. Next steps:"
echo "  1. Run: npm exec -w @battery-teardown/api -- prisma migrate status"
echo "  2. Restart the API and verify GET /api/health/ready returns 200 OK"
echo "  3. Spot-check evidence downloads (SHA-256 verification runs automatically on retrieval)"
