# Ringkasan Arsitektur SiKantin UYM

> **Pembaruan terakhir: 16 Desember 2026** — portal tenant, onboarding peran, dan UX polish.

## 1. Tech Stack & Arsitektur Utama

- **Astro 7 + Tailwind CSS 4**: aplikasi aktif berada di `sikantin-astro/`. Astro menggunakan server output dan adapter Vercel (`sikantin-astro/astro.config.mjs`), sehingga halaman dinamis dan endpoint dapat membaca data Supabase di server.
- **Supabase**: PostgreSQL menyimpan profil, tenant, menu, pesanan, dan data pendukung. Supabase Auth menangani sesi dan role; Realtime menyegarkan stok menu, status pesanan, tenant, dan review; Edge Functions menjalankan operasi server yang membutuhkan validasi atau hak istimewa.
- **WhatsApp**: gateway Express di `sikantin-astro/server/` memakai Baileys untuk koneksi WhatsApp. Edge Functions mengirim pesan ke gateway melalui endpoint HTTP; WhatsApp adalah kanal tambahan, bukan bagian transaksi database.
- **Server-side truth**: harga, add-on, subtotal, total, dan validasi tenant/menu dihitung atau diverifikasi ulang oleh `create-guest-order`; browser tidak menjadi sumber kebenaran harga. Nomor antrean dialokasikan melalui RPC database.
- **RLS**: akses tabel dibatasi oleh Row Level Security dan role Supabase. Operasi admin/server menggunakan kredensial server hanya di lingkungan server/Edge Function; jangan pernah memasukkan service-role key ke kode browser.
- **Hardening dan rate limit**: migration `20261204000000_enterprise_security.sql` mendefinisikan policy/grant yang diperketat, `security_audit_logs`, batas chat lima pesan/menit per order dan peran, serta batas order tiga/menit per nomor telepon. Rate limit terpusat memakai `rate_limit_buckets` dan RPC `consume_rate_limit`; INSERT langsung anon ke complaints dicabut. Efektivitas live harus diverifikasi setelah migration diterapkan.
- **Pemisahan pengguna**: Mahasiswa memakai Supabase Auth dan profil/NIM. Guest memakai halaman publik dan tiket lima jam di `localStorage`; tiket adalah kemudahan UI, bukan identitas yang diverifikasi server. Cooldown server-side 10 menit menggunakan fingerprint HMAC. Mahasiswa memakai `StudentShell`, sedangkan halaman publik memakai layout publik.
- **UX polish**: greeting tenant memakai nama dari `profiles.nama` dengan emoji `🖐️`, greeting mahasiswa memakai `👋`, dan dashboard Admin tetap operasional tanpa greeting. Kelas `.emoji` menyiapkan fallback font; audit baseline target sentuh 44 px mencakup 33 file dan mencatat empat kelompok kritis (landing nav 42 px, catalog quantity 32 px, verifikasi NIM sekitar 40 px, tenant nav 42 px) serta enam kelompok menengah (back links, password toggles, pagination, filter, empty-state CTAs). Aturan dark mode dashboard tenant berada di top level, tidak tersarang di media query reduced-motion.

## 2. Peta Folder (Folder Structure)

```text
.
├── sikantin-astro/
│   ├── src/
│   │   ├── pages/       # Route Astro publik, mahasiswa flat, tenant flat, admin, checkout
│   │   ├── layouts/     # Layout HTML/SEO umum
│   │   ├── components/  # Shell responsif, katalog bersama, dan panel chat pesanan
│   │   ├── styles/      # Tailwind import serta CSS global/per halaman
│   │   ├── scripts/     # Supabase browser client, UI bersama, dan order-chat.js
│   │   └── lib/         # Supabase client untuk query Astro server
│   ├── tests/
│   │   ├── security/    # 4 security E2E tests
│   │   ├── website/     # 5 website E2E tests
│   │   ├── fixtures/    # Human interaction helpers
│   │   └── reporters/   # Custom Markdown reporter
│   ├── playwright.config.ts
│   ├── .env.test.example
│   └── server/          # HTTP gateway WhatsApp Express dan koneksi Baileys
├── SECURITY/            # Internal, gitignored; laporan Playwright tidak di-commit
└── supabase/
    ├── migrations/      # Perubahan skema, RLS, RPC, trigger, dan Realtime
    └── functions/       # Supabase Edge Functions dan helper bersama
```

