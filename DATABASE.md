# Database Schema — SiKantin UYM

Dokumen ini merangkum skema yang dapat diverifikasi dari SQL migrations dan query aplikasi dalam repository. Dokumen ini **bukan dump skema live** dan tidak boleh digunakan sebagai DDL pemulihan tanpa membandingkan database Supabase target.

Migration order terbaru menambahkan pilihan tipe pesanan/alamat, `orders.waktu_diinginkan`, RPC pembatalan guest, dan fondasi chat pada `order_messages`. Chat tidak memakai SELECT langsung atau publikasi `postgres_changes`: riwayat/pengiriman memakai RPC, sedangkan pesan baru disiarkan melalui private Realtime Broadcast per token order. Tiket Tamu 24 jam hanya disimpan di `localStorage`, bukan pada tabel database. Migration `20261103000000_tenant_reviews_realtime.sql` tetap mendaftarkan `tenant_reviews` pada publikasi `supabase_realtime`.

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
| `jam_buka` | `time` | Jadwal otomatis WIB; ditambahkan oleh migration `20261029000007_tenant_operating_hours.sql`. |
| `jam_tutup` | `time` | Jadwal tutup otomatis WIB; ditambahkan bersama `jam_buka`. |
| `override_until` | `timestamptz` | Akhir override manual; scheduler tidak menimpa status sebelum waktu ini. |
| `no_telepon` | `text` | Kontak tenant; ditambahkan pada migration admin CRUD. |
| `qris_image_url` | `text` | URL QRIS tenant; definisi core perlu dicocokkan dengan baseline live. |
| `status_buka` | `boolean` | Status operasional efektif yang dipakai katalog dan validasi checkout. |
| `created_at`, `updated_at` | `timestamptz` | Timestamp baseline bila tersedia; verifikasi pada proyek live. |

Skema migration yang tersedia tidak mendefinisikan flag publikasi terpisah seperti `is_active`. Sitemap memakai tenant dengan slug non-kosong yang tersedia di katalog publik. `status_buka` hanya berarti tenant sedang buka atau tutup; tenant tutup tetap memiliki halaman katalog publik.

Constraint yang dibuat untuk jam operasi:

- `(jam_buka IS NULL) = (jam_tutup IS NULL)` — keduanya harus diisi atau dikosongkan bersama.
- `jam_buka IS NULL OR jam_buka <> jam_tutup` — jam buka dan tutup tidak boleh sama.
- Jam tutup lebih awal daripada jam buka diperbolehkan untuk tenant yang beroperasi melewati tengah malam.

### 2.3 `menu_items`

| Kolom | Tipe referensi | Sifat / fungsi |
|---|---|---|
| `id` | `uuid` | Primary key baseline. |
| `tenant_id` | `uuid` | Tenant pemilik menu; FK baseline perlu diverifikasi. |
| `nama_menu` | `text` | Nama menu dan snapshot pada order item. |
| `harga` | `numeric` | Harga satuan yang dibaca server saat checkout. |
| `kategori` | `text` | Kategori filter menu. |
| `tersedia` | `boolean` | Ketersediaan menu; guest hanya melihat menu tersedia. |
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

Tidak ada tabel tiket tamu pada migration. `sikantin_guest_ticket` dibuat di browser dan masa 24 jam diperiksa frontend; Edge Function checkout hanya memeriksa bentuk ID tiket, bukan masa berlaku atau kepemilikannya di server.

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

### 3.2 `tenant_reviews`

Dibuat oleh migration `20261029000001_tenant_reviews.sql`.

| Kolom | Tipe | Constraint / fungsi |
|---|---|---|
| `order_id` | `uuid` | PK sekaligus FK ke `orders(id) ON DELETE CASCADE`; satu review tenant per order. |
| `tenant_id` | `uuid NOT NULL` | FK ke `tenants(id) ON DELETE CASCADE`. |
| `rating` | `integer NOT NULL` | Check `BETWEEN 1 AND 5`. |
| `feedback_text` | `text NULL` | Ditambahkan oleh migration `20261102000000_order_feedback.sql`; saran/masukan opsional, maksimal 1000 karakter melalui RPC. |
| `created_at` | `timestamptz NOT NULL` | Default `now()`. |

Index: `tenant_id`. RPC menolak rating/feedback sebelum order berstatus `Selesai`. Submit memakai RPC berbasis token; baca review untuk dashboard hanya diizinkan bagi pemilik tenant terkait.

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

## 4. ERD

