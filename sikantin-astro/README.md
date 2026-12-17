# SiKantin UYM Astro

> **Last updated: 16 December 2026** — tenant portal, role guide, and UX polish milestone.

## Astro application

```sh
npm install
npm run dev
npm run build
npm run preview
```

The app uses Astro's Node standalone adapter for server-rendered routes, including the dynamic public tenant catalog route `/<tenantSlug>` and `/sitemap.xml`. Static routes such as `/checkout`, `/mahasiswa-login`, and `/tenant-login` take precedence over the tenant-slug fallback. Configure `PUBLIC_SUPABASE_URL` and `PUBLIC_SUPABASE_ANON_KEY` in the Astro app environment; do not add a service-role key or WhatsApp gateway credentials to the Astro deployment.

### Cloud UYM Node.js deployment

Select Node.js 22.x in the Cloud UYM panel. Use `npm install && npm run build` as the build command and `npm start` as the start command; `npm start` runs `node ./dist/server/entry.mjs`. Set the two public Supabase variables above in the panel and attach `https://sikantin.cloud.uym.ac.id` as the domain. See [DEPLOYMENT.md](./DEPLOYMENT.md) for the full setup and standalone smoke test.

## Main Features

- The landing page shows a first-visit Role Guide for Tenant Owners, Students, NIM Guests, and General Guests; the opt-out choice can be stored in `localStorage`.
- Admins can delete complaints from the inbox; related replies are removed by FK cascade and Realtime refreshes other admin tabs.
- Tenant owners can view their public catalog in view-only Preview Mode without cart or ordering controls; other visitors can order normally.
- Public catalogs use the tenant cover image as a hero, with a gradient fallback.
- The tenant dashboard emphasizes **Pesanan Aktif Sekarang** (currently active orders), separate from order history.
- The tenant portal has five routes (`/tenant-dashboard`, `/tenant-pesanan`, `/tenant-menu`, `/tenant-riwayat`, `/tenant-profil-toko`) sharing a responsive `TenantShell`.
- After a successful order, `/cek-pesanan` shows a banner reminding the buyer to save the token and provides a copy action.
- The tenant menu form does not use the `deskripsi` field; the database column remains available for other uses.

## Testing (Playwright E2E)

The suite contains 4 security tests and 5 website tests; all 9 last passed on 15 December 2026. The website regression after UX polish passed 5/5. Install Chromium and create a local test environment from the template before running it:

```powershell
Copy-Item .env.test.example .env.test.local
# Fill in Supabase and dedicated test-account values in .env.test.local.
npx playwright install chromium
npm run test:e2e:security
npm run test:e2e:website
npm run test:e2e
```

Video and screenshot artifacts go to `test-results/`. The Markdown reports are written to `../SECURITY/hasil-audit-*.md`; both locations are gitignored and are not committed. Use synthetic test accounts and data.

## Guest orders and Supabase

Apply the migrations in `../supabase/migrations` before deploying the app. Deploy the `validate-nim`, `validate-nim-password`, `create-guest-ticket`, `create-guest-order`, `lookup-guest-order`, and `notify-order-rejected` Edge Functions for guest ordering and order notifications. `validate-nim-password` is public (`verify_jwt = false`), verifies the student's internal Auth credentials using the anon client, and reads the matching profile server-side; it returns only the name and phone number after successful authentication. Supabase Auth rate limits password sign-ins. Never expose the service-role key to the browser. `create-user` and `admin-reset-password` are administrator-only student-account functions.

Tenant slugs are generated from the tenant name and made unique if names collide. Public tenant links are `/<tenantSlug>`. Students without a guest ticket enter a NIM; after it is found by `validate-nim`, checkout asks for the dashboard password through a floating modal and calls `validate-nim-password`. A successful check fills the name and phone from the student profile as read-only fields; the phone is not entered manually. This password verification is currently a UI gate only: `create-guest-order` does not require a proof token that it succeeded. Guests create a Guest Ticket at `/ambil-tiket-tamu` through public `create-guest-ticket` (`verify_jwt = false`), which uses `claim_guest_ticket_cooldown` to enforce a 10-minute cooldown per HMAC fingerprint derived from IP and User-Agent and returns HTTP 429 with a wait time during cooldown. The returned `sikantin_guest_ticket` has `expires_at` five hours from creation (not 24 hours) and stays in browser `localStorage`; interval and storage-event checks in the home, checkout, and ticket pages remove expired tickets and update the UI without a reload. Tickets are a client-side convenience, not a server-verifiable identity credential; the explicit guest-ticket flow does not require the NIM/profile lookup used by the regular guest checkout flow. Apply the cooldown migration and deploy the Edge Function before enabling ticket creation in production.

