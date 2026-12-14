# Flowchart SiKantin UYM

Diagram berikut membedakan alur yang tersedia saat ini dari kondisi eksternal yang harus disiapkan (Supabase dan gateway WhatsApp). QRIS adalah proses manual. Verifikasi pembayaran saat ini dilakukan tenant; aksi verifikasi admin belum tersedia di dashboard.

## 0. Peta Routing

| Area | Route |
|---|---|
| Katalog tenant publik | `/<tenantSlug>` melalui `src/pages/[tenantSlug].astro` |
| Login/dashboard tenant | `/tenant-login`, `/tenant-dashboard` |
| Portal mahasiswa | `/mahasiswa-dashboard`, `/mahasiswa-login`, `/mahasiswa-pusat-bantuan`, `/mahasiswa-favorit`, `/mahasiswa-status-pesanan`, `/mahasiswa-riwayat` |
| Katalog dari portal mahasiswa | `/mahasiswa-katalog/[slug]` |
| Status aktif dan riwayat | `/mahasiswa-status-pesanan` untuk order belum selesai; `/mahasiswa-riwayat` untuk selesai/dibatalkan |
| Dashboard admin | Route multi-page dengan layout `AdminShell.astro`: `/admin/dashboard`, `/admin/kelola-user`, `/admin/kelola-tenant`, `/admin/kelola-menu`, `/admin/pantau-pesanan`, `/admin/laporan-keuangan`, `/admin/laporan-keluhan` |
| Manajemen pesanan admin | `/admin/pantau-pesanan` menyatukan status masuk/diproses/selesai/dibatalkan, dengan filter status dan tenant serta pembaruan Supabase Realtime |
| Laporan keluhan | Guest mengirim one-way dari `/bantuan`; mahasiswa login membuat/membaca tiket sendiri di `/mahasiswa-pusat-bantuan`; Admin menangani inbox di `/admin/laporan-keluhan` |

Route mahasiswa dan auth tenant memakai file datar di `src/pages/`; tidak ada direktori route `mahasiswa/` atau `tenant/`. Route statis, misalnya `/checkout` dan `/mahasiswa-login`, berdampingan dengan fallback katalog tenant dinamis `/<tenantSlug>`.

## 1. Guest / Pembeli Flow

