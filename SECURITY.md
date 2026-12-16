# Security Baseline

> Updated 16 Desember 2026 — C1/C2 data lifecycle and UX access boundaries.

This document records the current SiKantin security controls and their intended access boundaries. The table inventory and policies follow the repository migrations and the live check reported for this phase. `mahasiswa`, `pemilik_tenant`, and `admin` are authenticated users whose `profiles.peran` determines application role. `service_role` is a server-only Supabase credential and is not a browser role.

## Security Pillars

- **RLS — database:** Row Level Security is enabled for all 16 application tables listed below. Policies scope authenticated access to the user's profile, tenant ownership, or admin role; public catalog access is explicit. Guest complaints are inserted only through a rate-limited Edge Function.
- **RBAC — role and ownership:** Policies and `SECURITY DEFINER` helpers check `profiles.peran`, `auth.uid()`, tenant ownership, or possession of a guest order token. Edge Functions performing administrative mutations check the caller JWT and role.
- **Rate limiting — application/database:** counters are stored in `rate_limit_buckets` and consumed through the privileged `consume_rate_limit` RPC. Existing order, chat, and guest-ticket limits remain separate controls and are not duplicated by this migration.
- **IDS — audit events:** `security_audit_logs` records database and Edge Function security events, with severity, actor role, metadata, and a restricted Admin Viewer at `/admin/audit-log`. It is not a complete intrusion detector and does not provide alerting.
- **Operations:** Supabase Auth's built-in protections and Cloudflare/WAF, edge request controls, alerting, and operational review are manual deployment responsibilities; this repository does not configure Cloudflare rules or an IDS service.

## Public Table Access Matrix

`S` = SELECT, `I` = INSERT, `U` = UPDATE, `D` = DELETE. A dash means no direct table action for that role. “Owner” means the authenticated account owns the row's tenant. Service-role and `SECURITY DEFINER` access paths are described separately; they do not grant the same direct access to browser roles.

| `public` table | anon | mahasiswa | pemilik_tenant | admin |
|---|---|---|---|---|
| `profiles` | — | S/U own; I own student profile | S/U own | S/I/U/D |
| `tenants` | S | S | S/U own | S/I/U/D |
| `menu_items` | S for menu rows with a tenant | S | S; I/U/D own tenant | S/I/U/D |
| `orders` | — | S own | S/U own (`status`, `alasan_pembatalan` only) | S/U (`status`, `alasan_pembatalan` only) |
| `order_items` | — | S for accessible order | S for accessible tenant order | S |
| `favorites` | — | S/I/D own | — | — |
| `messages` | — | — | — | — |
| `tenant_daily_order_counters` | — | — | — | — |
| `menu_reviews` | — | — | — | — |
| `tenant_reviews` | — | — | S for own tenant via `tenant_id` | — unless also the owner of the related tenant |
| `order_messages` | — | — | — | — |
| `security_audit_logs` | — | — | — | S |
| `complaints` | — (submit through `create-guest-complaint`) | S/I own, status `Baru` | — | S/U/D |
| `complaint_replies` | — | S for replies to own complaint | — | S/I |
| `guest_ticket_cooldowns` | — | — | — | — |
| `rate_limit_buckets` | — | — | — | — |

The five pre-existing client-side deny-all tables are **`guest_ticket_cooldowns`, `menu_reviews`, `messages`, `order_messages`, and `tenant_daily_order_counters`**. The new `rate_limit_buckets` table is an additional service-role-only table. RLS is enabled and direct table privileges are withheld from `anon` and `authenticated`; selected server functions or RPCs can still access data with their own privileges.

The main policy definitions are in [`20261204000000_enterprise_security.sql`](./supabase/migrations/20261204000000_enterprise_security.sql). Supporting policies are in [`20261029000004_student_dashboard.sql`](./supabase/migrations/20261029000004_student_dashboard.sql), [`20261102000000_order_feedback.sql`](./supabase/migrations/20261102000000_order_feedback.sql), [`20261204000002_public_menu_stock_visibility.sql`](./supabase/migrations/20261204000002_public_menu_stock_visibility.sql), [`20261213000000_admin_complaints_inbox.sql`](./supabase/migrations/20261213000000_admin_complaints_inbox.sql), [`20261213000001_student_complaint_replies.sql`](./supabase/migrations/20261213000001_student_complaint_replies.sql), [`20261215000002_guest_complaint_rate_limit.sql`](./supabase/migrations/20261215000002_guest_complaint_rate_limit.sql), [`20261215000003_audit_log_enrichment.sql`](./supabase/migrations/20261215000003_audit_log_enrichment.sql), and [`20261216000000_decouple_tenant_reviews.sql`](./supabase/migrations/20261216000000_decouple_tenant_reviews.sql). The tenant review owner policy now checks `tenant_reviews.tenant_id` directly, so owner access does not depend on the associated order still existing.

