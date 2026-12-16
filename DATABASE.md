# Database Schema — SiKantin UYM

> **Pembaruan terakhir: 15 Desember 2026** — rate limit terpusat, audit log, dan complaint Guest.
>
> Folder `SECURITY/` (internal, gitignored) berisi `user-manual-security-audit.md`, `validasi-database.md`, serta `hasil-audit-*.md` dari Playwright. Folder ini tidak di-commit.

Dokumen ini merangkum skema yang dapat diverifikasi dari SQL migrations dan query aplikasi dalam repository. Dokumen ini **bukan dump skema live** dan tidak boleh digunakan sebagai DDL pemulihan tanpa membandingkan database Supabase target.

Migration terbaru mencakup pilihan tipe pesanan/alamat, `orders.waktu_diinginkan`, pembatalan guest, fondasi chat pada `order_messages`, hardening melalui `20261204000000_enterprise_security.sql`, pembaruan respons RPC di `20261204000001_guest_order_delivery_details.sql`, visibilitas stok menu melalui `20261204000002_public_menu_stock_visibility.sql`, CRUD menu tenant dan upload foto melalui `20261204000003_tenant_menu_crud.sql`, publikasi perubahan stok melalui `20261204000004_menu_items_realtime.sql`, inbox keluhan melalui `20261213000000_admin_complaints_inbox.sql`, akses balasan mahasiswa serta Realtime melalui `20261213000001_student_complaint_replies.sql`, cooldown tiket tamu melalui `20261215000000_guest_ticket_cooldowns.sql`, bucket rate limit terpusat melalui `20261215000001_rate_limit_buckets.sql`, revoke insert langsung Guest serta index laporan melalui `20261215000002_guest_complaint_rate_limit.sql`, dan pengayaan audit serta Realtime melalui `20261215000003_audit_log_enrichment.sql`. RPC pelacakan kini mengembalikan `tipe_pesanan`, `alamat_antar`, dan `waktu_diinginkan`. Chat tidak memakai SELECT langsung atau publikasi `postgres_changes`: riwayat/pengiriman memakai RPC, sedangkan pesan baru disiarkan melalui private Realtime Broadcast per token order. Tiket Tamu berlaku 5 jam dan tabel cooldown menyimpan fingerprint HMAC dengan batas 10 menit; tabel rate limit menyimpan counter bucket bertenggat. Keberadaan migration di repository tidak membuktikan bahwa migration telah diterapkan atau diverifikasi pada Supabase live.

## 1. Catatan Sumber dan Cara Membaca

- Migration aktif ada di [`supabase/migrations/`](./supabase/migrations/).
- Repository tidak menyediakan migration baseline lengkap yang pertama kali membuat `profiles`, `tenants`, `menu_items`, `orders`, dan `order_items`.
- [`sikantin-astro/database/mysql-schema.sql`](./sikantin-astro/database/mysql-schema.sql) adalah skema MySQL lama; bukan sumber tipe/FK PostgreSQL aktif.
- Kolom yang dinyatakan **terverifikasi migration** memiliki tipe/constraint eksplisit pada SQL yang dirujuk.
- Kolom core yang dinyatakan **kontrak aplikasi** dipakai pada query aktif, tetapi tipe/constraint baseline perlu dicocokkan dengan `pg_catalog` atau Supabase Dashboard.
- Tipe core yang ditulis sebagai referensi membantu pembacaan kode, bukan jaminan bahwa seluruh database live identik.

## 2. Tabel Core

### 2.1 `profiles`

Profil aplikasi dipasangkan dengan identitas Supabase Auth. User mahasiswa memakai email internal `[NIM]@uym.ac.id` untuk autentikasi Supabase; alamat ini tidak digunakan untuk mengirim email.

| Kolom | Tipe referensi | Sifat / fungsi |
|---|---|---|
| `id` | `uuid` | ID profil yang sama dengan user Auth; baseline FK tidak disertakan dalam repo. |
| `nama` | `text` | Nama mahasiswa/pemilik yang ditampilkan. |
| `nim` | `text` | NIM mahasiswa; dicari dan divalidasi pada login/checkout. |
| `peran` | `text` | Role aplikasi: `mahasiswa`, `pemilik_tenant`, atau `admin`. Trigger membatasi perubahan role. |
| `no_telepon` | `text` | Nomor kontak mahasiswa; dapat kosong saat admin mendaftarkan akun. Profil memerlukan nomor valid untuk checkout mahasiswa. |
| `avatar_url` | `text` | URL avatar; ditambahkan melalui migration dashboard mahasiswa. |
| `created_at`, `updated_at` | `timestamptz` | Timestamp bila tersedia pada baseline; definisi aktual perlu diverifikasi. |

### 2.2 `tenants`

| Kolom | Tipe referensi | Sifat / fungsi |
|---|---|---|
| `id` | `uuid` | Primary key baseline. |
| `nama_tenant` | `text` | Nama tenant. Perubahan nama memicu pembaruan slug melalui trigger. |
| `slug` | `text` | URL tenant; trigger menghasilkan slug dan migration guest checkout menambahkan unique index serta `NOT NULL`. |
| `pemilik_id` | `uuid` | ID profil pemilik; dipakai policy pemilik tenant. FK baseline perlu diverifikasi. |
| `lokasi` | `text` | Lokasi yang ditampilkan di katalog. |
| `jam_operasional` | `text` | Teks kompatibilitas/tampilan untuk jam kerja lama. |
| `jam_buka` | `time` | Jadwal otomatis dalam zona `Asia/Jakarta` (WIB), diinput dengan format 24 jam `HH:mm`; ditambahkan oleh migration `20261029000007_tenant_operating_hours.sql`. |
| `jam_tutup` | `time` | Jadwal tutup dalam zona `Asia/Jakarta` (WIB); lebih awal dari jam buka berarti jadwal lintas tengah malam. |
| `override_until` | `timestamptz` | Batas waktu override manual; status yang dipilih dipertahankan sampai batas ini, lalu jadwal berlaku kembali. |
| `no_telepon` | `text` | Kontak tenant; ditambahkan pada migration admin CRUD. |
| `qris_image_url` | `text` | URL QRIS tenant; definisi core perlu dicocokkan dengan baseline live. |
| `status_buka` | `boolean` | Status buka/tutup efektif yang ditampilkan Admin (`/admin`) dan dipakai katalog; juga menjadi fallback jika jadwal belum diatur. Edge Function `create-guest-order` memeriksa ulang status terhadap jadwal, override, dan waktu WIB saat checkout. |
| `created_at`, `updated_at` | `timestamptz` | Timestamp baseline bila tersedia; verifikasi pada proyek live. |

Skema migration yang tersedia tidak mendefinisikan flag publikasi terpisah seperti `is_active`. Sitemap memakai tenant dengan slug non-kosong yang tersedia di katalog publik. `status_buka` hanya berarti tenant sedang buka atau tutup; tenant tutup tetap memiliki halaman katalog publik.

Constraint yang dibuat untuk jam operasi:

- `(jam_buka IS NULL) = (jam_tutup IS NULL)` — keduanya harus diisi atau dikosongkan bersama.
- `jam_buka IS NULL OR jam_buka <> jam_tutup` — jam buka dan tutup tidak boleh sama.
- Jam tutup lebih awal daripada jam buka diperbolehkan untuk tenant yang beroperasi melewati tengah malam.