- Helper rate limit terpusat: `supabase/functions/_shared/rate-limit.ts`.
- Route utama: `sikantin-astro/src/pages/`.
- Route utama bersifat flat: katalog tenant publik memakai `src/pages/[tenantSlug].astro` (`/<tenantSlug>`); portal tenant memakai `/tenant-dashboard`, `/tenant-pesanan`, `/tenant-menu`, `/tenant-riwayat`, dan `/tenant-profil-toko` dengan layout bersama `src/layouts/TenantShell.astro`. Login berada di `/tenant-login`. Halaman mahasiswa memakai nama `mahasiswa-*.astro`, tanpa direktori `pages/mahasiswa/`; katalog mahasiswa berada pada `pages/mahasiswa-katalog/[slug].astro`.
- Peta route mahasiswa: `/mahasiswa-dashboard`, `/mahasiswa-login`, `/mahasiswa-pusat-bantuan`, `/mahasiswa-favorit`, `/mahasiswa-status-pesanan` (order aktif), `/mahasiswa-riwayat` (selesai/dibatalkan), `/mahasiswa-katalog/[slug]`, `/mahasiswa-update-password`, dan `/mahasiswa-profil` (redirect ke `/profile`).
- Autentikasi tenant: `/tenant-login`; semua lima route portal tenant memakai `TenantShell.astro` dan mengecek sesi/role serta tenant pemilik yang sama. Tidak ada direktori `pages/tenant/`.
- Layout metadata umum: `sikantin-astro/src/layouts/Layout.astro`.
- Komponen/layout bersama: `sikantin-astro/src/components/StudentShell.astro`, `sikantin-astro/src/layouts/TenantShell.astro`, `TenantCatalogShell.astro`, `TenantCatalogPage.astro`, dan `OrderChatPanel.astro`.
- Logika browser portal tenant: `sikantin-astro/src/scripts/tenant-common.js` menyediakan konteks auth/tenant bersama; `tenant-portal.js` menginisialisasi fitur sesuai route tanpa menduplikasi handler.
- Logika chat bersama: `sikantin-astro/src/scripts/order-chat.js`; mengelola RPC, private Realtime Broadcast, render pesan, dan lifecycle panel di sisi browser.
- Unread Badge: `order-chat.js` melacak hitungan pesan realtime dari lawan bicara per token/order ketika panel tertutup; badge pada tombol chat di-reset saat panel dibuka. Hitungan hanya di memori frontend, tidak disimpan di database atau lintas reload.
- Responsivitas: `StudentShell.astro` memakai sidebar pada breakpoint 768 px; `TenantShell.astro` memakai drawer mobile dan sidebar persisten mulai breakpoint `lg`. Alur Guest Tiket, Guest NIM, dan Mahasiswa menggunakan layout pelacakan yang responsif; tabel tenant membatasi scroll horizontal di wrapper.
- Gateway WA yang aktif berada di `sikantin-astro/server/`; folder `server/` tidak berada langsung di root repo.
- Root repo juga memiliki folder `css/`, `js/`, dan beberapa file lama. Untuk UI Astro, mulai penelusuran dari `sikantin-astro/src/`.
- Migration yang tersedia tidak mencakup baseline lengkap pembuatan tabel inti. `DATABASE.md` merangkum kontrak aplikasi, tetapi kondisi database live tetap perlu diverifikasi sebelum perubahan skema.
- Sitemap saat ini memuat beranda, `/bantuan`, dan katalog tenant ber-slug; route privat tidak dimasukkan. Verifikasi akses anon tenant dan konfigurasi environment pada deployment.

## 3. Panduan UI & Design System (PENTING)

### Warna & Tema