For student orders started from `/mahasiswa-dashboard`, the catalog saves `sikantin_order_origin=mahasiswa-dashboard` and `sikantin_order_catalog_path` in `sessionStorage`. Checkout and order-tracking back links and the completion redirect return to the dashboard for that origin. Guest back links return to the tenant catalog and completion returns to `/`. If session storage is empty (for example, in a new tab), checkout uses the guest fallback.

Checkout supports pickup (`ambil`) and delivery (`antar`). Delivery requires an address, stored in `orders.alamat_antar`; apply `../supabase/migrations/20261203000000_order_delivery_details.sql` before deploying the updated checkout and Edge Function.

Guest QRIS checkout requires a JPG/PNG proof image up to 5 MB. The `create-guest-order` Edge Function validates the image, uploads it to the `bukti-transfer` bucket using the service role, and stores its public URL in `orders.bukti_transfer`. The bucket is public-read so tenant dashboards can display proof links; do not upload documents containing unrelated personal or financial details.

Order tracking uses a cryptographically random token as a bearer credential. Guest order rows are not readable through the public database API; the `lookup_guest_order_with_queue` RPC returns the order summary, including `tipe_pesanan`, `alamat_antar`, and `waktu_diinginkan`, for a valid token. The RPC response fields are supplied by migration `../supabase/migrations/20261204000001_guest_order_delivery_details.sql`. Treat the token as private.

For an `antar` order with status `Siap diambil`, the tracking page renders “Segera Diantar”, a delivery icon, delivery instructions, and the stepper label “Diantar”. Pickup orders retain the pickup UI. Status changes from the tenant dashboard refresh the tracking UI in realtime.

The catalog displays `Tersedia` and `Habis` badges and disables controls for unavailable items. Migration `../supabase/migrations/20261204000002_public_menu_stock_visibility.sql` allows `anon` and `authenticated` to read either stock state when the related tenant exists. Apply it to the target Supabase project for unavailable rows to appear in public catalogs; checkout still rejects unavailable items server-side.

The tenant dashboard supports menu create, edit, delete, stock toggling, and add-ons; the tenant form does not use the database `deskripsi` column. Apply `../supabase/migrations/20261204000003_tenant_menu_crud.sql` before deploying it; the migration adds `menu_items.deskripsi` and scopes `menu-images` writes to the authenticated tenant's own tenant-ID folder while retaining admin access and public reads. Apply `../supabase/migrations/20261204000004_menu_items_realtime.sql` to publish menu updates for live catalog stock synchronization.

Buyers can cancel orders in `Menunggu Verifikasi` or `Menunggu` from `/cek-pesanan` using the order token. The `cancel_guest_order` database RPC checks the status and records the required cancellation reason. Tenant owners can cancel orders through the tenant dashboard while they are `Menunggu Verifikasi`, `Menunggu`, or `Diproses`; the dashboard then attempts to send the buyer a WhatsApp notification.

## Order chat and responsive UI

The buyer tracking page and tenant dashboard share `src/components/OrderChatPanel.astro` and `src/scripts/order-chat.js`. Chat history and sends use the `get_order_messages` and `send_order_message` RPCs; new messages arrive through private Supabase Realtime Broadcast, not `postgres_changes` on `order_messages`. The chat button shows an unread badge when a message from the other role arrives while that order's panel is closed. Opening the panel resets the in-memory counter; it is not a persisted read receipt and resets on page reload. Tenant unread counters are maintained separately for each active order.

The responsive UI has been tested on mobile and desktop. The student sidebar changes between drawer and desktop layout at 768px; the chat panel uses dynamic viewport height and bottom safe-area padding; tenant order tables scroll within their own horizontal wrapper, and action buttons have larger touch targets.

Migration `../supabase/migrations/20261204000000_enterprise_security.sql` defines stricter RLS/grants, limited security audit logging, and database rate limits of five chat messages per minute per order/sender role and three orders per minute per normalized phone number. Apply and verify this migration on the target Supabase project before describing these controls as live. RLS denials are not captured by row triggers; use database logs or `pgaudit` for those events.