Panel Admin `/admin` menampilkan status efektif `status_buka` dan menyediakan input jadwal 24 jam. Scheduler menjaga status tersebut sesuai jadwal; validasi `create-guest-order` menghitung ulang jadwal dengan zona `Asia/Jakarta` pada saat checkout, termasuk rentang lintas tengah malam, dan menghormati override yang belum kedaluwarsa. Tanpa jadwal, kedua alur menggunakan `status_buka` sebagai fallback.

### 2.3 `menu_items`

| Kolom | Tipe referensi | Sifat / fungsi |
|---|---|---|
| `id` | `uuid` | Primary key baseline. |
| `tenant_id` | `uuid` | Tenant pemilik menu; FK baseline perlu diverifikasi. |
| `nama_menu` | `text` | Nama menu dan snapshot pada order item. |
| `harga` | `numeric` | Harga satuan yang dibaca server saat checkout. |
| `kategori` | `text` | Kategori filter menu. |
| `deskripsi` | `text NULL` | Deskripsi opsional yang ditambahkan oleh migration `20261204000003_tenant_menu_crud.sql`. |
| `tersedia` | `boolean` | Status stok yang dipakai UI katalog untuk badge `Tersedia`/`Habis`; row habis ditampilkan dengan kontrol tambah dinonaktifkan. Setelah `20261204000002_public_menu_stock_visibility.sql` diterapkan, `anon` dan `authenticated` dapat membaca kedua status selama tenant terkait ada. Checkout tetap memvalidasi ketersediaan di server. |
| `foto_url` | `text` | URL foto menu. |
| `waktu_persiapan` | `integer NOT NULL DEFAULT 0` | Ditambahkan oleh migration admin CRUD. |
| `add_ons` | `jsonb NOT NULL DEFAULT '[]'::jsonb` | Array add-on; migration mensyaratkan `jsonb_typeof(add_ons) = 'array'`. |
| `created_at`, `updated_at` | `timestamptz` | Kolom baseline, bila ada; definisi aktual belum disediakan repo. |

Objek add-on pada JSON array memiliki `id`, `name`, dan `price`. Edge Function memvalidasi struktur, harga, duplikasi ID, dan memastikan add-on pilihan masih terkonfigurasi pada item.

### 2.4 `orders`

| Kolom | Tipe referensi | Sifat / fungsi |
|---|---|---|
| `id` | `uuid` | Primary key baseline. |
| `tenant_id` | `uuid` | Tenant penerima order. |
| `mahasiswa_id` | `uuid NULL` | User Auth mahasiswa login; NULL untuk guest. Migration guest secara eksplisit menghapus `NOT NULL`. |
| `nim_guest` | `text NULL` | NIM guest; ditambahkan pada migration guest checkout. |
| `nama_mahasiswa` | `text` | Snapshot nama pembeli saat transaksi. |
| `phone` | `text` | Snapshot nomor WhatsApp pembeli. |
| `nomor_pesanan` | `text` | Nomor order yang dapat ditampilkan. |
| `token_pesanan` | `text` | Token pelacakan; migration membuat unique index. Perlakukan sebagai rahasia. |
| `nomor_antrean` | `text NULL` | Nomor antrean harian, misalnya `A-01`. |
| `tanggal_antrean` | `date NULL` | Tanggal antrean WIB; unique index parsial bersama tenant dan nomor. |
| `status` | `text` | Status order; tidak ada constraint enum baseline yang disertakan. |
| `total` | `numeric` | Total hasil kalkulasi server. |
| `metode_pembayaran` | `text NOT NULL DEFAULT 'qris'` | Check eksplisit membatasi nilai ke `qris` atau `tunai`; QRIS memerlukan bukti transfer dan tunai tidak. |
| `tipe_pesanan` | `text NOT NULL DEFAULT 'ambil'` | Check membatasi nilai ke `ambil` atau `antar`; ditambahkan oleh `20261203000000_order_delivery_details.sql`. |
| `alamat_antar` | `text NULL` | Wajib dan maksimal 1000 karakter untuk `antar`; harus `NULL` untuk `ambil`, sesuai check migration delivery. |
| `waktu_diinginkan` | `timestamptz NULL` | Perkiraan waktu pengambilan/pengantaran yang dipilih pembeli; jam ditafsirkan dalam WIB. Ditambahkan oleh `20261203000002_order_desired_time.sql`. |
| `bukti_transfer` | `text NULL` | URL bukti transfer; ditulis oleh Edge Function. |
| `alasan_pembatalan` | `text NULL` | Alasan penolakan/pembatalan order. |
| `completed_at` | `timestamptz NULL` | Ditambahkan oleh migration `20261102000000_order_feedback.sql`; diisi saat status berubah menjadi `Selesai`. Data selesai yang lama di-backfill menggunakan `updated_at` atau `created_at`. |
| `tenant_whatsapp` | `text NOT NULL DEFAULT 'not_applicable'` | Status integrasi WA tenant; ditambahkan migration `20261029000005_order_tenant_whatsapp.sql`. |
| `created_at`, `updated_at` | `timestamptz` | Timestamp order; `created_at` dipakai untuk sorting/riwayat. |

Index/constraint eksplisit tambahan: unique index token pesanan; unique index parsial `(tenant_id, tanggal_antrean, nomor_antrean)` untuk baris yang memiliki tanggal dan nomor antrean.

### 2.5 `order_items`

| Kolom | Tipe referensi | Sifat / fungsi |
|---|---|---|
| `id` | `uuid` | Primary key baseline. |
| `order_id` | `uuid` | ID order induk; FK baseline perlu diverifikasi. |
| `menu_item_id` | `uuid NULL` | Referensi menu sumber bila masih tersedia. |
| `nama_menu` | `text` | Snapshot nama menu saat transaksi. |
| `harga_satuan` | `numeric` | Snapshot harga satuan; definisi baseline perlu dicek. |
| `jumlah` | `integer` | Kuantitas menu. |
| `subtotal` | `numeric` | Subtotal item/add-on yang dihitung server. |
| `catatan` | `text NULL` | Catatan item; ditambahkan oleh migration `20261027000002_order_item_notes.sql`. |
| `add_ons` | `jsonb NOT NULL DEFAULT '[]'::jsonb` | Snapshot add-on order; check memastikan nilai berbentuk array. |
| `created_at` | `timestamptz` | Timestamp baseline bila tersedia. |

Snapshot nama/harga/add-on mempertahankan rincian historis meskipun data menu berubah. FK dan aksi delete baseline harus diverifikasi sebelum membuat ulang tabel.

### 2.6 `order_messages`

Dibuat oleh migration `20261203000003_order_messages_chat.sql` untuk pesan antara pembeli dan tenant.

| Kolom | Tipe | Constraint / fungsi |
|---|---|---|
| `id` | `uuid` | PK, default `gen_random_uuid()`. |
| `order_id` | `uuid NOT NULL` | FK ke `orders(id) ON DELETE CASCADE`. |
| `sender_role` | `text NOT NULL` | Hanya `pembeli` atau `tenant`. |
| `message_text` | `text NOT NULL` | Tidak kosong, maksimal 1000 karakter. |
| `created_at` | `timestamptz NOT NULL` | Default `now()`. |