- Tailwind dipasang sebagai plugin Vite di `sikantin-astro/astro.config.mjs`; CSS memulai Tailwind dari `sikantin-astro/src/styles/global.css` dengan `@import "tailwindcss"`.
- Tidak ditemukan `tailwind.config.mjs` atau konfigurasi warna brand terpusat. `@theme` di `global.css` saat ini menetapkan font Plus Jakarta Sans; kebanyakan warna memakai palette bawaan Tailwind sebagai utility class.
- **Primary (contoh yang umum)**: `bg-blue-700`/`hover:bg-blue-800` untuk aksi utama; beberapa CTA memakai `bg-emerald-600`/`bg-emerald-700`. Tidak ada satu class primary yang dipakai universal.
- **Secondary**: umumnya permukaan `bg-white`, border `border-slate-200`, atau slate; emerald menandai sukses/aksi positif dan amber menandai perhatian/pembayaran tunai.
- **Background**: mode terang banyak memakai `bg-slate-50` dengan card `bg-white`; mode gelap memakai `dark:bg-slate-900`/`dark:bg-slate-950`. Landing dan katalog publik juga memiliki gradient khusus di `src/styles/index.css` dan `src/styles/tenant-guest.css`.
- **Teks**: mode terang umumnya `text-slate-800`/`text-slate-900`; mode gelap `dark:text-slate-100`/`dark:text-white`. `global.css` berisi custom variant `.dark` dan override tema per halaman.
- Preferensi tema disimpan sebagai `sikantin-theme` oleh `Layout.astro`. Untuk mengubah warna satu komponen, ubah utility class pada file komponennya; untuk aturan lintas halaman, periksa juga `src/styles/global.css` dan CSS spesifik halaman. Tidak ada satu file token warna yang otomatis mengubah semua tombol.

### Layout Utama dan Navigasi

- **Publik/Guest**: `src/layouts/Layout.astro` menangani dokumen HTML, metadata SEO, canonical, Open Graph/Twitter, mode tema, dan slot halaman. Header publik biasanya didefinisikan oleh halaman atau `TenantCatalogShell.astro`.
- **Mahasiswa**: `src/components/StudentShell.astro` menyediakan header, sidebar navigasi responsif, profil, logout, dan pemeriksaan sesi/role. Halaman mahasiswa merender kontennya di dalam shell ini.
- **Tenant**: `src/layouts/TenantShell.astro` menyediakan header, nav aktif, auth, logout, drawer mobile, sidebar desktop, dan link katalog publik. Lima route: `tenant-dashboard.astro` (statistik dan **Pesanan Aktif Sekarang**), `tenant-pesanan.astro` (aksi order dan chat), `tenant-menu.astro` (CRUD menu), `tenant-riwayat.astro` (riwayat/rating/filter tanggal), dan `tenant-profil-toko.astro` (info serta upload cover). `src/scripts/tenant-common.js` menangani konteks bersama, sementara `src/scripts/tenant-portal.js` memasang perilaku per halaman.
- **Manajemen Menu Tenant**: `src/pages/tenant-menu.astro` mendukung tambah, edit, hapus, toggle stok, add-ons JSON, dan upload foto lewat authenticated Supabase client. Form tenant tidak memakai kolom `deskripsi`; kolom database tetap ada untuk konsumen lain. Migration `20261204000003_tenant_menu_crud.sql` juga menetapkan policy folder Storage per tenant.
- **Admin**: halaman admin memakai `src/layouts/AdminShell.astro` untuk sidebar, header, autentikasi/keluar, dan drawer responsif. Route terpisah berada di `src/pages/admin/`: `/admin/dashboard`, `/admin/kelola-user`, `/admin/kelola-tenant`, `/admin/kelola-menu`, `/admin/pantau-pesanan`, `/admin/laporan-keuangan`, dan `/admin/laporan-keluhan`. Dashboard merangkum jumlah order per status dan menautkan ke Pantau Pesanan; halaman itu menggabungkan status order, memfilter status/tenant, dan menyegarkan data lewat Supabase Realtime. Laporan keuangan mengambil order selesai, mengelompokkan tanggal/tenant dalam WIB, menyediakan filter periode/tenant, dan ekspor CSV. Admin Inbox memakai `src/scripts/admin-complaints.js` dengan tabel `complaints`/`complaint_replies`, filter kategori, balasan, delete admin (balasan ikut cascade), dan subscription Realtime untuk INSERT/UPDATE/DELETE.
- **Support ticket**: `/bantuan` menggunakan `src/scripts/guest-complaints.js` untuk INSERT keluhan Guest one-way. `/mahasiswa-pusat-bantuan` menggunakan `src/scripts/student-complaints.js` untuk membuat tiket, membaca riwayat/detail sendiri, dan menerima balasan Admin lewat Realtime. RLS ditetapkan pada migrations `20261213000000_admin_complaints_inbox.sql` dan `20261213000001_student_complaint_replies.sql`; migration harus diterapkan pada Supabase target agar kebijakan dan publikasi Realtime berlaku di deployment.