The tenant portal uses `TenantShell.astro` across `/tenant-dashboard` (sales stats and prominent active orders), `/tenant-pesanan` (active orders/actions/chat), `/tenant-menu` (menu CRUD and stock), `/tenant-riwayat` (completed/cancelled orders, ratings, date filters), and `/tenant-profil-toko` (tenant details and cover upload). Shared auth context and page-specific behavior live in `src/scripts/tenant-common.js` and `src/scripts/tenant-portal.js`. The dashboard filters active order statuses; the orders page loads `order_items.add_ons`, shows add-on names and extra prices, and subscribes to tenant-filtered order INSERT/UPDATE/DELETE events.

The public catalog uses `tenants.foto_url` as a cover hero with a gradient fallback. When the authenticated tenant owner visits their own catalog, the `is_tenant_owner` check enables a view-only preview: cart controls are hidden, the back link returns to the tenant dashboard, and checkout cart saving is guarded. Other visitors retain normal ordering controls.

After checkout, `checkout.astro` stores the new order token in the `sikantin_new_order_just_created` session-storage flag before redirecting. `cek-pesanan.astro` shows the token warning only when the flag matches the URL token; the buyer can copy the token or dismiss the banner, which clears the flag.

The landing page's role guide is implemented in `src/pages/index.astro`. It offers four role paths and stores the opt-out choice as `sikantin_role_guide_dismissed` in `localStorage`; closing without opting out does not persist the dismissal.

After an order reaches `Selesai`, its token can be used to submit one 1–5 star rating and optional feedback (up to 1000 characters) for the order's tenant. Ratings and feedback are stored in `tenant_reviews`; direct guest table access is disabled, and `submit_guest_order_rating` verifies the token and completed status before saving. `orders.completed_at` is set when the order reaches `Selesai`. Public catalog pages read aggregated averages through `get_public_tenant_ratings`. Apply `20261029000001_tenant_reviews.sql`, then `20261102000000_order_feedback.sql` and `20261103000000_tenant_reviews_realtime.sql` from `../supabase/migrations` to bring the repository's review schema and Realtime publication up to date. Existing per-menu ratings are migrated to one rounded average per order.

`/tenant-riwayat` shows completed-order history with menu/add-on details, total, rating, optional feedback, and completion time. It listens for `tenant_reviews` changes to refresh the history and filters by date; tenant scope is enforced by the authenticated owner query. The `/tenant-dashboard` sales summary filters Today, Last 7 Days, and This Month (default Today), calculated in the browser from the tenant's loaded orders using `created_at` in `Asia/Jakarta`; cancelled orders are excluded from revenue. Applying migrations in the repository does not prove that the target Supabase project's publication, policies, or jobs are configured as intended; verify them on the live project.

Daily queue numbers increase continuously for each tenant and restart at `A-01` when the date changes in the `Asia/Jakarta` timezone. Apply `../supabase/migrations/20261029000003_restore_daily_queue_numbering.sql` to restore this behavior if the queue-cycle migration was previously applied.

## WhatsApp order notifications

The `create-guest-order` Edge Function sends a receipt to `orders.phone` and a new-order notification to the tenant through the local Baileys gateway over an ngrok HTTPS tunnel. `notify-order-rejected` sends the rejection reason to the buyer. Both order functions contain their WhatsApp helper inline; they do not import `_shared`. Set `WA_GATEWAY_URL`, `WA_API_KEY`, and the public application base URL in `APP_URL` as Supabase Edge Function secrets. The buyer receipt includes the tenant, queue number, saved menu details, order total, and a token link to `/cek-pesanan`. If the gateway or `APP_URL` is not configured, or a send fails, the database order operation remains independent of message delivery and the response indicates the notification result. Student registration does not send WhatsApp.

To run the local gateway, set `WA_API_KEY` to a random secret with at least 32 characters in the gateway's separate environment, then run `npm run wa:server`. The server binds to `127.0.0.1` by default. Keep the WhatsApp session files outside the repository and do not add gateway credentials to the Cloud UYM Astro app.

## WhatsApp gateway

On the separate gateway host, configure `SUPABASE_URL`, `SUPABASE_KEY`, and `WA_API_KEY` in that host's private environment. `SUPABASE_KEY` is required only by the gateway and must never be copied into the Astro app or committed. The gateway records incoming text-message metadata in `public.messages`; it does not download media content. Apply `../supabase/migrations/20261027000008_whatsapp_messages.sql` before connecting WhatsApp.