RLS aktif dan seluruh privilege tabel dicabut dari `PUBLIC`, `anon`, dan `authenticated`; RPC `get_order_messages` dan `send_order_message` adalah jalur baca/tulis klien. Pesan baru dikirim oleh trigger sebagai private Broadcast pada topic `chat:order-<token>`, bukan lewat publication `postgres_changes`. Klien tidak memperoleh policy insert untuk `realtime.messages`; pengiriman pesan harus melalui RPC yang menulis ke tabel dan memicu Broadcast.

**Batasan kredensial:** token order adalah bearer credential. `get_order_messages` mengembalikan riwayat kepada pemegang token valid; `send_order_message` menerima role `pembeli` dari pemegang token (kecuali akun pemilik tenant order tersebut) dan memeriksa `auth.uid()`/pemilik tenant untuk role `tenant`. Policy subscribe Broadcast hanya memeriksa bahwa topic memuat token order yang ada. Token bocor memungkinkan akses ke riwayat, pengiriman sebagai pembeli, dan subscribe channel; ini belum mengikat pembeli ke identitas Auth tertentu.

Baris tiket tamu tidak disimpan di database. `create-guest-ticket` menerbitkan `sikantin_guest_ticket` dengan `expires_at = now + 5 jam`; tiket berlaku 5 jam, bukan 24 jam. Frontend pada `index.astro`, `checkout.astro`, dan `ambil-tiket-tamu.astro` mengecek expiry melalui interval dan storage event, lalu memperbarui UI tanpa refresh. Edge Function checkout hanya memeriksa bentuk ID tiket, bukan masa berlaku atau kepemilikannya di server. Migration cooldown menyimpan fingerprint HMAC IP/User-Agent, bukan tiket atau data nama/telepon.

## 3. Tabel Pendukung

### 3.1 `favorites`

Dibuat oleh migration `20261029000004_student_dashboard.sql`.

| Kolom | Tipe | Constraint / fungsi |
|---|---|---|
| `id` | `uuid` | PK, `DEFAULT gen_random_uuid()`. |
| `user_id` | `uuid NOT NULL` | FK ke `auth.users(id) ON DELETE CASCADE`. |
| `tenant_id` | `uuid NOT NULL` | FK ke `public.tenants(id) ON DELETE CASCADE`. |
| `created_at` | `timestamptz NOT NULL` | Default `now()`. |
| `(user_id, tenant_id)` | — | Unique agar user tidak menyimpan tenant yang sama dua kali. |

Index: `(user_id, created_at DESC)`.

### 3.2 `tenant_reviews` (C1 — decoupled order retention)

Dibuat oleh migration `20261029000001_tenant_reviews.sql`.

| Kolom | Tipe | Constraint / fungsi |
|---|---|---|
| `id` | `uuid NOT NULL` | PK baru, default `gen_random_uuid()`. |
| `order_id` | `uuid NULL` | FK bernama `tenant_reviews_order_id_fkey` ke `orders(id) ON DELETE SET NULL`; unique untuk menjaga satu review per order selama order ada. |
| `tenant_id` | `uuid NOT NULL` | FK ke `tenants(id) ON DELETE CASCADE`. |
| `rating` | `integer NOT NULL` | Check `BETWEEN 1 AND 5`. |
| `feedback_text` | `text NULL` | Ditambahkan oleh migration `20261102000000_order_feedback.sql`; saran/masukan opsional, maksimal 1000 karakter melalui RPC. |
| `created_at` | `timestamptz NOT NULL` | Default `now()`. |
| `reviewer_type` | `text NOT NULL` | `guest` atau `mahasiswa`; dibackfill dari order dan disimpan sebagai snapshot. |
| `reviewer_nama` | `text NULL` | Snapshot nama reviewer dari order. |
| `order_snapshot` | `jsonb NULL` | Snapshot nomor pesanan, nomor antrean, dan tanggal order. |

Migration `20261216000000_decouple_tenant_reviews.sql` memisahkan PK review dari order. Menghapus order mengosongkan `order_id`, tetapi review, rating, feedback, dan snapshot tetap tersimpan. FK `tenant_id` tetap `ON DELETE CASCADE`. RPC menolak rating/feedback sebelum order berstatus `Selesai`; submit memakai token order dan pemilik tenant membaca review lewat `tenant_id`.

### 3.3 `menu_reviews`

Dibuat oleh migration `20261029000000_menu_reviews.sql`. Migration berikutnya memindahkan pengalaman rating publik ke rating tenant; tabel menu reviews dapat tetap ada sebagai data historis/legacy.

| Kolom | Tipe | Constraint / fungsi |
|---|---|---|
| `id` | `uuid` | PK, `DEFAULT gen_random_uuid()`. |
| `order_id` | `uuid NOT NULL` | FK ke `orders(id) ON DELETE CASCADE`. |
| `menu_item_id` | `uuid NOT NULL` | FK ke `menu_items(id) ON DELETE CASCADE`. |
| `rating` | `integer NOT NULL` | Check `BETWEEN 1 AND 5`. |
| `created_at` | `timestamptz NOT NULL` | Default `now()`. |
| `(order_id, menu_item_id)` | — | Unique; satu rating per item pada order. |

Index: `menu_item_id`.

### 3.4 `tenant_daily_order_counters`

Dibuat oleh migration `20261028000000_daily_order_queue.sql`.

| Kolom | Tipe | Constraint / fungsi |
|---|---|---|
| `tenant_id` | `uuid NOT NULL` | FK ke `tenants(id) ON DELETE CASCADE`. |
| `order_date` | `date NOT NULL` | Tanggal antrean di zona `Asia/Jakarta`. |
| `last_number` | `integer NOT NULL` | Check `last_number > 0`. |
| `(tenant_id, order_date)` | — | Primary key gabungan. |

RLS aktif dan akses tabel dicabut dari `PUBLIC`, `anon`, serta `authenticated`. Nomor dialokasikan melalui `next_tenant_queue_number(uuid)` yang hanya dapat dieksekusi service role.

### 3.5 `messages`

Dibuat oleh migration `20261027000008_whatsapp_messages.sql` untuk pesan yang dicatat integrasi gateway.

| Kolom | Tipe | Constraint / fungsi |
|---|---|---|
| `id` | `bigint` | Identity PK. |
| `wa_message_id` | `text NOT NULL` | Unique ID pesan WhatsApp. |
| `sender_jid` | `text NOT NULL` | Identitas JID pengirim. |
| `push_name` | `text NULL` | Nama profil pengirim bila tersedia. |
| `message_type` | `text NOT NULL` | Jenis pesan. |
| `message_text` | `text NULL` | Teks pesan bila tersedia. |
| `message_timestamp` | `timestamptz NOT NULL` | Timestamp dari pesan. |
| `created_at` | `timestamptz NOT NULL` | Default `now()`. |

Index: `message_timestamp DESC`. Table privilege hanya diberikan kepada `service_role` untuk select/insert/update; bukan akses dashboard pengguna.

### 3.9 `guest_ticket_cooldowns`