```mermaid
erDiagram
    AUTH_USERS ||--o| PROFILES : "id / akun Auth"
    PROFILES ||--o{ TENANTS : "pemilik_id"
    TENANTS ||--o{ MENU_ITEMS : memiliki
    TENANTS ||--o{ ORDERS : menerima
    PROFILES o|--o{ ORDERS : "mahasiswa_id; NULL untuk guest"
    ORDERS ||--|{ ORDER_ITEMS : berisi
    MENU_ITEMS o|--o{ ORDER_ITEMS : "referensi; snapshot disimpan"
    AUTH_USERS ||--o{ FAVORITES : memiliki
    TENANTS ||--o{ FAVORITES : difavoritkan
    ORDERS ||--o| TENANT_REVIEWS : dinilai
    TENANTS ||--o{ TENANT_REVIEWS : menerima
    ORDERS ||--o{ MENU_REVIEWS : memiliki
    MENU_ITEMS ||--o{ MENU_REVIEWS : menerima
    TENANTS ||--o{ TENANT_DAILY_ORDER_COUNTERS : memiliki counter
```

ERD menunjukkan relasi logis aplikasi. Repository secara eksplisit membuat sebagian FK (favorites, reviews, counters), tetapi tidak menyertakan seluruh baseline FK core table.

## 5. RLS dan Hak Akses

| Tabel | Akses yang dinyatakan migration | Catatan implementasi |
|---|---|---|
| `profiles` | Authenticated hanya dapat membaca kolom profil yang diperlukan; user dapat update kolom profil yang diizinkan sendiri; admin dapat insert/update/delete melalui policy admin. | Trigger `prevent_profile_role_escalation` tetap mencegah perubahan role dan ID profil. |
| `tenants` | Guest (`anon`) dan authenticated dapat membaca; pemilik dapat update tenant sendiri; admin dapat insert/update/delete. | Policy dan grant `anon` dibuat pada migration guest checkout. Katalog publik dan endpoint sitemap menggunakan akses ini; RPC manual status memverifikasi `pemilik_id = auth.uid()`. |
| `menu_items` | Authenticated dapat membaca; guest hanya menu `tersedia` yang terhubung tenant. Pemilik dapat CRUD menu tenant miliknya; admin dapat CRUD. | Hak menu owner didasarkan pada relasi tenant ke pemilik. |
| `orders` | Authenticated dapat membaca order sendiri, order tenant miliknya, atau semua order sebagai admin. Insert langsung dibatasi untuk mahasiswa login dan `mahasiswa_id = auth.uid()`. Update owner hanya untuk order tenant miliknya; privilege update dibatasi pada `status` dan `alasan_pembatalan`. | Guest checkout ditulis Edge Function memakai service role, bukan insert langsung dari `anon`. |
| `order_items` | Read jika parent order dapat dibaca; insert langsung untuk order mahasiswa pemilik. | Penulisan guest dilakukan Edge Function/service role. |
| `order_messages` | RLS aktif dan akses tabel langsung dicabut dari `PUBLIC`, `anon`, dan `authenticated`. | Klien memakai RPC `get_order_messages`/`send_order_message`; Broadcast mempunyai policy SELECT private sendiri pada `realtime.messages`. |
| `favorites` | Select/insert/delete untuk `user_id = auth.uid()` dan role mahasiswa. | Admin tidak mendapat akses aplikasi khusus ke favorites dari migration ini. |
| `tenant_reviews` | RLS aktif; akses `PUBLIC` dan `anon` dicabut. Role authenticated mendapat `SELECT` dengan policy pemilik tenant. | Submit guest lewat RPC `SECURITY DEFINER` yang memeriksa token dan status order selesai; klien tidak mendapat akses tulis langsung. |
| `menu_reviews` | RLS aktif; table privileges dicabut dari `PUBLIC`, `anon`, dan `authenticated`. | Data hanya diakses oleh fungsi dengan hak yang sesuai; fungsi agregasi menu lama dapat dihapus pada migration berikutnya. |
| `tenant_daily_order_counters` | RLS aktif; akses table dicabut dari `PUBLIC`, `anon`, dan `authenticated`. | Alokasi nomor via RPC yang diberikan kepada service role. |
| `messages` | RLS aktif; tidak ada akses `PUBLIC`/`anon`/`authenticated`; service role mendapat select/insert/update. | Digunakan integrasi server/gateway. |

### 5.1 Storage