The HTTP gateway listens on `PORT` (or legacy `WA_PORT`) and accepts Indonesian mobile numbers beginning with `628` and messages up to 4096 characters. The API key is required. `WA_HOST` defaults to `127.0.0.1`; keep it bound to localhost and expose it through ngrok rather than binding the gateway directly to the network.

To connect Supabase to the local gateway:

1. Install and authenticate the ngrok CLI on the gateway host. Configure `SUPABASE_URL`, the gateway-only `SUPABASE_KEY`, and a random `WA_API_KEY` of at least 32 characters in that host's private environment.
2. Start the gateway with `npm run wa:server` (or `node index.js` from the repository root). Scan the displayed WhatsApp QR code if this session has not been linked.
3. In another terminal, run `npm run wa:tunnel`. Copy the HTTPS forwarding URL shown by ngrok.
4. In the linked Supabase project, set Edge Function secrets using the ngrok URL, the exact same API key configured in the gateway, and the public site URL: `supabase secrets set WA_GATEWAY_URL=https://<your-ngrok-domain> WA_API_KEY=<your-random-secret> APP_URL=https://sikantin.cloud.uym.ac.id`.
5. Deploy or redeploy `create-guest-order` and `notify-order-rejected` as needed, then place a test order and check their function logs. In `supabase/config.toml`, both have `verify_jwt = false`; rejection still requires a valid bearer token and the owning tenant's role in function code.

The free ngrok URL can change when its tunnel restarts; update the `WA_GATEWAY_URL` secret each time it changes. Keep both terminals running while Supabase needs to send messages. Do not share or commit the service-role key, gateway API key, or Baileys session files.

## SEO and sitemap

`Layout.astro` generates page-specific title, description, keywords, canonical, Open Graph, and Twitter Card metadata. Private pages use `noIndex` to emit `noindex, nofollow`; the student shell also applies it to student pages.

`/robots.txt` allows public routes, disallows private login/dashboard/profile/checkout/order-tracking paths, and points crawlers to the production `/sitemap.xml`. The dynamic sitemap contains the homepage, public `/bantuan` page, and every public `/<tenantSlug>` catalog page; private student pages and checkout/order-tracking routes are excluded. Tenant rows are fetched in pages to avoid Supabase's default row limit, and `updated_at` is used for catalog `lastmod` when available. The endpoint requires `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_ANON_KEY`, and anonymous read access to the relevant tenant data. It falls back to querying only `slug` if `updated_at` is unavailable; verify the live grants/policies before deployment.

WhatsApp session files stay in the existing `auth_info_baileys` directory outside this project. Set `WA_AUTH_DIR` to use a different session location. Do not copy or commit session credentials.

`npm run wa:connect` starts only the WhatsApp connection and QR display without starting the HTTP API. Do not run it at the same time as `npm run wa:server`, since both use the same WhatsApp session.

## Routes

- `/` — guest tenant directory
- `/<tenantSlug>` — guest tenant menu/catalog
- `/mahasiswa-katalog/<slug>` — student tenant menu/catalog inside the student shell
- `/bantuan` — public help center
- `/mahasiswa-pusat-bantuan` — student help center inside the student shell
- `/mahasiswa-login`, `/mahasiswa-dashboard`, `/mahasiswa-favorit` — student portal routes
- `/mahasiswa-status-pesanan`, `/mahasiswa-riwayat` — active and completed/cancelled student orders
- `/tenant-login` — tenant owner login
- `/checkout?tenant=<slug>` — separate checkout for the selected tenant
- `/cek-pesanan` — token-based order tracking
- `/sitemap.xml` — generated public sitemap
- `/robots.txt` — crawler directives and sitemap location
- `/tenant-dashboard` — tenant home, sales stats, latest orders
- `/tenant-pesanan`, `/tenant-menu`, `/tenant-riwayat`, `/tenant-profil-toko` — tenant portal routes
- `/admin/login` — administrator login
- `/admin/dashboard` — administrator overview
- `/admin/kelola-user`, `/admin/kelola-tenant`, `/admin/kelola-menu` — administrator CRUD pages
- `/admin/pantau-pesanan` — administrator order monitoring with status/tenant filters and Realtime updates
- `/admin/laporan-keuangan` — completed-order revenue report with WIB time/tenant filters and CSV export
- `/admin/laporan-keluhan` — administrator complaint inbox with category filter, Realtime updates, and stored replies