```mermaid
flowchart TD
    A[Buka beranda SiKantin UYM] --> A1{Ingin menggunakan Tiket Tamu?}
    A1 -- Ya --> A2[Buat tiket di /ambil-tiket-tamu]
    A2 --> A3[Simpan nama/nomor di localStorage selama 5 jam]
    A1 -- Tidak --> B[Pilih tenant yang buka]
    A3 --> B[Pilih tenant yang buka]
    B --> C[Lihat, cari, dan pilih menu]
    C --> C1{Status stok menu}
    C1 -- Tersedia --> D[Atur jumlah dan add-on di katalog]
    C1 -- Habis --> C2[Lihat badge Habis; kontrol tambah dinonaktifkan]
    C2 --> C
    D --> D1[Baca ID menu dari atribut kartu data-menu-id]
    D1 --> E[Simpan keranjang dan asal tenant di sessionStorage]
    E --> F[Klik Lanjut ke Checkout]
    F --> G[Halaman /checkout memulihkan ringkasan keranjang]
    G --> G1{Keranjang valid dan cocok dengan tenant?}
    G1 -- Tidak --> G2[Kembali ke katalog; pilih ulang atau reset keranjang lama]
    G2 --> C
    G1 -- Ya --> H{Tiket Tamu aktif di browser?}
    H -- Ya --> I[Isi nama dan nomor dari tiket]
    H -- Tidak / mahasiswa login --> J[Isi NIM dan nomor, atau gunakan profil login]
    I --> K[Pilih QRIS atau Tunai]
    J --> K
    K --> L[Pilih Ambil atau Antar; pilih estimasi jam WIB]
    L --> M{Tipe Antar?}
    M -- Ya --> N[Isi alamat pengantaran]
    M -- Tidak --> O[Lanjut tanpa alamat]
    N --> P{Pembayaran QRIS?}
    O --> P
    P -- Ya --> Q[Unggah bukti transfer]
    P -- Tidak: Tunai --> R[Kirim tanpa bukti transfer]
    Q --> S[Kirim checkout ke Edge Function]
    R --> S
    S --> T{Identitas, tenant buka, menu, metode, tipe/waktu dan bukti valid?}
    T -- Tidak --> U[Tampilkan alasan gagal; perbaiki checkout]
    U --> G
    T -- Ya --> V[Server baca harga/add-on dan menghitung total]
    V --> W[Alokasikan nomor antrean tenant/tanggal WIB]
    W --> X[Simpan order, item, pembayaran, tipe, alamat, dan waktu]
    X --> Y{Metode pembayaran}
    Y -- QRIS --> Z[Status awal Menunggu Verifikasi]
    Y -- Tunai --> AA[Status awal Menunggu]
    Z --> AB[Buat token dan coba notifikasi WhatsApp]
    AA --> AB
    AB --> AC[Alihkan ke /cek-pesanan?token=...]
    AC --> AD[Pembeli lihat status, antrean, rincian, dan estimasi]
    AD --> AE{Batal atau lanjut?}
    AE -- Pembeli batal saat Menunggu Verifikasi/Menunggu --> AF[RPC cancel_guest_order menyimpan alasan]
    AF --> AG[Coba WA notify-buyer-cancelled]
    AE -- Lanjut --> AH[Tenant verifikasi QRIS manual atau terima order tunai]
    AH --> AI[Proses, siap diambil, lalu selesai]
    AH --> AJ[Tenant dapat membatalkan saat Menunggu Verifikasi/Menunggu/Diproses]
    AJ --> AK[Coba WA notify-order-rejected]
    AI --> AL[Pembeli dan tenant dapat chat realtime]
    AF --> AL
    AK --> AL
    AL --> AM{Order selesai?}
    AM -- Tidak --> AD
    AM -- Ya --> AN[Opsional: kirim rating dan saran]
    AN --> AO[Riwayat tenant menampilkan status dan feedback]
    AO --> AP{Asal pembeli}
    AP -- Guest --> AQ[Kembali ke beranda]
    AP -- Dashboard mahasiswa --> AR[Kembali ke dashboard mahasiswa]
    AB -. WA gagal: token tetap dapat dipakai .-> AC
```

> Tiket Tamu dibuat melalui Edge Function `create-guest-ticket`, disimpan di `localStorage`, dan dianggap berlaku 5 jam oleh frontend. Pembuatan tiket dibatasi cooldown 10 menit per fingerprint HMAC IP/User-Agent; frontend menghapus tiket dan memperbarui UI otomatis saat expired. Edge Function order tidak memverifikasi masa berlaku tiket di server. Token order adalah bearer credential untuk tracking, pembatalan guest, dan chat; perlakukan sebagai rahasia. Saat ini `notify-buyer-cancelled` mengirim ke nomor pembeli pada order (bukan tenant), dan judul pesannya masih “Pesanan Dibatalkan oleh Kantin”.

## 2. Mahasiswa Login Flow