| Bucket | Akses yang tampak pada migration | Catatan |
|---|---|---|
| `qris-images` | Baca publik; insert/update/delete admin authenticated. | Gambar QRIS tenant untuk katalog/checkout. |
| `menu-images` | Baca publik; insert/update/delete admin authenticated. | Gambar katalog. |
| `avatars` | Baca publik; user authenticated dapat insert/update/delete pada folder bernama `auth.uid()`. | URL avatar ditampilkan pada profil. |
| `bukti-transfer` | Bucket publik dan policy baca publik; upload checkout dilakukan server dengan service role. | Bukti pembayaran adalah data sensitif; jangan membagikan URL pada presentasi atau menganggap token order melindungi file publik. Evaluasi konfigurasi aktual sebelum produksi. |

RLS di atas adalah ringkasan migrasi repository, bukan audit konfigurasi Supabase live. Policies manual di dashboard dapat mengubah akses efektif.

## 6. Function, Trigger, dan Integrasi Database

| Nama | Fungsi |
|---|---|
| `is_admin()` | `SECURITY DEFINER`; mengecek `profiles.peran = 'admin'` untuk `auth.uid()`. |
| `prevent_profile_role_escalation()` | Trigger untuk mencegah perubahan ID dan membatasi perubahan role admin-only. |
| `set_tenant_slug()` | Membuat slug tenant dan menjaga keunikannya pada insert/perubahan nama. |
| `broadcast_guest_order_status()` | Trigger mengirim broadcast saat status order dengan token berubah. |
| `next_tenant_queue_number(uuid)` | Mengalokasikan nomor antrean dengan counter per tenant/tanggal WIB; execute dibatasi ke service role. |
| `lookup_guest_order_with_queue(text)` | Mengembalikan order/item untuk token yang valid. Token harus diperlakukan rahasia. |
| `cancel_guest_order(text, text)` | Migration `20261203000001_cancel_guest_order.sql`; `SECURITY DEFINER`, token valid dan alasan 1–500 karakter. Mengunci baris lalu mengubah status menjadi `Dibatalkan` hanya jika status `Menunggu Verifikasi` atau `Menunggu`; mengembalikan JSON sukses/gagal. Siapa pun yang memegang token dapat mencoba membatalkan selama status memenuhi syarat. |
| `get_order_messages(text)` | Migration `20261203000003_order_messages_chat.sql`; `SECURITY DEFINER`, mengembalikan riwayat order dengan token valid. Token adalah otorisasi bearer, bukan pemeriksaan identitas pembeli. |
| `send_order_message(text, text, text)` | Migration `20261203000003_order_messages_chat.sql`; `SECURITY DEFINER`, token valid, teks 1–1000 karakter, role harus `pembeli`/`tenant`. Pengirim tenant harus authenticated sebagai pemilik; pemilik tenant tidak boleh menyamar sebagai pembeli untuk order miliknya. |
| `can_subscribe_to_order_chat(text)` | Memeriksa pola topic private dan keberadaan order/token untuk policy SELECT `realtime.messages`; tidak mengikat subscriber ke user pemilik order. |
| `broadcast_order_message()` | Trigger setelah insert menyiar payload pesan minimal melalui `realtime.send(..., true)` ke private Broadcast `chat:order-<token>`. |
| `submit_guest_order_rating(text, integer, text)` | Menyimpan rating 1–5 dan feedback opsional (maksimal 1000 karakter) hanya untuk order selesai yang cocok dengan token. |
| `get_public_tenant_ratings(uuid)` | Menghasilkan agregat rating tenant. |
| `set_order_completed_at()` | Trigger mengisi `orders.completed_at` saat status berubah menjadi `Selesai`. |
| `refresh_tenant_open_status()` | Scheduler menghitung status sesuai jadwal WIB bila override tidak aktif. |
| `set_tenant_manual_status(uuid, boolean)` | Memastikan pemanggil pemilik tenant dan menyimpan status manual serta batas override. |

### 6.1 Edge Functions