## RPC Access

| RPC | Allowed caller and guard |
|---|---|
| `is_admin()` | `authenticated`; returns whether the caller's profile role is admin. |
| `is_tenant_owner(uuid)` | `authenticated`; verifies both tenant ownership and `pemilik_tenant` profile role. |
| `set_tenant_manual_status(uuid, boolean)` | `authenticated` tenant owner for the specified tenant. |
| `get_public_menu_ratings(uuid)` | `anon`, `authenticated`; returns public aggregate ratings, not direct table access. Legacy menu-rating RPC. |
| `submit_guest_menu_rating(text, uuid, integer)` | `anon`, `authenticated`; token-based legacy rating RPC. |
| `get_public_tenant_ratings(uuid)` | `anon`, `authenticated`; returns public aggregate ratings. |
| `submit_guest_order_rating(text, integer, text)` | `anon`, `authenticated`; requires a valid order token and completed order. |
| `lookup_guest_order_with_queue(text)` | `anon`, `authenticated`; token-based order lookup. |
| `cancel_guest_order(text, text)` | `anon`, `authenticated`; valid order token, reason, and cancellable order status required. |
| `get_order_messages(text)` | `anon`, `authenticated`; valid order token required. |
| `send_order_message(text, text, text)` | `anon`, `authenticated`; valid token; tenant sender must own the tenant, and the tenant cannot send as the buyer for its order. |
| `can_subscribe_to_order_chat(text)` | `anon`, `authenticated`; checks topic format and that its order token exists. |
| `next_tenant_queue_number(uuid)` | `service_role` only. |
| `claim_guest_ticket_cooldown(text)` | `service_role` only. |
| `consume_rate_limit(text, integer, integer)` | `service_role` only. |
| `cleanup_expired_rate_limits()` | `service_role` only; callable directly to clean expired rate-limit buckets. |
| `recycle_temporary_data()` | `service_role` only; scheduled weekly by `pg_cron`, deletes eligible guest data and expired buckets/cooldowns. |
| `admin_recycle_now()` | `authenticated` admin only; checks `public.is_admin()` before invoking cleanup manually. |
| `admin_search_security_audit_logs(...)` | `authenticated`; SECURITY INVOKER and table RLS limits results to admins. Used by `/admin/audit-log`. |

Trigger and scheduler functions such as `prevent_profile_role_escalation`, `enforce_order_phone_rate_limit`, `set_order_completed_at`, and `refresh_tenant_open_status` are not browser RPC interfaces.

## Data Lifecycle and UI Boundaries

- **C1 tenant reviews:** `tenant_reviews.id` is the primary key; nullable unique `order_id` references `orders(id) ON DELETE SET NULL`. Reviewer and order snapshot columns preserve the review when a temporary order is deleted. Owner reads are scoped directly through `tenant_id`, not through the order relation. See [`DATABASE.md`](./DATABASE.md) for the full schema.
- **C2 temporary-data recycle:** `recycle_temporary_data()` is executable only by `service_role`; the weekly job removes eligible guest-ticket orders and guest complaints older than seven days, plus expired rate-limit buckets and guest-ticket cooldowns. Guest NIM orders and mahasiswa complaints are explicitly excluded. `admin_recycle_now()` is the authenticated manual entry point and checks `public.is_admin()`. Order/reply children are removed by FK cascade; tenant reviews survive through C1.
- **Admin complaint deletion:** the `complaints` DELETE policy is restricted to authenticated users for whom `public.is_admin()` is true. Deleting a complaint cascades to `complaint_replies`; the admin inbox listens for Realtime changes to refresh other open tabs.
- **Owner preview:** the catalog checks the authenticated session and `is_tenant_owner` RPC before enabling `.is-owner-preview`. This is a presentation mode that hides ordering controls and guards cart saving; it is not an authorization boundary or a replacement for RLS/server validation. The public catalog data remains public by design.
- **Role guide:** the landing-page dialog stores only its dismissal preference in `localStorage` (`sikantin_role_guide_dismissed`). It does not store identity, credentials, order tokens, or grant access.