### Komponen Kunci

- **Card Tenant Beranda**: data dan card publik server-rendered di `src/pages/index.astro`. Card tenant untuk mahasiswa dibuat oleh fungsi `makeTenantCard` di `src/pages/mahasiswa-dashboard.astro`.
- **Panduan Peran**: modal first visit di `src/pages/index.astro` memiliki empat jalur (Pemilik Tenant, Mahasiswa, Tamu dengan NIM, Tamu Umum). Persistensi opt-out memakai `localStorage` key `sikantin_role_guide_dismissed`; focus trap, Escape/backdrop, `pageshow`, dan responsive layout dikelola di script halaman.
- **Katalog Menu**: `src/components/TenantCatalogPage.astro` dipakai oleh route publik `src/pages/[tenantSlug].astro` dan route mahasiswa `src/pages/mahasiswa-katalog/[slug].astro`. Renderer menampilkan badge `Tersedia`/`Habis`; menu habis diredupkan dan kontrol jumlah/add-on dinonaktifkan. Subscription `UPDATE` per `tenant_id` menyinkronkan stok dan mengeluarkan menu habis dari cart. Migration `20261204000002_public_menu_stock_visibility.sql` mengizinkan anon/authenticated membaca menu untuk tenant yang ada; `20261204000004_menu_items_realtime.sql` mendaftarkan tabel ke publication; Edge Function checkout tetap memfilter `tersedia = true`. Komponen mendefinisikan tipe `TenantRating` dan `MenuAddon`, mengimpor `logo-uym.png` sebagai gambar fallback, serta membaca ID menu dari atribut kartu `data-menu-id`.
- **Cover dan owner preview katalog**: renderer publik memakai `tenants.foto_url` sebagai hero dengan overlay gradient dan fallback gradient bila kosong. Sesi pemilik diperiksa bersama RPC `is_tenant_owner`; `.is-owner-preview` menyembunyikan kontrol cart/quantity, add-on dinonaktifkan, link kembali menuju dashboard, dan `saveCartForCheckout()` menjaga agar cart tidak disimpan dalam mode preview.
- **Status pesanan mahasiswa**: `src/pages/mahasiswa-status-pesanan.astro` menampilkan order aktif; `src/pages/mahasiswa-riwayat.astro` khusus order selesai/dibatalkan. Perubahan status direfleksikan melalui Realtime.
- **Pelacakan dan status dinamis**: halaman `cek-pesanan.astro` serta halaman status/riwayat mahasiswa menampilkan teks status berdasarkan tahap pesanan dan tipe Ambil/Antar. Countdown estimasi dihitung di browser dan diperbarui setiap 60 detik tanpa refresh; target memakai `waktu_diinginkan` atau fallback `created_at + 15 menit`. `renderOrders` dan event status mengelola satu interval countdown agar tidak bertumpuk dengan pembaruan Supabase Realtime.
- **Feedback pelacakan**: pencarian menampilkan skeleton saat memuat, pesan error pada area status yang sama saat gagal, dan penanda sukses di dalam card atau di atas daftar saat pesanan ditemukan. Input token Guest menyediakan ikon salin inline yang berubah menjadi centang hijau setelah berhasil.
- **Tombol Checkout/Keranjang**: katalog dan keranjang berada di `TenantCatalogPage.astro`; ID kartu masuk ke cart `sessionStorage`. Flow Mahasiswa juga menyimpan `sikantin_order_origin=mahasiswa-dashboard` dan `sikantin_order_catalog_path`; tombol kembali/redirect selesai menuju dashboard sesuai origin. Guest kembali ke katalog/beranda, termasuk fallback saat sessionStorage kosong.
- **Form Checkout**: `src/pages/checkout.astro`, termasuk QRIS/tunai, Ambil/Antar, alamat delivery, dan pilihan estimasi WIB. Guest NIM memakai floating modal untuk password dashboard melalui `validate-nim-password` (`verify_jwt=false`); jika valid, nama/no_telepon profil diisi read-only. Slot waktu yang sudah lewat dianggap untuk hari berikutnya.
- **Token warning order baru**: `checkout.astro` menyimpan token order di sessionStorage key `sikantin_new_order_just_created` sebelum redirect. `cek-pesanan.astro` membandingkan flag dengan token URL, menampilkan banner salin/dismiss, lalu menghapus flag saat dismiss.
- **Tiket Guest**: `src/pages/ambil-tiket-tamu.astro` memanggil public Edge Function `create-guest-ticket` (`verify_jwt=false`), yang memakai RPC `claim_guest_ticket_cooldown` dan tabel `guest_ticket_cooldowns` (service_role-only, RLS aktif). Cooldown 10 menit per fingerprint HMAC IP/User-Agent mengembalikan 429 dengan waktu tunggu. Tiket ber-expiry 5 jam disimpan di `localStorage`; interval dan storage event di `index.astro`, `checkout.astro`, serta `ambil-tiket-tamu.astro` memperbarui UI tanpa refresh. Tiket bukan data database/Auth, dan Edge Function order belum memeriksa expiry/ownership server-side.
- **Cover tenant**: `tenant-profil-toko.astro` mengunggah cover ke Storage dan menyimpan public URL di `tenants.foto_url`; katalog publik memakai URL itu sebagai hero image.
- **Chat order**: panel bersama di `src/components/OrderChatPanel.astro`; interaksi browser dan Realtime berada di `src/scripts/order-chat.js`. Widget tampil sebagai bottom sheet di mobile (tinggi 80dvh, safe-area) dan fixed di pojok kanan bawah desktop (380×500 px). Tombol pembeli ada di `src/pages/cek-pesanan.astro`; tombol tenant ada pada kartu order aktif di `src/pages/tenant-pesanan.astro`.