Dibuat oleh migration `20261215000000_guest_ticket_cooldowns.sql` untuk membatasi pembuatan Guest Ticket selama 10 menit per fingerprint.

| Kolom | Tipe | Constraint / fungsi |
|---|---|---|
| `fingerprint` | `text` | Primary key, hash HMAC SHA-256 dari IP dan User-Agent. |
| `last_created_at` | `timestamptz NOT NULL` | Waktu pembuatan tiket terakhir yang diizinkan. |
| `expires_at` | `timestamptz NOT NULL` | Akhir cooldown; baris expired dibersihkan saat permintaan baru. |

RLS aktif dan semua akses tabel dicabut dari `PUBLIC`, `anon`, serta `authenticated`; hanya Edge Function melalui service role yang dapat mengaksesnya. RPC `claim_guest_ticket_cooldown(text)` melakukan klaim atomik dan mengembalikan status boleh/tunggu. Migration ini tidak menyimpan tiket, nama, atau nomor telepon.

### 3.10 `rate_limit_buckets`

Dibuat oleh migration `20261215000001_rate_limit_buckets.sql` sebagai penyimpanan counter untuk rate limit Edge Function.

| Kolom | Tipe | Constraint / fungsi |
|---|---|---|
| `bucket_key` | `text` | Primary key, maksimal 512 karakter; berisi scope + fingerprint/token/NIM. |
| `window_start` | `timestamptz NOT NULL` | Awal jendela tetap untuk bucket. |
| `count` | `integer NOT NULL` | Jumlah request yang dikonsumsi pada jendela. |
| `expires_at` | `timestamptz NOT NULL` | Batas akhir jendela dan dasar pembersihan. |

Index: `rate_limit_buckets_expires_at_idx` pada `expires_at`. RLS aktif, privilege tabel dicabut dari `PUBLIC`, `anon`, dan `authenticated`; tabel hanya dapat diakses melalui service role. `consume_rate_limit(text, integer, integer)` memperbarui counter secara atomik dan mereset bucket yang kedaluwarsa saat request berikutnya masuk. `cleanup_expired_rate_limits()` menghapus baris dengan `expires_at < now()` dan mengembalikan jumlah baris yang dihapus; job hourly menjalankannya setiap jam.

### Recycle Data Temporary (C2)

Migration `20261216000001_recycle_temporary_data.sql` menyediakan `recycle_temporary_data()` (hanya `service_role`) dan `admin_recycle_now()` (admin authenticated, diperiksa dengan `public.is_admin()`). Job `recycle-temporary-data-weekly` berjalan Minggu pukul 03:00 WIB / Sabtu pukul 20:00 UTC; `cleanup-rate-limit-hourly` menjalankan `cleanup_expired_rate_limits()` setiap jam.

Retention tujuh hari berlaku untuk order guest ticket dengan `mahasiswa_id IS NULL`, `nim_guest IS NULL`, status `Selesai` atau `Dibatalkan`, dan `created_at` lebih lama dari cutoff. Guest complaint dengan `user_id IS NULL` juga dihapus setelah tujuh hari. Order guest NIM (`nim_guest IS NOT NULL`) dan complaint mahasiswa (`user_id IS NOT NULL`) tidak disentuh demi mempertahankan audit trail. Bucket rate limit dan cooldown guest ticket dihapus setelah `expires_at`.

Penghapusan order meng-cascade ke `order_items`, `order_messages` (chat), dan `menu_reviews`; penghapusan guest complaint meng-cascade ke `complaint_replies`. Rating tenant tetap tersimpan; FK `tenant_reviews.order_id ON DELETE SET NULL` melepaskan order tanpa menghapus review. Lihat bagian `tenant_reviews` (C1) untuk skema snapshot dan constraint review yang bertahan.

### 3.6 `security_audit_logs`

Dibuat oleh migration `20261204000000_enterprise_security.sql` untuk merekam sebagian aktivitas keamanan yang dapat dicatat di dalam transaksi yang berhasil. Migration `20261215000003_audit_log_enrichment.sql` menambahkan severity, metadata, user agent, actor role, index untuk pencarian, serta mengaktifkan publikasi Realtime bagi Admin Audit Viewer.

| Kolom | Tipe | Constraint / fungsi |
|---|---|---|
| `id` | `uuid` | PK, default `gen_random_uuid()`. |
| `user_id` | `uuid NULL` | Identitas Auth pemicu bila tersedia; migration tidak menambahkan FK. |
| `action` | `text NOT NULL` | Jenis kejadian, misalnya percobaan perubahan ID/role profil yang dicegah atau rate limit chat. |
| `table_name` | `text NOT NULL` | Nama tabel terkait. |
| `ip_address` | `inet NULL` | Alamat koneksi database; dapat berupa alamat proxy Supabase atau `NULL`, bukan selalu IP pengguna. |
| `created_at` | `timestamptz NOT NULL` | Default `now()`. |
| `severity` | `text NOT NULL` | Default `info`; check `info`, `warn`, `high`, atau `critical`. Baris lama di-backfill sebagai `info`. |
| `metadata` | `jsonb NOT NULL` | Default `{}`; detail event terstruktur. Identitas NIM disimpan sebagai HMAC, bukan NIM mentah. |
| `user_agent` | `text NULL` | User-Agent request Edge Function bila tersedia. |
| `actor_role` | `text NULL` | Role pelaku bila tersedia; event chat dapat menggunakan `pembeli` atau `tenant`. |

Index: `(created_at DESC)`, `(severity)`, dan `(action)`. RLS aktif; SELECT hanya diizinkan bagi admin melalui policy. Service role memiliki INSERT dan SELECT untuk Edge Function; client anon/authenticated tidak mendapat INSERT. Trigger profil dan RPC chat tetap mencatat event di dalam transaksi database. `admin_search_security_audit_logs(...)` adalah SECURITY INVOKER dan menggunakan hak SELECT/RLS admin untuk filter action, severity, rentang waktu, serta pencarian `metadata`/`table_name`; hasil paginated maksimal 50 row per panggilan. Tabel ini bukan audit log lengkap: penolakan RLS tidak memicu trigger row, dan exception order-rate-limit membatalkan transaksi. Penolakan RLS memerlukan logging PostgreSQL/`pg_audit` yang dikonfigurasi manual.

### 3.7 `complaints`

Dibuat oleh migration `20261213000000_admin_complaints_inbox.sql` untuk menerima laporan Guest/Mahasiswa. Migration `20261213000001_student_complaint_replies.sql` membatasi tiket client ke status `Baru`; migration `20261215000002_guest_complaint_rate_limit.sql` mencabut insert langsung role anon dan mengalihkan laporan Guest ke Edge Function ber-rate-limit.

| Kolom | Tipe | Constraint / fungsi |
|---|---|---|
| `id` | `uuid` | PK, default `gen_random_uuid()`. |
| `user_id` | `uuid NULL` | FK ke `auth.users(id) ON DELETE SET NULL`; NULL untuk guest atau setelah akun pengirim dihapus. |
| `nama_guest` | `text NULL` | Nama pengirim guest; diwajibkan oleh policy insert guest dan dibatasi 120 karakter. NULL bersama `user_id` dapat menandai akun yang telah dihapus. |
| `kategori` | `text NOT NULL` | Check: `Website`, `Antrean`, atau `Lainnya`. |
| `subjek` | `text NOT NULL` | Tidak kosong, maksimal 200 karakter. |
| `pesan` | `text NOT NULL` | Tidak kosong, maksimal 5000 karakter. |
| `status` | `text NOT NULL` | Default `Baru`; check membatasi `Baru`, `Diproses`, atau `Selesai`. |
| `created_at` | `timestamptz NOT NULL` | Default `now()`. |