```mermaid
flowchart TD
    A[Admin mendaftarkan NIM dan nama] --> B[Auth user dibuat dengan password awal sama dengan NIM]
    B --> C[Mahasiswa login memakai NIM dan password]
    C --> D{Metadata is_temp_password aktif?}
    D -- Ya --> E[Login mengarahkan mahasiswa ke Profil]
    E --> F[Ganti password dengan Supabase Auth updateUser]
    F --> G[Masuk ke /mahasiswa-dashboard]
    D -- Tidak --> G
    H[Admin reset password mahasiswa] --> I[Edge Function cek JWT, role admin, dan NIM target]
    I --> J[Set password menjadi NIM dan aktifkan is_temp_password]
    J --> C
    G --> K[Tampilkan sapaan, favorit, dan tiga order terbaru]
    K --> L[Pilih kantin dari /#daftar-tenant atau daftar dashboard]
    L --> M[Pilih menu, jumlah, dan add-on]
    M --> N[Simpan keranjang; asal dicatat sebagai /mahasiswa-dashboard]
    N --> O[Checkout terpisah di /checkout]
    O --> P[Profil lengkap?]
    P -- Tidak --> Q[Isi/perbaiki profil]
    Q --> O
    P -- Ya --> R[Pilih QRIS/Tunai, Ambil/Antar, alamat bila Antar, dan estimasi WIB]
    R --> S{Pembayaran QRIS?}
    S -- Ya --> T[Unggah bukti QRIS]
    S -- Tidak: Tunai --> U[Lanjut tanpa bukti]
    T --> V[Server validasi dan simpan order, item, token, antrean]
    U --> V
    V --> W{Metode pembayaran}
    W -- QRIS --> X[Status Menunggu Verifikasi]
    W -- Tunai --> Y[Status Menunggu]
    X --> Z[Coba kirim notifikasi WhatsApp]
    Y --> Z
    Z --> AA[Pantau order via /cek-pesanan dan token]
    AA --> AB[Chat atau batalkan bila status mengizinkan]
    AB --> AC[Order aktif pada /mahasiswa-status-pesanan]
    AC --> AC1{Status selesai atau batal?}
    AC1 -- Tidak --> AC
    AC1 -- Ya --> AC2[Lihat order pada /mahasiswa-riwayat]
    AC2 --> AD{Status Selesai?}
    AD -- Tidak --> AA
    AD -- Ya --> AE[Kirim rating dan saran opsional ke tenant_reviews]
    AE --> AF[Redirect selesai kembali ke dashboard mahasiswa]
    Z -. Pengiriman tidak tersedia/gagal .-> AA
```

Migration `20261204000002_public_menu_stock_visibility.sql` membuat row menu tersedia maupun habis dapat dibaca client `anon` dan `authenticated` selama tenant terkait ada. Terapkan migration ini pada Supabase target agar cabang `Habis` muncul di katalog publik. Edge Function checkout tetap menolak menu dengan `tersedia = false`.

> Email `[NIM]@uym.ac.id` hanya dipakai sebagai identitas internal Supabase Auth. Registrasi tidak mengirim email atau WhatsApp.

## 3. Tenant Flow

```mermaid
flowchart TD
    A[Pemilik login] --> B[Login memvalidasi sesi, role, dan tenant]
    B --> B1[Redirect ke /tenant-dashboard]
    B1 --> C[Terima order baru melalui database/Realtime]
    C --> D[Lihat antrean, metode bayar, tipe/alamat, estimasi, dan bukti bila QRIS]
    D --> E{Metode QRIS?}
    E -- Ya --> F{Bukti sesuai?}
    F -- Tidak --> G[Batalkan dengan alasan]
    F -- Ya --> H[Verifikasi pembayaran; status Diproses]
    E -- Tunai --> I[Terima & Proses dari status Menunggu]
    H --> J[Siapkan menu]
    I --> J
    J --> K[Ubah status database menjadi Siap diambil]
    K --> L{Tipe pesanan}
    L -- Ambil --> M[Pembeli melihat Siap diambil]
    L -- Antar --> M1[Pembeli melihat Segera Diantar, ikon delivery, dan stepper Diantar]
    M --> N[Ubah status menjadi Selesai]
    M1 --> N
    G --> O[Status Dibatalkan dan alasan tersimpan]
    N --> P[Riwayat tenant menampilkan order selesai dan feedback]
    P --> Q[Perubahan tenant_reviews menyegarkan riwayat via Realtime]
    C --> R[Chat Pembeli melalui private Broadcast]
    S[Tenant membatalkan status Menunggu Verifikasi/Menunggu/Diproses] --> O
    O --> T[Coba kirim WhatsApp melalui notify-order-rejected]
    U[Tab dashboard tenant lain menerima event orders dengan filter tenant_id] --> V[Muat ulang order dan hitung statistik]
    N --> U
    O --> U
```