## 4. Peta Database & Backend

### Tabel Utama

- `profiles`: profil pengguna, NIM, nama, nomor kontak, avatar, dan role (`mahasiswa`, `pemilik_tenant`, `admin`).
- `tenants`: identitas tenant, pemilik, slug, lokasi, status/jadwal buka, kontak, dan konfigurasi QRIS.
- `menu_items`: menu tenant, harga, ketersediaan, kategori, foto, waktu persiapan, dan add-on.
- `orders`: pemesan, tenant, token pelacakan, status, total, nomor antrean, pembayaran QRIS/tunai, bukti transfer, tipe ambil/antar, alamat antar, alasan pembatalan, dan waktu diinginkan.
- `order_items`: snapshot item, jumlah, harga/subtotal, catatan, serta add-on ketika order dibuat.
- `order_messages`: pesan chat order; akses langsung ditutup dan riwayat/pengiriman memakai RPC berbasis token, dengan private Realtime Broadcast per order.
- `security_audit_logs`: catatan sebagian kejadian keamanan yang dapat direkam trigger/RPC; tidak mencatat otomatis seluruh kegagalan RLS.
- Tabel pendukung yang ditambahkan migration antara lain `favorites`, `tenant_reviews`, `menu_reviews`, `tenant_daily_order_counters`, `messages`, dan `guest_ticket_cooldowns` (fingerprint HMAC serta waktu cooldown; bukan penyimpanan tiket).

### RPC, Trigger, dan Migration

- Migration berada di `supabase/migrations/`. Kelompok order terbaru: `20261203000000_order_delivery_details.sql`, `20261203000001_cancel_guest_order.sql`, `20261203000002_order_desired_time.sql`, `20261203000003_order_messages_chat.sql`, dan `20261204000000_enterprise_security.sql` (policy/grant, audit terbatas, rate limit). C1 `20261216000000_decouple_tenant_reviews.sql` memisahkan review dari siklus hidup order; C2 `20261216000001_recycle_temporary_data.sql` menambahkan cleanup service-role/admin dan jadwal pg_cron.
- RPC penting: `next_tenant_queue_number` untuk antrean harian; `lookup_guest_order_with_queue` untuk pelacakan token, yang mengembalikan `tipe_pesanan`, `alamat_antar`, dan `waktu_diinginkan`; `cancel_guest_order` untuk membatalkan status awal order dengan token; `get_order_messages`/`send_order_message` untuk riwayat/pengiriman chat; `can_subscribe_to_order_chat` untuk policy Broadcast; `get_public_tenant_ratings`/`submit_guest_order_rating` untuk rating; `set_tenant_manual_status`/`refresh_tenant_open_status` untuk status tenant.
- Migration `20261204000001_guest_order_delivery_details.sql` memperluas JSON response RPC pelacakan dengan detail tipe/pengantaran tanpa mengubah validasi atau logika bisnisnya.
- Trigger penting: proteksi perubahan role profil, pembentukan slug tenant, broadcast perubahan status order, pengisian waktu selesai, private Broadcast pesan baru, dan rate limit insert order. `order_messages` tidak memakai akses tabel langsung atau publication `postgres_changes`.
- Skema awal tabel inti tidak seluruhnya tersedia sebagai migration di repo. Gunakan migration baru untuk perubahan database dan cocokkan kondisi live; jangan menganggap dokumentasi repo sebagai dump database produksi.

