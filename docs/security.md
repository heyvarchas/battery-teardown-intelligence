# Security Architecture & Hardening

## 1. Authentication & Session Security

- **Password Hashing:** Argon2id (`argon2` native bindings, memory-hard hashing) with constant-time dummy verification on unknown email logins to mitigate timing-based account enumeration.
- **Session Tokens:** Cryptographically random 32-byte tokens stored in PostgreSQL strictly as `HMAC-SHA-256(rawToken, AUTH_SECRET)` digests -- raw session tokens are never stored in the database or written to logs.
- **Cookie Flags:** `HttpOnly`, `SameSite=Lax`, `Path=/`, explicit expiry (`SESSION_TTL_HOURS`), and `Secure=true` by default in `staging` and `production` (`COOKIE_SECURE`).
- **Session Fixation & Revocation:** Logging in revokes any prior session cookie attached to the request; logout revokes the session hash immediately; deactivating a user revokes all active sessions for that user.

## 2. Controlled Initial Administrator Bootstrap

- Uncontrolled first-registration administrator promotion is **hard-disabled** in `staging` and `production` (`ALLOW_UNCONTROLLED_FIRST_ADMIN_BOOTSTRAP` throws on startup if set to `true` in strict environments).
- Fresh environments reject uninvited registration with `403 BOOTSTRAP_REQUIRED` until an operator runs the controlled CLI bootstrap (`npm run admin:bootstrap`).
- `ALLOW_PUBLIC_REGISTRATION` defaults to `false` in `staging`/`production`, requiring a valid organization invitation token (`403 INVITATION_REQUIRED`) for all subsequent registrations.

## 3. Rate Limiting & CSRF Defense

- **Auth Rate Limiting:** [rateLimit.ts](../apps/api/src/middleware/rateLimit.ts) enforces bounded fixed-window rate limits with `RateLimit-*` and `Retry-After` headers (`429 RATE_LIMIT_EXCEEDED`) on `POST /api/auth/login`, `POST /api/auth/register`, and `POST /api/organizations/invitations/accept`. Configure `TRUST_PROXY=1` behind Nginx/ALB so limits apply per client IP.
- **Defense-in-Depth CSRF Protection:** [csrf.ts](../apps/api/src/middleware/csrf.ts) protects cookie-authenticated and `/api/auth/*` state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) by combining:
  1. `SameSite=Lax` HTTP-only cookies
  2. Fetch Metadata enforcement (`Sec-Fetch-Site: cross-site` rejected with `403 CSRF_CROSS_SITE_BLOCKED`)
  3. Strict `Origin` / `Referer` allowlist verification against `CORS_ORIGIN` and the request's own reverse-proxied host (`403 CSRF_ORIGIN_DENIED`)
- **HTTP Security Headers:** [securityHeaders.ts](../apps/api/src/middleware/securityHeaders.ts) sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin`, `Strict-Transport-Security` (in strict envs), and `Cache-Control: no-store` on sensitive endpoints.

## 4. Organization Isolation, RBAC & Separation of Duties

- Every operational route requires `requireActiveOrganization` or `requirePermission(...)`; client-supplied `X-Organization-Id` headers are verified against live `ACTIVE` memberships and `ACTIVE` organization status (`403 ORGANIZATION_ACCESS_DENIED` / `403 ORGANIZATION_SUSPENDED`).
- Platform Administration (`User.isPlatformAdmin`, `/api/platform/*`) is strictly separated from organization operational data and tenant audit logs.
- **Separation of Duties:** Authors and submitters cannot approve or reject their own procedure versions (`403 SELF_APPROVAL_FORBIDDEN`). AI-generated content cannot be submitted or approved (`422 AI_CONTENT_APPROVAL_FORBIDDEN`). Safety-concern incidents require `safety:manage` authority to resolve or close.
- **Notification Permission Recheck:** Possessing a notification never grants access to its linked record; `GET /api/notifications/:id/target` rechecks live permissions and availability before navigation.

## 5. File Upload/Download & Invitation Token Security

- **Evidence Files:** Client filenames are sanitized and never used for disk paths; storage keys are server-generated (`YYYY/MM/<uuid>.<ext>`) with regex & prefix-containment path-traversal protection; file signatures (magic bytes / UTF-8 + active-content rejection) and streaming size limits are enforced; downloads verify `SHA-256` before streaming and send `Content-Disposition: attachment` + `X-Content-Type-Options: nosniff`.
- **Invitation Tokens:** Stored solely as `HMAC-SHA-256` hashes, never returned in list responses or written to `AuditLog` or notification text, bound to the invitee's exact email, single-use, revocable, and time-limited (`1–168` hours).
- **Error & Log Redaction:** Stack traces and internal error details are hidden in `staging` and `production`. Structured logs automatically redact keys matching password, secret, token, cookie, authorization, key, and PostgreSQL URIs.

## 6. Known Limitations

- **Single-process rate limiter:** In-memory rate limiting is suitable for single-instance pilot deployments; horizontal scaling requires a shared store (e.g., Redis).
- **No PostgreSQL RLS yet:** See [docs/database-recovery.md](database-recovery.md#4-database-tenant-isolation-model-honest-status).
- **No MFA / Enterprise SSO:** Password + HTTP-only session authentication only in this milestone.
- **No outbound email delivery:** Invitation tokens are shown once in the UI/API for secure out-of-band delivery; notifications are in-app only.