Ringkasan pendapatan dan jumlah order pada dashboard tenant dapat difilter berdasarkan Hari Ini, 7 Hari Terakhir, atau Bulan Ini menggunakan tanggal `created_at` WIB. Pendapatan mengecualikan pesanan dibatalkan.

### Buka/tutup tenant

```mermaid
flowchart TD
    A[Admin /admin mengatur jam_buka dan jam_tutup format 24 jam WIB]
    A --> B[pg_cron berjalan setiap menit]
    B --> C{override_until masih aktif?}
    C -- Ya --> D[Pertahankan status manual tenant]
    C -- Tidak --> E{Jadwal tersedia?}
    E -- Ya --> F[Hitung status menurut waktu Asia/Jakarta, termasuk lintas tengah malam]
    E -- Tidak --> G[Gunakan status_buka sebagai fallback]
    F --> H[Update status_buka; Admin menampilkan status efektif]
    M[Tenant menekan Buka/Tutup Manual] --> N[RPC memverifikasi pemilik tenant]
    N --> O[Simpan status_buka dan batas override_until berikutnya]
    O --> B
    P[Checkout dikirim] --> Q[create-guest-order memvalidasi ulang jadwal WIB, override, atau fallback status_buka]
```

## 4. Admin Flow

```mermaid
flowchart TD
    A[Admin login] --> B[Login memvalidasi sesi dan role admin]
    B --> B1[Redirect ke /admin/dashboard]
    B1 --> C[Kelola tenant, pemilik, kontak, QRIS, dan jam operasi]
    B1 --> D[Kelola menu, harga, add-on, foto, dan ketersediaan]
    B1 --> E[Daftarkan mahasiswa dengan NIM dan nama tanpa WA]
    E --> F[Buat Auth user dengan password sama dengan NIM]
    F --> G[Mahasiswa login; akun diarahkan ke Profil untuk mengganti password]
    B1 --> H[Pilih mahasiswa dan tekan Reset Password]
    H --> I[Edge Function memvalidasi JWT dan role admin]
    I --> J{Target terdaftar sebagai mahasiswa dengan NIM valid?}
    J -- Tidak --> K[Tolak permintaan]
    J -- Ya --> L[Set password menjadi NIM dan aktifkan is_temp_password]
    L --> M[Mahasiswa login dan mengganti password melalui Profil]
    B1 -. Verifikasi pembayaran tidak tersedia di dashboard admin .-> N[Verifikasi dilakukan pemilik tenant]
    B1 --> O[Pantau Pesanan: filter status/tenant; data berubah melalui Realtime]
    B1 --> P[Laporan Keuangan: filter waktu WIB/tenant; unduh CSV]
    B1 --> Q[Inbox Keluhan: pilih tiket dan baca detail]
    Q --> R[Admin menulis balasan ke complaint_replies]
    R --> S[Event Realtime menyegarkan inbox mahasiswa pemilik tiket]
```

## 4.1 Laporan Keluhan / Support Ticket

```mermaid
flowchart TD
    G[Guest membuka /bantuan] --> GF[Isi nama, kategori, subjek, dan pesan]
    GF --> GI[INSERT complaints sebagai anon; user_id NULL dan status Baru]
    GI --> GS[Form diganti pesan sukses; Guest tidak menerima balasan]
    S[Mahasiswa login membuka /mahasiswa-pusat-bantuan] --> SF[Buat tiket dengan user_id sesi mahasiswa]
    SF --> SI[INSERT complaints; RLS membatasi tiket ke pemiliknya]
    SI --> SL[Riwayat hanya menampilkan tiket milik mahasiswa]
    A[Admin membuka /admin/laporan-keluhan] --> AL[Fetch inbox dan pilih tiket]
    GI -->|INSERT / Realtime| AL
    SI -->|INSERT / Realtime| AL
    AL --> AR[Admin menyimpan balasan pada complaint_replies]
    AR -->|Realtime; RLS membatasi SELECT ke mahasiswa pemilik tiket| SD[Mahasiswa melihat balasan pada tiket terpilih]
    SL --> SD
```