Index `complaints_created_at_idx` pada `created_at DESC` mendukung daftar inbox Admin. Policy `complaints_insert_guest` dan privilege INSERT tabel/kolom untuk role `anon` telah dicabut; Mahasiswa authenticated dapat INSERT dengan `user_id = auth.uid()` dan SELECT keluhannya sendiri. Mahasiswa hanya dapat membuat laporan berstatus `Baru`; admin yang lolos `public.is_admin()` dapat SELECT, UPDATE, dan DELETE semua keluhan melalui policy admin. FK `complaint_replies.complaint_id` memakai `ON DELETE CASCADE`. Guest mengirim laporan melalui form `/bantuan` ke `create-guest-complaint`, yang menerapkan rate limit lalu INSERT memakai service role. Migration awal menambahkan `complaints` ke publikasi `supabase_realtime`. Inbox admin menampilkan nama mahasiswa dari `profiles.nama`, snapshot `nama_guest` untuk guest, atau label akun dihapus bila identitas Auth telah dihapus. Form Guest bersifat one-way; Guest tidak mendapat SELECT atau akses balasan.

### 3.8 `complaint_replies`

Dibuat bersama `complaints` untuk menyimpan balasan admin sebagai baris terpisah.

| Kolom | Tipe | Constraint / fungsi |
|---|---|---|
| `id` | `uuid` | PK, default `gen_random_uuid()`. |
| `complaint_id` | `uuid NOT NULL` | FK ke `complaints(id) ON DELETE CASCADE`. |
| `admin_id` | `uuid NULL` | FK ke `auth.users(id) ON DELETE SET NULL`; insert admin mengikatnya ke `auth.uid()`. |
| `pesan` | `text NOT NULL` | Tidak kosong, maksimal 5000 karakter. |
| `created_at` | `timestamptz NOT NULL` | Default `now()`. |

Admin authenticated dapat SELECT dan INSERT balasan. Migration `20261213000001_student_complaint_replies.sql` menambahkan SELECT bagi mahasiswa hanya pada balasan tiket miliknya, dengan policy memeriksa pemilik tiket dan role mahasiswa, serta mendaftarkan tabel ini ke `supabase_realtime`. Guest tetap tidak dapat membaca balasan. Hapus keluhan oleh admin menghapus balasan terkait melalui FK cascade.

## 4. ERD

```mermaid
erDiagram
    AUTH_USERS ||--o| PROFILES : "id / akun Auth"
    PROFILES ||--o{ TENANTS : "pemilik_id"
    TENANTS ||--o{ MENU_ITEMS : memiliki
    TENANTS ||--o{ ORDERS : menerima
    PROFILES o|--o{ ORDERS : "mahasiswa_id; NULL untuk guest"
    ORDERS ||--|{ ORDER_ITEMS : berisi
    ORDERS ||--o{ ORDER_MESSAGES : percakapan
    MENU_ITEMS o|--o{ ORDER_ITEMS : "referensi; snapshot disimpan"
    AUTH_USERS ||--o{ FAVORITES : memiliki
    TENANTS ||--o{ FAVORITES : difavoritkan
    ORDERS ||--o| TENANT_REVIEWS : dinilai
    TENANTS ||--o{ TENANT_REVIEWS : menerima
    ORDERS ||--o{ MENU_REVIEWS : memiliki
    MENU_ITEMS ||--o{ MENU_REVIEWS : menerima
    TENANTS ||--o{ TENANT_DAILY_ORDER_COUNTERS : memiliki counter
    AUTH_USERS o|--o{ COMPLAINTS : mengirim
    COMPLAINTS ||--o{ COMPLAINT_REPLIES : menerima
    AUTH_USERS o|--o{ COMPLAINT_REPLIES : membalas
```

ERD menunjukkan relasi logis aplikasi. Repository secara eksplisit membuat sebagian FK (favorites, reviews, counters), tetapi tidak menyertakan seluruh baseline FK core table.

## 5. RLS dan Hak Akses

| Tabel | Akses yang dinyatakan migration | Catatan implementasi |
|---|---|---|
| `profiles` | Hanya authenticated: user membaca/memperbarui profil sendiri; admin dapat mengelola profil melalui policy. Insert profil sendiri dibatasi ke role `mahasiswa`. | `prevent_profile_role_escalation` mencegah perubahan ID dan menahan perubahan role non-admin, sambil merekam kejadian yang diblokir. |
| `tenants` | `anon` dan authenticated dapat membaca; hanya admin dapat insert/delete; pemilik tenant terkait atau admin dapat update. | Policy manual status tetap memverifikasi pemilik tenant. |
| `menu_items` | `anon` dan authenticated dapat membaca semua menu yang memiliki tenant terkait, termasuk menu tidak tersedia. Hanya admin/pemilik tenant terkait yang dapat insert/update/delete. | Policy SELECT `menu_items_select_public` menggunakan `EXISTS` pada `public.tenants`; perubahan berasal dari `20261204000002_public_menu_stock_visibility.sql`. |
| `orders` | `anon` tidak memiliki akses tabel langsung. Authenticated membaca order sendiri, tenant miliknya, atau seluruh order sebagai admin. Update hanya tenant pemilik/admin dan hanya kolom `status`, `alasan_pembatalan` yang mendapat grant. | Checkout guest ditulis Edge Function memakai service role; pembatalan guest melalui RPC. |
| `order_items` | Authenticated hanya dapat SELECT detail yang order induknya boleh dibaca; tidak ada tulis langsung untuk browser role. | Penulisan checkout dilakukan Edge Function/service role. |
| `order_messages` | RLS aktif dan akses tabel langsung dicabut dari `PUBLIC`, `anon`, dan `authenticated`. | Klien memakai RPC `get_order_messages`/`send_order_message`; Broadcast mempunyai policy SELECT private sendiri pada `realtime.messages`. |
| `favorites` | Select/insert/delete untuk `user_id = auth.uid()` dan role mahasiswa. | Admin tidak mendapat akses aplikasi khusus ke favorites dari migration ini. |
| `tenant_reviews` | RLS aktif; akses `PUBLIC` dan `anon` dicabut. Role authenticated mendapat `SELECT` dengan policy pemilik tenant. | Submit guest lewat RPC `SECURITY DEFINER` yang memeriksa token dan status order selesai; klien tidak mendapat akses tulis langsung. |
| `menu_reviews` | RLS aktif; table privileges dicabut dari `PUBLIC`, `anon`, dan `authenticated`. | Data hanya diakses oleh fungsi dengan hak yang sesuai; fungsi agregasi menu lama dapat dihapus pada migration berikutnya. |
| `tenant_daily_order_counters` | RLS aktif; akses table dicabut dari `PUBLIC`, `anon`, dan `authenticated`. | Alokasi nomor via RPC yang diberikan kepada service role. |
| `messages` | RLS aktif; tidak ada akses `PUBLIC`/`anon`/`authenticated`; service role mendapat select/insert/update. | Digunakan integrasi server/gateway. |
| `security_audit_logs` | RLS aktif; anon tidak memiliki akses. Authenticated mendapat SELECT dengan policy khusus admin; service role mendapat INSERT/SELECT. | Trigger/RPC database dan Edge Function service-role menulis event. Policy admin-only tidak berubah; tabel ditambahkan ke publikasi `supabase_realtime`. |
| `guest_ticket_cooldowns` | RLS aktif; akses tabel dicabut dari `PUBLIC`, `anon`, dan `authenticated`; service role saja yang mendapat privilege. | Edge Function menggunakan RPC service-role untuk mencatat cooldown 10 menit berbasis fingerprint HMAC. |
| `rate_limit_buckets` | RLS aktif; akses tabel dicabut dari `PUBLIC`, `anon`, dan `authenticated`; service role saja yang mendapat privilege. | Counter endpoint diakses melalui `consume_rate_limit`; cleanup melalui `cleanup_expired_rate_limits` atau `recycle_temporary_data`. |
| `complaints` | `anon` tidak memiliki INSERT langsung; Guest membuat laporan melalui Edge Function. Mahasiswa authenticated dapat INSERT dan SELECT baris miliknya; admin dapat SELECT/UPDATE/DELETE semua baris. | Policy authenticated mahasiswa/admin tidak berubah. Rate limit Guest dijalankan sebelum Edge Function menulis dengan service role; Guest tidak dapat SELECT. |
| `complaint_replies` | Admin authenticated dapat SELECT/INSERT; mahasiswa authenticated dapat SELECT balasan jika tiket induk dimiliki sendiri. | Guest tidak dapat SELECT. Admin dan mahasiswa menerima event Realtime `INSERT`; akses mahasiswa dibatasi RLS. |