## Edge Function Access

The `verify_jwt` settings are in [`supabase/config.toml`](./supabase/config.toml). Functions marked `verify_jwt = false` are reachable through the public Edge endpoint; this does not imply that each handler accepts an unauthenticated caller. The service-role key is used internally by server functions and must never be exposed to a client.

| Edge Function | Caller access |
|---|---|
| `create-user` | Authenticated caller with admin profile role; `verify_jwt = true`. |
| `manage-user` | Authenticated caller with admin profile role; `verify_jwt = true`. |
| `admin-reset-password` | Authenticated caller with admin profile role; `verify_jwt = true`. |
| `validate-nim` | Public/anon; `verify_jwt = false`. |
| `validate-nim-password` | Public/anon with NIM/password; `verify_jwt = false`; password checked by Supabase Auth. |
| `create-guest-ticket` | Public/anon; `verify_jwt = false`; server uses service role for cooldown RPC. |
| `create-guest-order` | Public/anon guest checkout and authenticated student checkout; `verify_jwt = false`. A bearer JWT is checked when supplied, but NIM checkout has no mandatory password-proof token. |
| `lookup-guest-order` | Public/anon with an order token; `verify_jwt = false`. |
| `notify-buyer-cancelled` | Public/anon with an order token and matching saved cancellation reason; `verify_jwt = false`. |
| `create-guest-complaint` | Public/anon; `verify_jwt = false`; applies fingerprint and IP rate limits, then inserts via service role. |
| `notify-order-rejected` | Requires a valid bearer JWT and tenant-owner authorization in the handler; `verify_jwt = false` only disables gateway JWT verification. |

## Rate Limits

The new Edge Function limits use the central RPC and return HTTP 429 with `Retry-After`. The RPC uses an atomic per-key counter with a fixed window anchored at the first request; an expired key resets on its next request.

| Endpoint/action | Limit | Bucket key | Source |
|---|---:|---|---|
| Order creation | 3 per rolling minute per normalized phone | Existing order phone trigger | [`20261204000000_enterprise_security.sql`](./supabase/migrations/20261204000000_enterprise_security.sql) |
| Order chat send | 5 per rolling minute per order and sender role | Existing `send_order_message` RPC | [`20261204000000_enterprise_security.sql`](./supabase/migrations/20261204000000_enterprise_security.sql) |
| Guest Ticket creation | One per 10 minutes per HMAC IP/User-Agent fingerprint | Existing `claim_guest_ticket_cooldown` RPC | [`20261215000000_guest_ticket_cooldowns.sql`](./supabase/migrations/20261215000000_guest_ticket_cooldowns.sql) |
| `validate-nim` | 10 per 60 seconds per HMAC IP/User-Agent fingerprint | `validate-nim:fp:<fingerprint>` | [`20261215000001_rate_limit_buckets.sql`](./supabase/migrations/20261215000001_rate_limit_buckets.sql) |
| `validate-nim-password` | 10 per 60 seconds per fingerprint **and** 5 per 60 seconds per NIM | `validate-nim-password:fp:<fingerprint>` and `validate-nim-password:nim:<nim>` | Same central migration |
| `notify-buyer-cancelled` | 5 per 60 seconds per validated order token | `notify-buyer-cancelled:<token>` | Same central migration |
| `lookup-guest-order` | 60 per 60 seconds per HMAC IP/User-Agent fingerprint | `lookup-guest-order:fp:<fingerprint>` | Same central migration |
| `create-guest-complaint` | 3 per 10 minutes per HMAC IP/User-Agent fingerprint **and** 10 per hour per HMAC IP-only | `create-guest-complaint:fp:<fingerprint>` and `create-guest-complaint:ip:<hash>` | [`create-guest-complaint`](./supabase/functions/create-guest-complaint/index.ts), using the central RPC |

The central table, RPCs, and expiry index are defined in [`20261215000001_rate_limit_buckets.sql`](./supabase/migrations/20261215000001_rate_limit_buckets.sql). Fingerprint, RPC-validation, and 429 response helpers are in [`rate-limit.ts`](./supabase/functions/_shared/rate-limit.ts). Migration [`20261216000001_recycle_temporary_data.sql`](./supabase/migrations/20261216000001_recycle_temporary_data.sql) schedules `recycle_temporary_data()` every Sunday at 03:00 WIB / Saturday at 20:00 UTC and `cleanup_expired_rate_limits()` hourly. Admins can invoke `admin_recycle_now()` manually.