Balasan tersimpan di database; Realtime hanya menyegarkan UI. Akses database tetap dibatasi RLS. Migration kedua harus diterapkan pada Supabase target agar mahasiswa dapat membaca balasan dan publikasi Realtime aktif.

## 5. Checkout Terpisah dan Navigasi Sesi

```mermaid
flowchart LR
    A[Katalog tenant] -->|Pilih menu dan add-on| B[Keranjang sessionStorage]
    B -->|Lanjut ke Checkout| C[Halaman Checkout dengan slug tenant]
    C -->|Simpan referrer tenant| D[Submit order]
    D --> E[Halaman Cek Pesanan dengan token]
    E -->|Selesaikan Pesanan| F{referrer aman dan tersedia?}
    F -- Guest --> G[Kembali ke beranda]
    F -- Dashboard mahasiswa --> H[Kembali ke dashboard mahasiswa]
    F -- Kosong atau tidak dikenal --> I[Kembali ke beranda]
```

## 6. Sequence Checkout dan WhatsApp

```mermaid
sequenceDiagram
    autonumber
    actor Buyer as Guest/Mahasiswa
    participant Web as Astro Web
    participant EF as Supabase Edge Function
    participant DB as Supabase PostgreSQL
    participant Storage as Supabase Storage
    participant Gateway as Gateway WhatsApp
    participant WA as WhatsApp/Baileys

    Buyer->>Web: Pilih item, jumlah, dan add-on di katalog tenant
    Web->>Web: Simpan cart dan tenant sebagai asal di sessionStorage
    Buyer->>Web: Lanjut ke halaman /checkout
    Web-->>Buyer: Tampilkan ringkasan cart; data tiket/profil/NIM
    Buyer->>Web: Pilih QRIS/Tunai, Ambil/Antar, dan waktu WIB
    opt Tipe Antar
        Buyer->>Web: Isi alamat pengantaran
    end
    opt Pembayaran QRIS
        Buyer->>Web: Unggah bukti transfer
    end
    Web->>EF: Checkout multipart/form-data
    EF->>DB: Validasi identitas, tenant, metode, tipe/alamat, waktu, menu, harga/add-on
    DB-->>EF: Data tervalidasi
    opt Pembayaran QRIS
        EF->>Storage: Simpan bukti transfer
    end
    EF->>DB: Alokasikan nomor antrean per tenant/tanggal WIB
    EF->>DB: Simpan order dan order_items; status Menunggu (tunai) atau Menunggu Verifikasi (QRIS)
    DB-->>EF: Order, token, total, antrean
    EF->>Gateway: Coba kirim notifikasi order
    Gateway->>WA: Kirim pesan menggunakan sesi gateway
    WA-->>Gateway: Hasil kirim atau gagal
    Gateway-->>EF: Hasil notifikasi
    EF-->>Web: Konfirmasi order dan token
    Web->>Web: Simpan asal untuk redirect dan bersihkan cart
    Web-->>Buyer: Redirect ke /cek-pesanan?token=...
    Note over Buyer,DB: Token menjadi jalur pelacakan jika pesan WhatsApp gagal
```

Notifikasi WhatsApp adalah best-effort. Pesan tenant mencakup nomor antrean, pemesan, tipe pesanan, waktu, alamat bila Antar, metode bayar, rincian menu, total, dan tautan dashboard. Jika notifikasi gagal, order serta token tetap tersimpan.

## 7. Pelacakan, Pembatalan, Chat, dan Rating