### 5.1 Hardening, Audit, dan Rate Limit

Migration `20261204000000_enterprise_security.sql` menghapus policy lama pada `profiles`, `tenants`, `menu_items`, `orders`, `order_items`, `order_messages`, dan `security_audit_logs`, lalu membuat policy dan grants yang lebih terbatas. Migration `20261215000003_audit_log_enrichment.sql` menambahkan kolom/index audit, memperbarui event trigger profil serta RPC chat, dan menyiapkan query serta Realtime Admin Viewer.

Migration `20261204000002_public_menu_stock_visibility.sql` menggantikan policy SELECT lama untuk `anon` dan `authenticated`, sehingga kedua role dapat membaca menu tersedia maupun habis hanya jika row tenant terkait ada. Migration ini tidak mengubah policy tulis; checkout tetap menolak menu habis melalui validasi server-side.

- Rate limit order: trigger `orders_enforce_phone_rate_limit` menolak order keempat atau berikutnya dalam rolling 1 menit untuk nomor telepon yang sama setelah normalisasi digit.
- Rate limit chat: `send_order_message` menolak pesan keenam atau berikutnya dalam rolling 1 menit untuk kombinasi order dan peran pengirim; penolakan dicatat pada `security_audit_logs`.
- Rate limit keluhan Guest: `create-guest-complaint` menerapkan 3 laporan per 10 menit per fingerprint HMAC IP/User-Agent dan 10 per jam per HMAC IP-only sebelum insert service-role. Insert langsung anon dicabut, termasuk privilege insert kolom dan policy `complaints_insert_guest`.
- Rate limit endpoint: RPC terpusat `consume_rate_limit` membatasi `validate-nim` 10/menit/fingerprint, `validate-nim-password` 10/menit/fingerprint dan 5/menit/NIM, `notify-buyer-cancelled` 5/menit/token, serta `lookup-guest-order` 60/menit/fingerprint. Fingerprint adalah HMAC IP + User-Agent; penolakan merespons HTTP 429 dengan `Retry-After`.
- Bucket limit terpusat menggunakan fixed window yang dimulai pada request pertama; bucket reset secara lazy ketika jendela kedaluwarsa. `recycle_temporary_data()` membersihkan bucket expired secara mingguan bersama cooldown, order guest ticket final, dan guest complaint sesuai retention.
- Log perubahan ID/role profil yang dicegah dapat disimpan karena trigger mengembalikan nilai lama dan tidak membatalkan transaksi.
- Percobaan update/delete yang ditolak RLS tidak dapat dicatat trigger tabel. Exception order rate limit juga membatalkan transaksi; rujuk komentar migration untuk pemantauan log server/`pgaudit`.
- Semua keterangan di atas menerangkan isi migration repository. Sebelum menganggap perlindungan aktif, verifikasi migration, policy, grants, trigger, dan fungsi pada project Supabase target.

### 5.2 Storage

| Bucket | Akses yang tampak pada migration | Catatan |
|---|---|---|
| `qris-images` | Baca publik; insert/update/delete admin authenticated. | Gambar QRIS tenant untuk katalog/checkout. |
| `menu-images` | Baca publik; insert/update/delete admin authenticated dan pemilik tenant authenticated pada folder bernama ID tenant miliknya. | Upload dashboard memakai prefix `<tenant_id>/<uuid>.<ext>`; policy tenant ditambahkan oleh `20261204000003_tenant_menu_crud.sql`. |
| `avatars` | Baca publik; user authenticated dapat insert/update/delete pada folder bernama `auth.uid()`. | URL avatar ditampilkan pada profil. |
| `bukti-transfer` | Bucket publik dan policy baca publik; upload checkout dilakukan server dengan service role. | Bukti pembayaran adalah data sensitif; jangan membagikan URL pada presentasi atau menganggap token order melindungi file publik. Evaluasi konfigurasi aktual sebelum produksi. |

RLS di atas adalah ringkasan migrasi repository, bukan audit konfigurasi Supabase live. Policies manual di dashboard dapat mengubah akses efektif.

## 6. Function, Trigger, dan Integrasi Database