### Supabase Edge Functions

| Function | Tugas utama |
|---|---|
| `create-guest-order` | Checkout Guest/Mahasiswa; validasi tenant, profil/NIM, menu, harga/add-on, pembayaran, dan pengantaran; membuat order/antrean serta mengirim notifikasi WhatsApp best-effort. |
| `lookup-guest-order` | Mengambil ringkasan pesanan untuk pelacakan menggunakan token. |
| `validate-nim` | Memeriksa NIM mahasiswa terhadap profil yang terdaftar. |
| `validate-nim-password` | Public (`verify_jwt=false`); memverifikasi password mahasiswa melalui Supabase Auth untuk alur checkout Guest NIM. |
| `create-guest-ticket` | Public (`verify_jwt=false`); membuat tiket browser 5 jam setelah cooldown 10 menit melalui RPC. |
| `create-guest-complaint` | Menerapkan rate limit Guest lalu menyimpan complaint dengan service role; anon tidak dapat INSERT langsung. |
| `notify-order-rejected` | Memeriksa JWT, role dan kepemilikan tenant/order yang dibatalkan, lalu mencoba mengirim alasan pembatalan ke pembeli. |
| `notify-buyer-cancelled` | Setelah RPC pembatalan, memeriksa token, status dan alasan tersimpan sebelum mencoba WA ke nomor pembeli (bukan tenant); template saat ini menyebut “dibatalkan oleh kantin” meski pembeli dapat menjadi pemicu. |
| `create-user` | Membuat akun mahasiswa atau pemilik tenant untuk admin. |
| `manage-user` | Menghapus user melalui alur admin dengan pemeriksaan role dan kepemilikan tenant. |
| `admin-reset-password` | Reset akun mahasiswa melalui alur admin. |

File function berada di `supabase/functions/<nama>/index.ts`. Helper `supabase/functions/_shared/notify-whatsapp.ts` tersedia, tetapi handler order saat ini memiliki helper WhatsApp sendiri; jangan menganggap perubahan helper bersama otomatis mengubah format kedua notifikasi order.

### WhatsApp Gateway

- HTTP gateway aktif: `sikantin-astro/server/index.cjs`, endpoint pengiriman `POST /send`.
- Koneksi/sesi dan pengiriman Baileys: `sikantin-astro/server/wa-service.cjs`; konfigurasi Supabase server-side berada di `sikantin-astro/server/lib/supabase.cjs`.
- Gateway dapat mencatat metadata pesan masuk ke tabel `messages`. Kredensial API gateway, Supabase service-role key, dan file sesi Baileys hanya untuk server; jangan dicantumkan di dokumentasi atau browser.

## 5. Panduan Modifikasi Cepat (How-To)

- **Mengubah warna tombol secara luas**: tidak ada token primary global. Ubah utility class pada komponen/halaman yang memakai tombol tersebut; periksa `src/styles/global.css` untuk override lintas halaman dan CSS khusus seperti `src/styles/index.css` atau `src/styles/tenant-dashboard.css`.
- **Menambah status pesanan**: status saat ini berupa string, bukan enum pusat. Telusuri dan sesuaikan setidaknya:
  - nilai status awal di `supabase/functions/create-guest-order/index.ts`;
  - aksi order di `sikantin-astro/src/pages/tenant-pesanan.astro`, riwayat/filter tanggal di `tenant-riwayat.astro`, serta counter statistik di `tenant-dashboard.astro`;
  - progres dan tampilan status di `sikantin-astro/src/pages/cek-pesanan.astro`;
  - status aktif dan riwayat mahasiswa di `sikantin-astro/src/pages/mahasiswa-status-pesanan.astro` dan `mahasiswa-riwayat.astro`;
  - aturan terkait penyelesaian/rating di migration `20261102000000_order_feedback.sql` dan notifikasi pembatalan di `supabase/functions/notify-order-rejected/index.ts`.
