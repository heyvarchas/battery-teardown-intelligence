# Database, Backup, Recovery & Evidence Storage

## 1. Migration Workflow

All schema changes are tracked as forward-only incremental Prisma migrations under `apps/api/prisma/migrations/`.

- **Controlled deployment command:** `npm run db:migrate` (executes `prisma migrate deploy` -- never `prisma migrate dev` and never destructive resets).
- In `docker-compose.prod.yml`, the one-shot `migrate` service applies pending migrations after `postgres` passes health checks and before `api` starts.
- Never run destructive migrations (`DROP TABLE`, column drops, or data-deleting transforms) automatically during deployment.

### Rollback Strategy

Prisma migrations are forward-only. If a release introduces a schema or application issue:

1. **Application-only issue with backwards-compatible schema:** Roll back the `api` and `web` container image tags without altering the database.
2. **Schema migration issue:**
   - Stop `api` and `web` containers so no new writes occur.
   - Restore the pre-deployment PostgreSQL + evidence backup bundle created right before the release (see Section 2), **or** author and test a forward-fix migration.
   - Verify schema alignment with `npm exec -w @battery-teardown/api -- prisma migrate status`.

## 2. Coordinated PostgreSQL & Evidence Backup / Restore

Operational evidence files are stored on persistent storage (`EVIDENCE_STORAGE_DIR` / `evidence_data` Docker volume) while their metadata and `SHA-256` digests live in PostgreSQL.

### Consistency Guarantee

Because uploaded evidence objects are immutable and written to disk **before** the database `evidence` row is committed, [scripts/backup.sh](../scripts/backup.sh) captures backups in this strict order:

1. **`pg_dump --format=custom`** (consistent point-in-time PostgreSQL snapshot)
2. **`tar -czf evidence.tar.gz`** (evidence directory archive, excluding `.tmp/`)
3. **`sha256sum`** manifest (`SHA256SUMS`) covering both archives

Any file uploaded after step 1 is harmlessly absent from the database snapshot; every `evidence` row in the database snapshot is guaranteed to have its exact SHA-256-verified binary present in `evidence.tar.gz`.

### Running a Backup

```bash
DATABASE_URL="postgresql://..." \
EVIDENCE_STORAGE_DIR="/var/lib/bti/evidence" \
  ./scripts/backup.sh /var/backups/bti
```

Store resulting backup bundles encrypted off-host with retention aligned to your organization's compliance policy.

### Running a Restore

```bash
# 1. Stop API traffic before restoring
docker compose -f docker-compose.prod.yml stop web api

# 2. Verify checksums and restore evidence + database
DATABASE_URL="postgresql://..." \
EVIDENCE_STORAGE_DIR="/var/lib/bti/evidence" \
  ./scripts/restore.sh /var/backups/bti/bti-backup-<TIMESTAMP> --confirm-restore

# 3. Restart services and verify readiness
docker compose -f docker-compose.prod.yml up -d api web
```

### Practical Recovery Checklist

- [ ] Confirm target backup bundle `SHA256SUMS` passed verification (`sha256sum -c SHA256SUMS`)
- [ ] Confirm `api` and `web` services were stopped prior to `pg_restore`
- [ ] Run `prisma migrate status` and confirm zero pending or failed migrations
- [ ] Confirm `GET /api/health/ready` returns `200 OK` (`database: "ok"`, `storage: "ok"`)
- [ ] Sign in as an authorized user and verify organization listing, procedures, sessions, incidents, and notifications
- [ ] Download a representative evidence file (`GET /api/evidence/:id/download`) to confirm end-to-end `SHA-256` verification succeeds
- [ ] Confirm audit logs from before the incident remain intact

## 3. Evidence Storage Operations & Future Object Storage Migration

- **Non-public storage:** `EVIDENCE_STORAGE_DIR` (`/var/lib/bti/evidence`) is never served by Nginx or mounted into `apps/web`. All access goes through authorized streaming Express endpoints (`GET /api/evidence/:id/download`).
- **Persistence:** `docker-compose.prod.yml` mounts the named volume `evidence_data` at `/var/lib/bti/evidence`, surviving `api` container restarts and recreations.
- **Permissions:** Directory mode `0700`, files written with mode `0600`, owned by non-root user `bti` (UID `1001`).
- **Integrity:** Uploads compute `SHA-256` on the server while streaming; downloads verify `SHA-256` in constant time (`crypto.timingSafeEqual`) before streaming and fail closed (`500 INTEGRITY_CHECK_FAILED`) if a file is missing or tampered.
- **Retention & Archival:** Evidence records are soft-archived (`storageStatus = ARCHIVED`) and associations are soft-removed (`removedAt`) so audit provenance is never silently destroyed.
- **Object storage migration path:** [evidenceStorage.ts](../apps/api/src/storage/evidenceStorage.ts) exposes the `EvidenceStorage` interface (`saveFromStream`, `verifyAndOpenReadStream`, `deleteTemporaryObject`). Future migration to GCS/S3 only requires implementing an object-storage adapter behind this interface and copying existing `YYYY/MM/<uuid>.<ext>` keys to the bucket without changing database IDs or hashes.

## 4. Database Tenant Isolation Model (Honest Status)

Tenant isolation is currently enforced at **two layers**:

1. **Application & Repository Layer:** Every API route resolves `activeOrganizationId` server-side from validated `OrganizationMembership` records and passes `organizationId` into every Prisma query, lookup, and raw SQL analytics query.
2. **PostgreSQL Relational Constraint Layer:** Every operational table carries a non-nullable `organization_id` foreign key, organization-scoped unique codes (`(organization_id, code)`), and composite foreign keys `(parent_id, organization_id)` preventing cross-tenant child/parent links in PostgreSQL (including `notification_preferences(organization_id, user_id) -> organization_memberships(organization_id, user_id)`).

> **Important Disclosure:** **PostgreSQL Row-Level Security (RLS) is NOT currently implemented.** Database isolation relies on the repository/middleware scoping and composite foreign keys described above. Any direct SQL query executed outside the API with superuser/owner database credentials bypasses application-level tenant filters. Introducing a dedicated non-superuser DB role with PostgreSQL RLS policies (`SET LOCAL app.current_organization_id`) is recommended before scaling to untrusted multi-organization SaaS deployments.