| Nama | Fungsi |
|---|---|
| `is_admin()` | `SECURITY DEFINER`; mengecek `profiles.peran = 'admin'` untuk `auth.uid()`. |
| `prevent_profile_role_escalation()` | Trigger untuk mencegah perubahan ID dan membatasi perubahan role admin-only. |
| `is_tenant_owner(uuid)` | Helper `SECURITY DEFINER` untuk memvalidasi role pemilik dan relasi `tenants.pemilik_id`. |
| `set_tenant_slug()` | Membuat slug tenant dan menjaga keunikannya pada insert/perubahan nama. |
| `broadcast_guest_order_status()` | Trigger mengirim broadcast saat status order dengan token berubah. |
| `next_tenant_queue_number(uuid)` | Mengalokasikan nomor antrean dengan counter per tenant/tanggal WIB; execute dibatasi ke service role. |
| `lookup_guest_order_with_queue(text)` | `SECURITY DEFINER`; memvalidasi format token dan mengembalikan order/item serta `tipe_pesanan`, `alamat_antar`, dan `waktu_diinginkan`. Field tambahan diperkenalkan oleh `20261204000001_guest_order_delivery_details.sql`; aturan token dan logika bisnis tetap sama. Token harus diperlakukan rahasia. |
| `cancel_guest_order(text, text)` | Migration `20261203000001_cancel_guest_order.sql`; `SECURITY DEFINER`, token valid dan alasan 1–500 karakter. Mengunci baris lalu mengubah status menjadi `Dibatalkan` hanya jika status `Menunggu Verifikasi` atau `Menunggu`; mengembalikan JSON sukses/gagal. Siapa pun yang memegang token dapat mencoba membatalkan selama status memenuhi syarat. |
| `get_order_messages(text)` | Migration `20261203000003_order_messages_chat.sql`; `SECURITY DEFINER`, mengembalikan riwayat order dengan token valid. Token adalah otorisasi bearer, bukan pemeriksaan identitas pembeli. |
| `send_order_message(text, text, text)` | `SECURITY DEFINER`; token valid, teks 1–1000 karakter, role harus `pembeli`/`tenant`; tenant harus authenticated sebagai pemilik dan pemilik tidak dapat menyamar sebagai pembeli untuk order miliknya. Migration hardening menambahkan batas 5 pesan per menit per order/peran pengirim. |
| `can_subscribe_to_order_chat(text)` | Memeriksa pola topic private dan keberadaan order/token untuk policy SELECT `realtime.messages`; tidak mengikat subscriber ke user pemilik order. |
| `broadcast_order_message()` | Trigger setelah insert menyiar payload pesan minimal melalui `realtime.send(..., true)` ke private Broadcast `chat:order-<token>`. |
| `enforce_order_phone_rate_limit()` | Trigger sebelum insert order; menolak lebih dari 3 order per nomor telepon ternormalisasi dalam rolling 1 menit. |
| `submit_guest_order_rating(text, integer, text)` | Menyimpan rating 1–5 dan feedback opsional (maksimal 1000 karakter) hanya untuk order selesai yang cocok dengan token. |
| `get_public_tenant_ratings(uuid)` | Menghasilkan agregat rating tenant. |
| `set_order_completed_at()` | Trigger mengisi `orders.completed_at` saat status berubah menjadi `Selesai`. |
| `refresh_tenant_open_status()` | Scheduler menghitung status sesuai jadwal WIB bila override tidak aktif. |
| `set_tenant_manual_status(uuid, boolean)` | Memastikan pemanggil pemilik tenant dan menyimpan status manual serta batas override. |
| `claim_guest_ticket_cooldown(text)` | Mengklaim cooldown 10 menit secara atomik untuk fingerprint HMAC; hanya `service_role` yang dapat mengeksekusi. |
| `consume_rate_limit(text, integer, integer)` | Mengonsumsi counter bucket secara atomik dan mengembalikan `allowed`, `remaining`, serta `retry_after_seconds`; hanya `service_role` yang dapat mengeksekusi. |
| `cleanup_expired_rate_limits()` | Menghapus bucket kedaluwarsa dan mengembalikan jumlah yang dihapus; hanya `service_role` yang dapat mengeksekusi. |
| `recycle_temporary_data()` | Menghapus data guest temporary dan bucket/cooldown expired; hanya `service_role`, dijalankan mingguan via `pg_cron`. |
| `admin_recycle_now()` | Pemicu manual untuk admin authenticated; memeriksa `public.is_admin()` dan mengembalikan laporan cleanup. |
| `admin_search_security_audit_logs(...)` | SECURITY INVOKER untuk Admin Audit Viewer; filter severity/action/tanggal/search dan pagination dibatasi 50, serta tetap mengikuti policy SELECT admin. |

### 6.1 Edge Functions

- `create-guest-ticket`: endpoint public (`verify_jwt = false`) yang memvalidasi nama/nomor, menghitung fingerprint HMAC dari IP dan User-Agent, memanggil `claim_guest_ticket_cooldown`, lalu menerbitkan ID tiket dengan expiry lima jam untuk disimpan browser. Saat masih cooldown, merespons HTTP 429 dengan waktu tunggu yang ramah pengguna. Data tiket tidak disimpan di database.
- `create-guest-order`: memvalidasi data checkout, profil/NIM atau payload Tiket Tamu, tenant, status buka, menu, harga, add-on, metode pembayaran, bukti QRIS, tipe/alamat pengantaran, dan waktu pilihan; membuat antrean dan order, lalu mencoba mengirim WhatsApp ke pembeli dan tenant. Tunai tidak memerlukan file bukti dan status awal order menjadi `Menunggu`; QRIS memerlukan bukti dan status awal `Menunggu Verifikasi`. Waktu `HH:mm` dipetakan ke tanggal WIB berikutnya bila slot sudah lewat. Helper WhatsApp ditanam langsung di file function; kegagalan pesan tidak membatalkan order.
- `notify-buyer-cancelled`: setelah pembatalan pembeli, memeriksa token, status order, dan kecocokan alasan tersimpan sebelum mencoba mengirim WhatsApp ke nomor pembeli pada order (bukan nomor tenant). UI memanggil function secara best-effort setelah RPC pembatalan berhasil. **Catatan implementasi:** header pesan saat ini menyebut “Pesanan Dibatalkan oleh Kantin” meski pembeli dapat menjadi pemicu; penerima/teks tidak sama dengan notifikasi pembatalan tenant dan perlu dikonfirmasi sebelum produksi.
- `validate-nim`: validasi NIM mahasiswa untuk checkout; penolakan rate limit dan NIM yang tidak ditemukan dicatat sebagai event audit. NIM tidak disimpan plaintext, hanya HMAC.
- `validate-nim-password`: endpoint public (`verify_jwt = false`) yang mencocokkan profil mahasiswa berdasarkan NIM/role, lalu memverifikasi password terhadap email internal `[NIM]@uym.ac.id` melalui Auth dengan anon key. Service role hanya dipakai untuk membaca profil dan menulis audit; tidak digunakan untuk verifikasi password. Response sukses hanya berisi `nama` dan `no_telepon`; penolakan rate limit serta password yang salah dicatat dengan NIM HMAC. Password/hash password tidak masuk audit.
- `validate-nim` dan `validate-nim-password`: membatasi request lewat RPC `consume_rate_limit` sebelum lookup/verifikasi bisnis; masing-masing memakai limit fingerprint 10/menit, dan password juga memakai limit 5/menit per NIM. Penolakan dicatat melalui `auditRateLimitDenied`.
- `notify-buyer-cancelled`: membatasi maksimal lima request per token order per menit melalui `consume_rate_limit` sebelum membaca order atau mengirim WhatsApp. Event denied hanya menyimpan prefix token 12 karakter, bukan token lengkap.
- `lookup-guest-order`: membatasi maksimal 60 request per fingerprint HMAC IP/User-Agent per menit melalui `consume_rate_limit` sebelum lookup token; penolakan dicatat.
- `create-guest-complaint`: memvalidasi nama, kategori, subjek, dan pesan; menerapkan dua rate limit melalui `consume_rate_limit`, lalu menulis laporan status `Baru` ke `complaints` dengan service role. Penolakan limit diaudit; function tidak mengirim email atau WhatsApp.
- **Known Limitation — Verifikasi password Guest NIM:** verifikasi `validate-nim-password` saat ini hanya menjadi gate di UI checkout. `create-guest-order` belum mewajibkan proof token verifikasi password, sehingga pemanggil API langsung secara teori dapat melewati modal. Ini direncanakan untuk fase backend audit, misalnya dengan proof token HMAC berumur singkat dari `validate-nim-password` yang wajib dilampirkan saat memanggil `create-guest-order`.
- `lookup-guest-order`: endpoint lookup terkait pelacakan guest (fungsi RPC juga tersedia pada migration).
- `create-user`: hanya admin; membuat akun mahasiswa dengan email internal `[NIM]@uym.ac.id`, password awal sama dengan NIM, dan metadata `is_temp_password = true`. Pendaftaran mahasiswa hanya meminta NIM dan nama; tidak meminta nomor WhatsApp atau mengirim email/pesan. Akun pemilik tenant tetap mengikuti payload email/password.
- `manage-user`: tindakan administratif termasuk hapus user dengan validasi role.
- `admin-reset-password`: hanya admin dan hanya target mahasiswa; mengatur password menjadi NIM dan menandai user agar login berikutnya mengarah untuk mengganti password melalui Profil.
- `notify-order-rejected`: setelah tenant membatalkan order, memvalidasi bearer JWT, role pemilik tenant, kepemilikan order, status `Dibatalkan`, dan nomor telepon sebelum mengirim pesan berjudul “Pesanan Dibatalkan oleh Kantin” beserta alasan. `verify_jwt = false` pada config hanya menonaktifkan pemeriksaan JWT gateway; function tetap memeriksa JWT sendiri.