```mermaid
sequenceDiagram
    actor Buyer as Pembeli
    participant Web as Halaman Cek Pesanan
    participant DB as RPC Supabase
    participant Tenant as Dashboard Tenant
    participant RT as Private Realtime Broadcast
    participant WA as Edge Function WhatsApp

    Buyer->>Web: Masukkan token
    Web->>DB: lookup_guest_order_with_queue(token)
    DB-->>Web: Order/item, tipe_pesanan, alamat_antar, waktu_diinginkan
    Web-->>Buyer: Status, antrean, total, instruksi dan UI pickup/delivery
    Tenant->>DB: Perbarui status order
    DB-->>Web: Realtime status update
    Web-->>Buyer: Render ulang elemen status pickup/delivery
    alt Buyer membatalkan saat Menunggu Verifikasi/Menunggu
        Buyer->>DB: cancel_guest_order(token, alasan)
        DB-->>Buyer: Status Dibatalkan atau alasan gagal
        Buyer->>WA: notify-buyer-cancelled (best-effort)
    else Tenant membatalkan saat status diizinkan
        Tenant->>DB: Update status dan alasan untuk order tenant
        Tenant->>WA: notify-order-rejected (best-effort)
    end
    Buyer->>DB: get_order_messages(token)
    DB-->>Buyer: Riwayat chat
    Buyer->>DB: send_order_message(token, pesan, pembeli)
    DB->>RT: Trigger siarkan pesan ke topic chat:order-token
    RT-->>Tenant: new_message melalui private Broadcast
    Tenant->>DB: send_order_message(token, pesan, tenant)
    DB->>RT: Trigger siarkan pesan ke topic chat:order-token
    RT-->>Buyer: new_message melalui private Broadcast
    Buyer->>Web: Kirim rating dan feedback opsional setelah selesai
    Web->>DB: submit_guest_order_rating(token, rating, feedback_text)
    DB-->>Web: Validasi order selesai dan simpan rating/feedback
    DB-->>Tenant: Realtime tenant_reviews
    Tenant->>DB: Muat ulang riwayat pesanan selesai
    Web->>Web: Redirect ke beranda (guest) atau dashboard mahasiswa
```

Chat tidak membaca tabel `order_messages` secara langsung dan tidak memakai publication `postgres_changes`; RPC memakai token sebagai bearer credential. Siapa pun yang mengetahui token dapat mengakses riwayat dan berlangganan channel, sedangkan pengiriman sebagai tenant memerlukan akun pemilik tenant.
Migration hardening membatasi kiriman menjadi maksimal 5 pesan per menit per order/peran pengirim dan order menjadi maksimal 3 per menit per nomor telepon ternormalisasi. Penerapan migration dan logika rate limit perlu diverifikasi di Supabase target; badge unread sendiri tidak memakai tabel atau RPC tambahan.

### Badge Pesan Belum Dibaca (Frontend)

```mermaid
flowchart LR
    A[Pesan baru dari lawan bicara melalui private Broadcast] --> B{Panel order terbuka?}
    B -- Ya --> C[Render pesan pada panel]
    B -- Tidak --> D[Tambah hitungan badge pada tombol chat order]
    D --> E[Pembeli/Tenant membuka panel chat]
    E --> F[Reset badge ke 0 dan muat riwayat melalui RPC]
```

Hitungan unread berada di memori browser, per order, tidak disimpan di database, dan tidak dipulihkan setelah reload/offline. Tenant memiliki badge pada tombol tiap order aktif; pembeli memiliki badge pada tombol chat order yang sedang dilacak.

## 8. Responsivitas UI

Layout publik, checkout, halaman lacak, dashboard mahasiswa/tenant, dan panel chat mendukung tampilan mobile dan desktop. Sidebar mahasiswa berpindah dari drawer ke sidebar pada breakpoint 768 px; panel chat memakai tinggi dinamis viewport dan safe-area bawah; tabel tenant dapat digeser horizontal tanpa menggeser seluruh halaman. Tombol aksi utama diberi target sentuh yang lebih besar.