## Audit Event Mapping

| Action | Severity | Expected `actor_role` | Writer / table |
|---|---|---|---|
| `PROFILE_ID_CHANGE_BLOCKED` | `high` | Profile role when available | `prevent_profile_role_escalation()` trigger / `public.profiles` |
| `PROFILE_ROLE_CHANGE_BLOCKED` | `high` | Profile role when available | `prevent_profile_role_escalation()` trigger / `public.profiles` |
| `CHAT_RATE_LIMIT_EXCEEDED` | `warn` | `pembeli` or `tenant` | `send_order_message` RPC / `public.order_messages` |
| `RATE_LIMIT_DENIED_VALIDATE_NIM` | `warn` | `anon` | `validate-nim` Edge Function / `rate_limit_buckets` |
| `NIM_PROBE_UNKNOWN` | `warn` | `anon` | `validate-nim` Edge Function / `profiles` |
| `RATE_LIMIT_DENIED_VALIDATE_NIM_PASSWORD` | `warn` | `anon` | `validate-nim-password` Edge Function / `rate_limit_buckets` |
| `NIM_PASSWORD_FAILED` | `warn` | `anon` | `validate-nim-password` Edge Function / `profiles` |
| `RATE_LIMIT_DENIED_NOTIFY_CANCELLED` | `warn` | `anon` | `notify-buyer-cancelled` Edge Function / `rate_limit_buckets` |
| `RATE_LIMIT_DENIED_LOOKUP_ORDER` | `warn` | `anon` | `lookup-guest-order` Edge Function / `rate_limit_buckets` |
| `RATE_LIMIT_DENIED_GUEST_COMPLAINT` | `warn` | `anon` | `create-guest-complaint` Edge Function / `rate_limit_buckets` |

Edge Function audit writes use the service-role client. NIM values are stored only as keyed HMACs; cancellation audit metadata stores only a 12-character token prefix. The Admin Viewer uses authenticated reads subject to the existing admin-only RLS policy.

## Playwright E2E Security Suite

The suite contains four security tests:

- `rate-limit-validate-nim.spec.ts` — sends 11 `validate-nim` requests and expects rate limiting on the final call.
- `anon-complaint-direct-insert.spec.ts` — verifies direct anonymous inserts into `complaints` are blocked.
- `admin-audit-log-requires-admin.spec.ts` — verifies a student account cannot access `/admin/audit-log`.
- `admin-audit-log-loads.spec.ts` — verifies the admin viewer, filters, and audit table load for an admin.

Five website tests cover the landing page, Guest complaint form, Guest Ticket creation, read-only admin flow, and read-only student flow. All 9 tests last passed on 15 December 2026. Run from `sikantin-astro/`:

```sh
npm run test:e2e:security
npm run test:e2e:website
```

Video/screenshot artifacts are stored in `sikantin-astro/test-results/`; Markdown reports are generated in the internal, gitignored root `SECURITY/` folder.

## Known Limitations

- Guest NIM password verification is currently a checkout UI gate. `create-guest-order` does not require proof that `validate-nim-password` succeeded; a direct API caller could theoretically bypass the modal. A short-lived HMAC proof token verified by both functions is a possible backend-audit follow-up.
- Guest Ticket cooldown fingerprints include User-Agent, which a caller can change; changing IP/User-Agent can produce a different bucket.
- Guest Ticket `sikantin_guest_ticket` has a five-hour frontend expiry; `create-guest-order` does not verify ticket expiry or ownership server-side.
- Audit events cover selected known controls only. RLS-denied statements do not fire row triggers and are not automatically written to `security_audit_logs`; enable/configure `pg_audit` through the Supabase dashboard and review PostgreSQL logs as a manual operational step if database statement auditing is required.
- Expired rate-limit rows reset lazily when the same bucket is used again and are also cleaned hourly. Weekly `recycle_temporary_data()` deletes guest-ticket orders and guest complaints older than seven days, plus expired buckets and cooldowns. Guest NIM orders (`nim_guest IS NOT NULL`) and mahasiswa complaints (`user_id IS NOT NULL`) are excluded to preserve audit trails.
- Supabase Auth limits and Cloudflare/WAF protections require deployment configuration/monitoring; this repository does not provide a complete IDS, alerting, or automated incident response pipeline.