### 6.2 Dashboard, Realtime, dan SEO

- Dashboard tenant mengambil `order_items.add_ons` bersama order, lalu merender nama add-on dan harga tambahannya sebagai daftar di bawah nama menu.
- Dashboard tenant subscribe ke `public.orders` untuk event `INSERT`, `UPDATE`, dan `DELETE`, difilter dengan `tenant_id`. Event memuat ulang daftar order; perubahan status lokal juga memuat ulang order/menu dan menghitung ulang statistik.
- Dashboard tenant subscribe ke `public.tenant_reviews` untuk perubahan review tenant dan memuat ulang riwayat. Migration `20261103000000_tenant_reviews_realtime.sql` menambahkan tabel ke publikasi `supabase_realtime`.
- Katalog subscribe ke `public.menu_items` dengan event `UPDATE` yang difilter oleh `tenant_id`. Perubahan `tersedia` memperbarui badge, gambar, dan kontrol order tanpa reload; menu yang menjadi habis dikeluarkan dari cart memory serta cart sessionStorage tenant tersebut. Migration `20261204000004_menu_items_realtime.sql` menambahkan tabel ke publikasi `supabase_realtime`.
- Halaman Cek Pesanan memanggil RPC `cancel_guest_order`; setelah sukses, pemanggilan `notify-buyer-cancelled` tidak memblokir pembaruan UI. Dashboard tenant membatalkan order miliknya melalui update order yang mencocokkan tenant dan status saat ini, lalu memanggil `notify-order-rejected`.
- `lookup_guest_order_with_queue` membentuk response JSONB dari baris order; migration `20261204000001_guest_order_delivery_details.sql` memilih dan mengembalikan `tipe_pesanan`, `alamat_antar`, serta `waktu_diinginkan` agar UI pelacakan guest dapat membedakan pickup/delivery.
- Chat UI bersama berada di `OrderChatPanel.astro` dan `order-chat.js`. Klien memuat riwayat/mengirim lewat RPC dan subscribe private Broadcast. `order_messages` tidak ditambahkan ke publication; jangan mengasumsikan event chat tersedia melalui `postgres_changes`.
- Listener Broadcast mengisi badge unread per order ketika pesan dari peran lawan masuk saat panel tertutup; membuka panel mereset counter. Ini state sementara di browser, tidak disimpan di database dan tidak menjadi read receipt lintas perangkat.
- Ringkasan tenant menyediakan filter Hari Ini, 7 Hari Terakhir, dan Bulan Ini. Browser memfilter data order tenant yang dimuat berdasarkan `created_at` dalam `Asia/Jakarta`; pesanan dibatalkan tidak dihitung sebagai pendapatan.
- `Layout.astro` menerapkan title, description, keywords, canonical tanpa query string, Open Graph, dan Twitter Card untuk halaman yang memakai layout. Halaman autentikasi/dashboard menggunakan `noIndex`.
- Endpoint Astro `/sitemap.xml` mengambil `slug` dan `updated_at` tenant dengan Supabase public/anon client; `updated_at` dipakai sebagai `lastmod` jika tersedia dan valid. Policy `SELECT` serta grant role `anon` pada `tenants` harus tersedia. Bila kolom `updated_at` tidak ada, endpoint mencoba query `slug` saja; error konfigurasi, query, atau akses dicatat dan dikembalikan secara eksplisit.
- Sitemap saat ini memuat beranda, halaman publik `/bantuan`, dan katalog tenant ber-slug; halaman cek pesanan, checkout, login, dan dashboard tidak dimasukkan.
- `public/robots.txt` menunjuk ke sitemap production dan melarang crawl halaman login, dashboard, profil, checkout, dan cek pesanan. Aturan robots bukan kontrol akses; autentikasi dan RLS tetap menjadi perlindungan data.

## 7. Jadwal dan Override

Migration `20261029000007_tenant_operating_hours.sql`:

1. Membuat/mengaktifkan ekstensi `pg_cron`.
2. Menambahkan `jam_buka time`, `jam_tutup time`, dan `override_until timestamptz`.
3. Mencoba mengisi kolom jam dari `jam_operasional` lama bila format dan nilainya valid.
4. Menambahkan constraint pasangan jam dan waktu berbeda.
5. Membuat fungsi sinkronisasi status pada waktu `Asia/Jakarta`.
6. Membuat RPC manual yang memastikan akun adalah pemilik tenant.
7. Menjadwalkan cron `refresh-tenant-open-status` setiap menit.

Migration perlu diterapkan pada proyek Supabase yang benar dan diverifikasi setelah deploy. Repository lokal tidak membuktikan bahwa cron extension, izin, atau job sudah aktif di database produksi.

## 8. Saran Verifikasi Skema Live

Sebelum backup/restore atau menjalankan migrasi ulang, bandingkan skema Supabase dengan migration:

```sql
SELECT
    table_name,
    column_name,
    data_type,
    is_nullable,
    column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN (
      'profiles', 'tenants', 'menu_items', 'orders', 'order_items',
      'favorites', 'tenant_reviews', 'menu_reviews',
      'tenant_daily_order_counters', 'messages'
  )
ORDER BY table_name, ordinal_position;
```

Periksa juga:

- Foreign keys dan `ON DELETE` action untuk tabel core.
- Unique/check constraints, khususnya token order, antrean harian, NIM, add-on, dan jam operasi.
- Policies aktif pada `pg_policies`, privilege tabel, dan konfigurasi Storage.
- Extension `pg_cron`, job yang terdaftar, dan status eksekusi cron.
- RPC `SECURITY DEFINER`, `EXECUTE` grants, serta `search_path` yang digunakan.

Jangan menaruh service-role key, secret gateway, token order nyata, email pribadi, atau bukti QRIS ke dokumen maupun tangkapan layar.