- `create-guest-order`: memvalidasi data checkout, profil/NIM atau payload Tiket Tamu, tenant, status buka, menu, harga, add-on, metode pembayaran, bukti QRIS, tipe/alamat pengantaran, dan waktu pilihan; membuat antrean dan order, lalu mencoba mengirim WhatsApp ke pembeli dan tenant. Tunai tidak memerlukan file bukti dan status awal order menjadi `Menunggu`; QRIS memerlukan bukti dan status awal `Menunggu Verifikasi`. Waktu `HH:mm` dipetakan ke tanggal WIB berikutnya bila slot sudah lewat. Helper WhatsApp ditanam langsung di file function; kegagalan pesan tidak membatalkan order.
- `notify-buyer-cancelled`: setelah pembatalan pembeli, memeriksa token, status order, dan kecocokan alasan tersimpan sebelum mencoba mengirim WhatsApp ke nomor pembeli pada order (bukan nomor tenant). UI memanggil function secara best-effort setelah RPC pembatalan berhasil. **Catatan implementasi:** header pesan saat ini menyebut “Pesanan Dibatalkan oleh Kantin” meski pembeli dapat menjadi pemicu; penerima/teks tidak sama dengan notifikasi pembatalan tenant dan perlu dikonfirmasi sebelum produksi.
- `validate-nim`: validasi NIM mahasiswa untuk checkout.
- `lookup-guest-order`: endpoint lookup terkait pelacakan guest (fungsi RPC juga tersedia pada migration).
- `create-user`: hanya admin; membuat akun mahasiswa dengan email internal `[NIM]@uym.ac.id`, password awal sama dengan NIM, dan metadata `is_temp_password = true`. Pendaftaran mahasiswa hanya meminta NIM dan nama; tidak meminta nomor WhatsApp atau mengirim email/pesan. Akun pemilik tenant tetap mengikuti payload email/password.
- `manage-user`: tindakan administratif termasuk hapus user dengan validasi role.
- `admin-reset-password`: hanya admin dan hanya target mahasiswa; mengatur password menjadi NIM dan menandai user agar login berikutnya mengarah untuk mengganti password melalui Profil.
- `notify-order-rejected`: setelah tenant membatalkan order, memvalidasi bearer JWT, role pemilik tenant, kepemilikan order, status `Dibatalkan`, dan nomor telepon sebelum mengirim pesan berjudul “Pesanan Dibatalkan oleh Kantin” beserta alasan. `verify_jwt = false` pada config hanya menonaktifkan pemeriksaan JWT gateway; function tetap memeriksa JWT sendiri.

### 6.2 Dashboard, Realtime, dan SEO

- Dashboard tenant mengambil `order_items.add_ons` bersama order, lalu merender nama add-on dan harga tambahannya sebagai daftar di bawah nama menu.
- Dashboard tenant subscribe ke `public.orders` untuk event `INSERT`, `UPDATE`, dan `DELETE`, difilter dengan `tenant_id`. Event memuat ulang daftar order; perubahan status lokal juga memuat ulang order/menu dan menghitung ulang statistik.
- Dashboard tenant subscribe ke `public.tenant_reviews` untuk perubahan review tenant dan memuat ulang riwayat. Migration `20261103000000_tenant_reviews_realtime.sql` menambahkan tabel ke publikasi `supabase_realtime`.
- Halaman Cek Pesanan memanggil RPC `cancel_guest_order`; setelah sukses, pemanggilan `notify-buyer-cancelled` tidak memblokir pembaruan UI. Dashboard tenant membatalkan order miliknya melalui update order yang mencocokkan tenant dan status saat ini, lalu memanggil `notify-order-rejected`.
- Chat UI bersama berada di `OrderChatPanel.astro` dan `order-chat.js`. Klien memuat riwayat/mengirim lewat RPC dan subscribe private Broadcast. `order_messages` tidak ditambahkan ke publication; jangan mengasumsikan event chat tersedia melalui `postgres_changes`.
- Ringkasan tenant menyediakan filter Hari Ini, 7 Hari Terakhir, dan Bulan Ini. Browser memfilter data order tenant yang dimuat berdasarkan `created_at` dalam `Asia/Jakarta`; pesanan dibatalkan tidak dihitung sebagai pendapatan.
- `Layout.astro` menerapkan title, description, keywords, canonical tanpa query string, Open Graph, dan Twitter Card untuk halaman yang memakai layout. Halaman autentikasi/dashboard menggunakan `noIndex`.
- Endpoint Astro `/sitemap.xml` mengambil `slug` dan `updated_at` tenant dengan Supabase public/anon client; `updated_at` dipakai sebagai `lastmod` jika tersedia dan valid. Policy `SELECT` serta grant role `anon` pada `tenants` harus tersedia. Bila kolom `updated_at` tidak ada, endpoint mencoba query `slug` saja; error konfigurasi, query, atau akses dicatat dan dikembalikan secara eksplisit.
- Sitemap hanya memuat beranda dan katalog tenant ber-slug; halaman cek pesanan, checkout, login, dan dashboard tidak dimasukkan.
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