- **Mengubah format pesan WhatsApp**:
  - notifikasi order baru ke pembeli dan pemilik tenant: `supabase/functions/create-guest-order/index.ts`;
  - pesan penolakan: `supabase/functions/notify-order-rejected/index.ts`.
  - Pengiriman gateway di `sikantin-astro/server/index.cjs` hanya menangani transport; format isi pesan dibentuk di Edge Function.
- **Mengubah UI/logic Chat Realtime**:
  - Markup dan aksesibilitas panel: `sikantin-astro/src/components/OrderChatPanel.astro`.
  - Subscribe private Broadcast, load/send RPC, render bubble, dan lifecycle: `sikantin-astro/src/scripts/order-chat.js`.
  - Tombol/integrasi sisi pembeli: `sikantin-astro/src/pages/cek-pesanan.astro`; sisi tenant: `sikantin-astro/src/pages/tenant-pesanan.astro`.
  - Skema, validasi RPC, policy topic, dan trigger: `supabase/migrations/20261203000003_order_messages_chat.sql`.
  - Token order adalah bearer credential untuk tracking, pembatalan guest, riwayat chat, dan subscribe channel. Pemegang token dapat bertindak sebagai pembeli; tenant harus authenticated sebagai pemilik untuk mengirim sebagai tenant. Jangan menganggap private channel menghilangkan risiko token bocor.
  - Unread Badge diperbarui pada listener Broadcast di `order-chat.js`; periksa juga `setUnreadTargets` di halaman pembeli/tenant agar badge per order menerima target yang sesuai. Hitungan di-reset saat `open()` dan tidak persisten.
- **Mengubah layout responsif**: cek `StudentShell.astro` bersama style pada halaman mahasiswa; breakpoint sidebar 768 px harus tetap sama antara class responsif, CSS media query, dan `matchMedia`. Untuk chat, periksa `OrderChatPanel.astro` (`dvh`, safe-area); untuk scroll tabel tenant, periksa wrapper `overflow-x-auto overscroll-x-contain`.
- **Mengubah pembatalan order**:
  - Pembeli: UI dan pemanggilan `cancel_guest_order` di `sikantin-astro/src/pages/cek-pesanan.astro`; aturan status/reason di migration `20261203000001_cancel_guest_order.sql`; notifikasi di `supabase/functions/notify-buyer-cancelled/index.ts`.
  - Tenant: daftar status dan update di `sikantin-astro/src/pages/tenant-pesanan.astro`; notifikasi di `supabase/functions/notify-order-rejected/index.ts`.
- **Menambah menu Sidebar Mahasiswa**: ubah navigasi di `sikantin-astro/src/components/StudentShell.astro`; sesuaikan route/halaman yang dituju.
- **Menambah route navigasi Tenant**: perbarui daftar nav dan `activePage` di `sikantin-astro/src/layouts/TenantShell.astro`, lalu buat route baru di `sikantin-astro/src/pages/`.
- **Mengubah CRUD Menu Tenant**: markup berada di `tenant-menu.astro`; data/UI handler bersama berada di `src/scripts/tenant-portal.js`.
- **Menambah/ubah skema database**: buat migration SQL baru di `supabase/migrations/`, lalu sesuaikan Edge Function, query, dan UI yang menggunakan kolom/aturan tersebut.

## 6. Testing (Playwright E2E)

- Dari `sikantin-astro/`, jalankan `npm run test:e2e`, `npm run test:e2e:security`, atau `npm run test:e2e:website`. Suite terakhir lulus 9/9 pada 15 Desember 2026 (4 security + 5 website); regression website setelah UX polish milestone lulus 5/5.
- `playwright.config.ts` merekam video; `tests/fixtures/human.ts` menyediakan simulasi interaksi bertahap. `tests/reporters/markdown-reporter.ts` memisahkan laporan security dan website.
- Video/screenshot berada di `sikantin-astro/test-results/`; laporan Markdown dibuat di root `SECURITY/hasil-audit-*.md`. Keduanya berada pada lokasi gitignored dan tidak di-commit.

