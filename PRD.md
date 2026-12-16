# Product Requirements Document (PRD) — SiKantin UYM

> **Pembaruan terakhir: 16 Desember 2026** — milestone keamanan, recycle data temporary, dan Playwright E2E.

**Produk:** SiKantin UYM — Sistem Informasi Kantin Universitas Yatsi Madani

**Jenis dokumen:** Ringkasan kebutuhan produk dan kondisi implementasi

**Audiens:** Tim produk, frontend, backend, QA, operator kampus, dan presenter

**Status:** Menggambarkan aplikasi dan migrasi yang tersedia di repository. Bagian yang belum tersedia ditandai secara eksplisit, bukan diasumsikan sudah berjalan.

## 1. Ringkasan Produk

SiKantin UYM adalah aplikasi web untuk menemukan tenant kantin kampus, melihat katalog menu, membuat pesanan, dan mengikuti status pesanan. Pengunjung dapat memilih menu di katalog lalu melanjutkan ke halaman Checkout terpisah sebagai guest; mahasiswa yang login memperoleh checkout dengan data profil, favorit, riwayat, dan akses untuk memberi rating serta saran opsional setelah pesanan selesai. Tenant menangani pesanan dan operasional kantinnya. Admin mengelola akun, tenant, menu, jadwal, laporan, pemantauan pesanan, dan customer support melalui dashboard multi-page.

Transaksi disimpan pada Supabase. Bukti QRIS diperiksa manusia; aplikasi tidak mengonfirmasi pembayaran dari jaringan pembayaran. Tenant dapat melihat rating dan saran/masukan pada riwayat order selesai. WhatsApp digunakan sebagai kanal notifikasi tambahan melalui gateway terpisah yang menggunakan Baileys. Status pesanan dan token pelacakan tetap bersumber dari database.

## 2. Latar Belakang dan Masalah

Pemesanan langsung di kantin berpotensi menimbulkan antrean pada jam istirahat. Mahasiswa juga perlu mengetahui tenant yang tersedia, harga/menu, dan status pesanan tanpa harus mendatangi setiap kantin. Bagi tenant, pesanan dari beberapa pembeli perlu ditata agar antrean, pembayaran, dan proses penyiapan lebih mudah dikelola.

SiKantin UYM menyatukan katalog tenant dan menu dengan alur pemesanan web. Setelah checkout, pembeli menerima nomor pesanan, nomor antrean, dan token untuk melihat status. Tenant mengelola order dari dashboard; WhatsApp dapat membantu menyampaikan informasi status tanpa menjadi satu-satunya sumber informasi.

## 3. Tujuan Produk

1. Memudahkan mahasiswa menemukan kantin dan menu kampus melalui web.
2. Memungkinkan pemesanan tanpa membuat akun, serta menyediakan pengalaman lebih personal untuk mahasiswa login.
3. Memberikan tenant satu tempat untuk melihat antrean dan memperbarui status pesanan.
4. Memberikan nomor antrean harian per tenant, token pelacakan, dan ringkasan penjualan terfilter periode.
5. Mengurangi ketergantungan pada komunikasi manual dengan menyediakan status database, realtime, dan notifikasi WhatsApp tambahan.
6. Mengelola jadwal buka/tutup otomatis sambil mempertahankan override manual tenant.
7. Membatasi akses data melalui autentikasi, role, Row Level Security (RLS), dan validasi server-side.

## 4. Indikator Keberhasilan

- Pengunjung dapat menemukan tenant, membuka katalog, dan memulai checkout dari perangkat mobile maupun desktop.
- Checkout yang berhasil membuat satu order dengan detail item, total hasil hitung server, nomor antrean, dan token unik.
- Mahasiswa dapat melacak order dengan token, termasuk jika tidak memiliki akun.
- Tenant dapat menemukan order baru dan mengubah status sesuai alur yang tersedia.
- Perubahan status disimpan di database; realtime dan WhatsApp bertindak sebagai kanal tambahan.
- Status tenant mengikuti jam buka/tutup WIB, kecuali selama override manual masih aktif.
- Data sensitif dan operasi role terjaga oleh policy database atau Edge Function yang melakukan pemeriksaan identitas/role.
- Build web berhasil; alur yang bergantung pada konfigurasi eksternal diuji pada environment Supabase yang sesuai.

## 5. Target Pengguna dan Kebutuhan

| Persona | Kebutuhan | Hasil yang diharapkan |
|---|---|---|
| Mahasiswa guest | Cepat memesan tanpa registrasi dan tidak kehilangan cara melacak order. | Checkout dengan NIM/nomor HP, nomor antrean, token, dan halaman cek pesanan. |
| Mahasiswa login | Tidak berulang kali mengisi informasi; ingin mengakses pesanan dan kantin favorit. | Profil, auto-fill checkout, riwayat, favorit, dan rating. |
| Pemilik tenant | Mengetahui pesanan baru, memeriksa bukti QRIS, mengelola status, dan mengatur jam operasional. | Dashboard tenant dengan order, antrean, tombol status, menu, dan override buka/tutup. |
| Admin | Mengelola data platform, memantau operasional, dan membantu pengguna. | Dashboard multi-page untuk CRUD pengguna/tenant/menu, jadwal, laporan keuangan, pantau pesanan, inbox keluhan, dan reset password. |

## 6. Ruang Lingkup Fitur per Role

### 6.1 Mahasiswa / Pengunjung Guest

- Melihat katalog tenant, lokasi, status buka/tutup, rating, dan kisaran harga yang tersedia.
- Membuka katalog menu per tenant pada route `/<tenantSlug>`; mencari, menyaring kategori, mengurutkan harga, memilih jumlah, dan add-on.
- Komponen card menampilkan Status Stok `Tersedia`/`Habis`; menu habis diredupkan, kontrol jumlah/add-on dinonaktifkan, dan menu tidak dapat dimasukkan ke keranjang. Migration `20261204000002_public_menu_stock_visibility.sql` mengizinkan anon/authenticated membaca kedua status jika tenant terkait ada; checkout tetap memvalidasi ketersediaan di server.
- Keranjang katalog disimpan sementara di `sessionStorage` dan dibawa ke `/checkout?tenant=[slug]`; ID menu dibaca dari atribut kartu `data-menu-id` dan data cart ditampilkan sebagai ringkasan. Untuk flow mahasiswa, `sikantin_order_origin=mahasiswa-dashboard` dan `sikantin_order_catalog_path` menyimpan asal/pilihan katalog agar tombol kembali dan redirect selesai tetap kontekstual. Jika sessionStorage tidak tersedia, flow kembali memakai perilaku Guest.
- Membuat Tiket Tamu dari halaman `/ambil-tiket-tamu` dengan nama lengkap dan nomor HP/WhatsApp.
- Tiket browser `sikantin_guest_ticket` berlaku 5 jam (`expires_at = now + 5 jam`, bukan 24 jam) menurut pemeriksaan sisi browser; Checkout otomatis menggunakan nama dan nomor HP dari tiket yang masih berlaku, dan menyembunyikan NIM. Halaman beranda, checkout, dan pembuatan tiket memperbarui UI saat expiry tanpa refresh melalui interval dan storage event. Pembuatan tiket baru dibatasi cooldown server-side 10 menit per fingerprint HMAC IP/User-Agent.
- Tanpa tiket tamu yang berlaku, Guest memasukkan NIM terdaftar lalu wajib memverifikasi password akun dashboard melalui floating modal dan Edge Function `validate-nim-password`. Setelah berhasil, nama dan nomor HP dari profil diisi otomatis dalam field read-only; Guest tidak perlu memasukkan nomor secara manual.
- Memilih tipe pesanan Ambil di Tempat atau Di Antar; pilihan Di Antar mewajibkan alamat pengantaran.
- Memilih waktu perkiraan pengambilan/pengantaran dalam format WIB; pilihan ditampilkan tiap 15 menit dari pukul 07.00 hingga 23.00.
- Memilih pembayaran QRIS atau tunai di kasir. QRIS mewajibkan unggah bukti transfer; tunai tidak memerlukan unggahan bukti.
- Melihat konfirmasi, nomor pesanan, nomor antrean, dan token.
- Membuka halaman **Cek Pesanan** dengan token untuk melihat item, total, status, dan pembaruan realtime; membuka chat dengan tenant dan membatalkan pesanan yang masih berstatus `Menunggu Verifikasi` atau `Menunggu` dengan alasan.
- Setelah order sukses, banner di `/cek-pesanan` mengingatkan pembeli Guest maupun Mahasiswa agar menyimpan token; pembeli dapat menyalin token atau menutup banner.
- Halaman Cek Pesanan menampilkan skeleton saat token diperiksa, penanda sukses di dalam card saat order ditemukan, serta pesan error pada area lookup saat gagal. Token dapat disalin dari ikon di dalam input; ikon berubah menjadi centang hijau sementara setelah berhasil disalin.
- Melihat judul dan subteks status dinamis sesuai fase dan tipe Ambil/Antar. Pada status `Diproses`, countdown estimasi diperbarui setiap 60 detik tanpa refresh; jika `waktu_diinginkan` tidak tersedia, UI memakai `created_at + 15 menit`.
- Untuk pesanan Antar berstatus `Siap diambil`, halaman pelacakan menunjukkan instruksi pengantaran, ikon delivery, pesan “Pesanan sedang diantar ke lokasi Anda.”, label stepper “Diantar”, dan status “Segera Diantar”. Tampilan pickup tetap memakai ikon dan teks Ambil.
- Melihat badge unread pada tombol chat jika tenant mengirim pesan ketika panel chat tertutup. Badge direset saat panel dibuka; hitungan berjalan di browser dan tidak disimpan sebagai status baca di database.
- Memberi rating tenant dan saran/masukan opsional setelah pesanan berstatus selesai.
- Mengirim keluhan melalui form Guest di `/bantuan`; laporan bersifat one-way dan Guest tidak dapat melihat atau menerima balasan. Form memanggil Edge Function `create-guest-complaint` dengan batas 3/10 menit per fingerprint dan 10/jam per IP; anon tidak dapat INSERT langsung ke tabel `complaints`.

### 6.2 Mahasiswa Login

- Login memakai NIM dan password; alamat Auth dibentuk dengan pola `[NIM]@uym.ac.id`.
- Akun mahasiswa baru dibuat admin menggunakan NIM dan nama; password Auth awal sama dengan NIM. Pendaftaran tidak meminta nomor WhatsApp dan tidak mengirim email maupun WhatsApp.
- Login mendeteksi metadata `is_temp_password` dan mengarahkan mahasiswa ke Profil untuk mengganti password melalui Supabase Auth `updateUser`.
- Jika lupa password, mahasiswa menghubungi admin untuk reset manual; tautan reset email tidak digunakan.
- Memperbarui profil, nomor HP, avatar, dan password.
- Memilih tenant favorit dan melihatnya di dashboard.
- Checkout dengan data NIM dan nomor HP dari profil terisi otomatis. Profil harus memenuhi validasi sebelum checkout.
- Untuk pesanan yang dimulai dari Dashboard Mahasiswa, sessionStorage menyimpan origin dan path katalog. Tombol kembali di Checkout dan Cek Pesanan menuju dashboard, dan alur selesai mengarahkan ke `/mahasiswa-dashboard`; Guest atau tab tanpa origin memakai perilaku Guest (kembali ke katalog/beranda).
- Menggunakan pilihan pembayaran QRIS/tunai, tipe Ambil/Antar, alamat wajib untuk Antar, dan perkiraan waktu WIB yang sama dengan checkout guest.
- Melihat maksimal tiga pesanan terbaru di `/mahasiswa-dashboard`, order belum selesai di `/mahasiswa-status-pesanan`, dan order selesai/dibatalkan di `/mahasiswa-riwayat`.
- Melacak pesanan dengan token, bercakap melalui chat realtime dengan tenant, dan membatalkan pesanan berstatus `Menunggu Verifikasi` atau `Menunggu` dengan alasan.
- Halaman status/riwayat menampilkan skeleton ketika data dimuat, badge sukses jika pesanan ditemukan, teks progres dinamis dan countdown satu-menit tanpa refresh; pembaruan status tetap memakai Supabase Realtime.
- Memberi rating tenant dan saran/masukan opsional setelah pesanan selesai melalui token order.
- Membuat tiket keluhan pada `/mahasiswa-pusat-bantuan`, melihat riwayat dan detail tiket sendiri, serta menerima balasan Admin secara realtime.

Route portal mahasiswa memakai nama flat, antara lain `/mahasiswa-login`, `/mahasiswa-dashboard`, `/mahasiswa-pusat-bantuan`, `/mahasiswa-favorit`, `/mahasiswa-status-pesanan`, `/mahasiswa-riwayat`, dan `/mahasiswa-katalog/[slug]`; tidak menggunakan sub-folder `/mahasiswa/`.

### 6.3 Pemilik Tenant

- Login ke dashboard dan hanya mengelola data tenant yang terkait dengan akunnya.
- Menggunakan portal lima halaman dengan `TenantShell.astro`: `/tenant-dashboard`, `/tenant-pesanan`, `/tenant-menu`, `/tenant-riwayat`, dan `/tenant-profil-toko`; layout menyediakan drawer mobile dan sidebar desktop.
- Melihat ringkasan pendapatan dan jumlah pesanan dengan filter Hari Ini, 7 Hari Terakhir, atau Bulan Ini. Periode menggunakan `created_at` berdasarkan tanggal WIB; pendapatan tidak mencakup pesanan dibatalkan.
- Dashboard menampilkan **Pesanan Aktif Sekarang** dengan empat status aktif (`Menunggu Verifikasi`, `Menunggu`, `Diproses`, `Siap diambil`), kartu antrean/status yang menonjol, waktu WIB, empty state, dan pembaruan realtime. Riwayat selesai/dibatalkan tersedia terpisah.
- Melihat detail order, menu/add-on, rating, dan saran pelanggan; mengelola menu dari halaman Menu Saya.
- Memeriksa detail pesanan serta bukti pembayaran QRIS yang diunggah.
- Melihat badge Ambil/Antar, alamat pengantaran bila ada, dan estimasi waktu pesanan.
- Untuk pesanan QRIS, melakukan tindakan verifikasi manual pada dashboard tenant: menerima ke proses atau membatalkan dengan alasan. Pesanan tunai mulai berstatus `Menunggu` dan dapat diterima untuk diproses.
- Mengubah status order melalui kontrol dashboard: status proses, siap diambil, dan selesai sesuai status awal.
- Membatalkan pesanan berstatus `Menunggu Verifikasi`, `Menunggu`, atau `Diproses` dengan alasan; aplikasi mencoba mengirim notifikasi WhatsApp ke pembeli.
- Membuka chat pembeli pada kartu pesanan aktif dan menerima/mengirim pesan realtime.
- Melihat badge unread per order saat pembeli mengirim pesan ketika panel chat untuk order tersebut tertutup; badge direset saat chat dibuka.
- Mengelola ketersediaan dan informasi menu tenant pada cakupan akses yang diberikan aplikasi.
- Mengunggah foto cover toko dari Profil Toko. Form menu tenant tidak menggunakan field Deskripsi, meskipun kolom `menu_items.deskripsi` masih ada di database.
- Membuka/menutup tenant secara manual. Jika jadwal tersedia, status manual berlaku sampai perubahan jadwal berikutnya.
- Melihat pembaruan status pesanan dan status operasional melalui realtime.

### 6.4 Admin

- Dashboard admin memakai layout bersama `AdminShell.astro` dengan sidebar dan header responsif. Halaman Admin dipisah ke route `/admin/dashboard`, `/admin/kelola-user`, `/admin/kelola-tenant`, `/admin/kelola-menu`, `/admin/pantau-pesanan`, `/admin/laporan-keuangan`, dan `/admin/laporan-keluhan`.
- Mengelola data pengguna, termasuk mahasiswa dan pemilik tenant.
- Mendaftarkan mahasiswa dengan NIM dan nama; password awal diatur sama dengan NIM.
- Mengelola tenant, pemilik, kontak, QRIS, serta jam buka/tutup.
- Mengelola menu, harga, ketersediaan, gambar, dan add-on.
- Memantau jumlah pesanan berdasarkan status di dashboard dan membuka satu halaman Pantau Pesanan dengan filter status (semua, masuk, diproses, selesai, dibatalkan), filter tenant, serta pembaruan daftar melalui Supabase Realtime.
- Melihat laporan pendapatan dari order `Selesai`, dengan filter periode (`Semua`, hari ini, kemarin, minggu kalender sebelumnya, bulan kalender sebelumnya, dan tahun kalender sebelumnya) serta tenant; tanggal dihitung dalam zona `Asia/Jakarta` dan laporan dapat diunduh sebagai CSV.
- Mengelola inbox keluhan Guest/Mahasiswa di `/admin/laporan-keluhan`: daftar dan detail dua kolom, filter kategori, notifikasi Realtime, balasan pada `complaint_replies`, serta penghapusan keluhan dengan konfirmasi. Penghapusan memicu cascade balasan dan event Realtime menyegarkan daftar/tab admin lain.
- Memicu reset password mahasiswa melalui Edge Function `admin-reset-password`; endpoint memverifikasi role admin dan hanya menerima target ber-role mahasiswa.
- Reset admin menetapkan password menjadi NIM dan mengembalikan nilainya di respons; NIM mudah diketahui, sehingga kredensial ini berisiko dan mahasiswa harus segera menggantinya.
- **Batasan verifikasi pembayaran:** implementasi yang tersedia menempatkan tindakan verifikasi bukti QRIS di dashboard tenant. Dashboard admin belum menyediakan tindakan verifikasi pembayaran. Jangan mempresentasikan verifikasi pembayaran sebagai fitur admin yang sudah tersedia.

### 6.5 Routing Publik dan Tenant

- Katalog tenant publik menggunakan dynamic route Astro `src/pages/[tenantSlug].astro`, menghasilkan URL `/<tenantSlug>` dan mencari tenant berdasarkan nilai slug dari URL.
- Route statis seperti `/checkout`, `/cek-pesanan`, `/mahasiswa-login`, `/tenant-login`, dan `/tenant-dashboard` tetap menjadi endpoint masing-masing; katalog tenant menggunakan route dinamis sebagai fallback untuk slug.
- Login dan dashboard tenant menggunakan route datar `/tenant-login` dan `/tenant-dashboard`, tanpa direktori route `/tenant/`.
- Lima halaman tenant berbagi `TenantShell.astro`; navigasi memakai drawer mobile dan sidebar pada desktop.
- Katalog publik menampilkan `tenants.foto_url` sebagai hero dengan overlay gradient dan menggunakan gradient fallback bila cover belum ada.
- Pemilik tenant yang membuka katalog tenant sendiri melalui sesi dan RPC `is_tenant_owner` mendapatkan Mode Preview: kontrol cart/qty/add-on disembunyikan, navigasi kembali menuju dashboard, dan penyimpanan cart checkout dijaga. Pengunjung non-pemilik tetap dapat memesan normal.

### 6.6 Panduan Peran Landing

- Kunjungan awal ke `/` menampilkan modal Panduan Peran dengan empat jalur: Pemilik Tenant, Mahasiswa, Tamu dengan NIM, dan Tamu Umum.
- Modal dapat ditutup dengan tombol, Escape, backdrop, atau pilihan peran. Focus trap menjaga navigasi keyboard di dalam dialog; `pageshow` membukanya kembali saat kembali ke halaman bila pilihan belum dipersistenkan. Tampilan responsif telah diperiksa pada lebar mobile 390 px. Checkbox "Jangan tampilkan lagi" menyimpan `sikantin_role_guide_dismissed=1` di `localStorage`; penutupan tanpa checkbox tidak persisten. Kartu Tamu dengan NIM mengarah ke panel discovery katalog yang sudah tersedia.

## 7. Aturan Produk dan Operasional

### 7.1 Jadwal Tenant

- `jam_buka` dan `jam_tutup` menggunakan tipe `time` dan zona interpretasi `Asia/Jakarta` (WIB).
- Input jadwal di Admin `/admin` menggunakan format 24 jam `HH:mm`. Status efektif yang ditampilkan tabel Admin mengikuti `status_buka`, yang dipelihara oleh scheduler; Edge Function `create-guest-order` menghitung ulang status saat checkout memakai waktu `Asia/Jakarta`.
- Jadwal berulang setiap hari; belum ada konfigurasi hari operasional atau hari libur.
- Jam buka lebih kecil dari jam tutup berarti rentang pada hari yang sama dengan awal inklusif dan akhir eksklusif.
- Jam tutup lebih kecil dari jam buka berarti jadwal melintasi tengah malam.
- Jam yang sama ditolak; kedua kolom harus sama-sama terisi atau sama-sama kosong.
- `pg_cron` menjalankan sinkronisasi setiap menit. Perubahan status dapat terlambat hingga satu interval scheduler.
- Override manual disimpan di `override_until` dan dipertahankan hingga batas jadwal buka/tutup berikutnya. Setelah itu scheduler menerapkan status sesuai jadwal.
- Tanpa jadwal, `status_buka` menjadi fallback bagi status Admin dan validasi checkout; tenant tetap dapat mengubah status manual.
- Mengubah jadwal melalui panel admin menghapus override aktif agar konfigurasi terbaru berlaku.

### 7.2 Order dan Antrean

- Order dibuat melalui Edge Function yang memvalidasi tenant buka, NIM/profil login bila relevan, menu tersedia, add-on yang sah, kuantitas, metode pembayaran, bukti QRIS bila dipilih, tipe pesanan, alamat Antar, dan waktu yang diminta.
- Endpoint publik memakai rate limit terpusat: `validate-nim` 10/menit/fingerprint; `validate-nim-password` 10/menit/fingerprint dan 5/menit/NIM; `notify-buyer-cancelled` 5/menit/token; `lookup-guest-order` 60/menit/fingerprint; `create-guest-complaint` 3/10 menit/fingerprint dan 10/jam/IP. Penolakan mengembalikan HTTP 429 dan `Retry-After`; counter disimpan melalui RPC database.
- Guest Ticket dibuat melalui Edge Function dan disimpan di `localStorage` browser dengan masa berlaku 5 jam yang diperiksa frontend secara otomatis tanpa refresh. Tiket bukan baris database atau identitas Auth; Edge Function `create-guest-order` memeriksa format `guest_ticket_id`, tetapi tidak memverifikasi waktu kedaluwarsanya di server. Pembuatan tiket memiliki cooldown 10 menit berbasis fingerprint HMAC; data cooldown hanya dapat diakses service role.
- Edge Function menyimpan `metode_pembayaran`, `tipe_pesanan`, `alamat_antar` (hanya untuk Antar), dan `waktu_diinginkan` pada `orders`. Waktu pilihan `HH:mm` ditafsirkan sebagai WIB; jika waktu yang dipilih sudah lewat atau sama dengan waktu saat ini, server menetapkannya pada hari berikutnya.
- Nilai harga dan subtotal dihitung dari data yang dibaca server, bukan dipercaya dari browser.
- Nomor antrean dibuat oleh fungsi database per tenant dan tanggal lokal WIB, misalnya `A-01`; counter dimulai kembali pada tanggal berikutnya.
- Token order adalah kredensial pelacakan. Token tidak boleh dibagikan secara publik.
- QRIS memerlukan file bukti JPG/PNG/WEBP berukuran maksimal 5 MB dan berstatus awal `Menunggu Verifikasi`. Tunai tidak memerlukan bukti transfer dan berstatus awal `Menunggu`.
- Saat status order berubah menjadi `Selesai`, trigger mengisi `completed_at`; order lama yang telah selesai di-backfill oleh migration.
- Rating dan saran disimpan melalui RPC yang memvalidasi token dan status selesai. Saran opsional dibatasi maksimal 1000 karakter.

### 7.3 Status Pesanan

Status yang dijumpai pada implementasi saat ini:

1. `Menunggu Verifikasi` — order QRIS menunggu pemeriksaan tenant; dashboard menyediakan aksi verifikasi ke `Diproses` atau pembatalan dengan alasan.
2. `Menunggu` — order tunai menunggu tindakan tenant; dashboard menyediakan aksi menerima pesanan ke `Diproses`.
3. `Diproses` — tenant menyiapkan pesanan.
4. `Siap diambil` — dashboard menyediakan aksi menyelesaikan pesanan.
5. `Selesai` — order selesai; waktu selesai dicatat dan rating/saran dapat diberikan.
6. `Dibatalkan` — pesanan ditolak/dibatalkan; alasan dapat disimpan.

Status disimpan sebagai teks pada baseline yang ada. Urutan di atas merangkum aksi yang tampak pada dashboard, bukan berarti setiap transisi bebas dilakukan. Di halaman mahasiswa, `/mahasiswa-status-pesanan` menampilkan status aktif; `/mahasiswa-riwayat` khusus status selesai/dibatalkan. Detail tipe dan pengantaran pada pelacakan guest disediakan oleh RPC `lookup_guest_order_with_queue`.

UI pelacakan Guest dan Mahasiswa menyesuaikan judul/subteks dengan status dan tipe pesanan. Untuk `Diproses`, countdown terhadap `waktu_diinginkan` diperbarui setiap 60 detik tanpa refresh halaman; jika waktu target kosong/tidak valid, target tampilan menggunakan `created_at + 15 menit`. Perubahan status order disinkronkan terpisah melalui Supabase Realtime, dan interval countdown dibersihkan/disinkronkan ulang saat ada update status.

### 7.4 Pembayaran dan WhatsApp

- QRIS adalah pembayaran manual. Unggah bukti tidak otomatis mengonfirmasi dana diterima.
- Tenant memeriksa bukti sebelum menandai pembayaran QRIS terverifikasi/memproses pesanan. Pembayaran tunai dibayar di kasir; aplikasi tidak mengintegrasikan payment gateway atau bukti transaksi tunai.
- Baileys digunakan oleh gateway WhatsApp terpisah. Ketersediaan bergantung pada koneksi gateway, konfigurasi environment, dan sesi WhatsApp.
- Kegagalan pengiriman WA tidak boleh diperlakukan sebagai bukti order tidak tersimpan. Pembeli tetap dapat memakai token dan dashboard.
- `create-guest-order` mencoba mengirim ringkasan order ke pembeli dan detail order baru (termasuk tipe, alamat jika Antar, waktu WIB, metode bayar, item, dan total) ke tenant. Pembatalan tenant mencoba mengirim pesan berjudul “Pesanan Dibatalkan oleh Kantin” melalui `notify-order-rejected`; pembatalan pembeli mencoba mengirim notifikasi melalui `notify-buyer-cancelled`.
- `notify-buyer-cancelled` saat ini mengirim ke nomor pembeli pada order, bukan nomor WhatsApp tenant. Template juga menggunakan judul “Pesanan Dibatalkan oleh Kantin” meski pembeli dapat menjadi pemicu; penerima dan teks notifikasi perlu dikonfirmasi sebelum produksi.
- Registrasi mahasiswa tidak mengirim WhatsApp. Semua notifikasi pesanan tetap bergantung pada gateway/Baileys dan konfigurasi secret yang benar.
- Nomor antrean/status database menjadi sumber data; notifikasi hanya kanal penyampaian.

### 7.5 Tipe Pesanan dan Waktu Diinginkan

- Tipe pesanan adalah `ambil` atau `antar`; nilai default di checkout adalah `ambil`.
- Untuk `antar`, alamat wajib diisi (maksimal 1000 karakter). Untuk `ambil`, alamat disimpan sebagai `NULL`.
- Checkout menyediakan pilihan waktu setiap 15 menit dari 07:00 sampai 23:00 WIB. Default frontend adalah slot 15 menit berikutnya (dengan batas pilihan awal 07:00 dan akhir 23:00).
- Server menyimpan waktu sebagai `timestamptz`; waktu pilihan yang sudah lewat atau sama dengan saat ini diarahkan ke tanggal berikutnya. Nilai ini merupakan estimasi pilihan pembeli, bukan janji waktu tiba atau fitur penjadwalan tenant.
- Dashboard tenant menampilkan tipe, alamat Antar, dan estimasi; notifikasi WhatsApp tenant menyertakan informasi waktu dan tipe pesanan.

### 7.6 Pembatalan dan Chat Realtime

- Pembeli membatalkan lewat RPC `cancel_guest_order(token, alasan)` hanya saat status `Menunggu Verifikasi` atau `Menunggu`. Alasan wajib dan maksimal 500 karakter.
- Tenant dapat membatalkan order miliknya saat status `Menunggu Verifikasi`, `Menunggu`, atau `Diproses`; perubahan status dan alasan ditulis melalui dashboard dengan pembatasan status/tenant, lalu aplikasi mencoba mengirim notifikasi WhatsApp.
- Kegagalan notifikasi WhatsApp tidak membatalkan perubahan status database. Pembatalan pembeli juga memperbarui tampilan status setelah RPC berhasil.
- Chat tersedia dari halaman Cek Pesanan untuk pemegang token dan dari dashboard tenant untuk order aktif. Riwayat dan pengiriman pesan menggunakan RPC; pesan baru menggunakan private Supabase Realtime Broadcast, bukan akses publik `SELECT` langsung ke tabel.
- Panel chat ditampilkan sebagai bottom sheet di mobile dan widget fixed di pojok kanan bawah pada desktop; area header dan input tetap berada di bagian atas/bawah panel.
- Listener chat tetap aktif untuk order yang ditampilkan walaupun panel tertutup. Pesan dari lawan bicara menambah badge unread pada tombol order terkait; membuka panel mereset hitungan. Hitungan hanya state frontend, tidak persisten dan bukan penanda baca lintas perangkat.
- `order_messages` membatasi pesan hingga 1000 karakter. Tenant hanya boleh mengirim sebagai tenant jika akun Auth adalah pemilik tenant order tersebut.
- Token order adalah bearer credential untuk tracking, pembatalan guest, akses riwayat chat, dan langganan channel. Siapa pun yang memperoleh token dapat bertindak sebagai pembeli; jangan membagikannya. Implementasi saat ini belum mengikat token ke identitas pembeli atau membuat tiket guest server-side.

### 7.7 Hardening Database dan Rate Limit

- Migration `20261204000000_enterprise_security.sql` membangun ulang policy RLS dan privilege pada tabel profil, tenant, menu, order, detail order, dan chat; migration juga membuat `security_audit_logs` dan mengaktifkan trigger pencegah eskalasi ID/role profil.
- Migration tersebut membatasi pengiriman chat hingga lima pesan per menit per order dan per peran pengirim, serta membatasi pembuatan order hingga tiga order per menit per nomor telepon yang dinormalisasi.
- Audit log mencatat percobaan perubahan ID/role profil yang dicegah dan pelanggaran rate limit chat. Penolakan RLS tidak otomatis dicatat oleh trigger tabel; kegagalan tersebut memerlukan pemeriksaan log PostgreSQL/Supabase atau `pgaudit`.
- Fase 2a menambahkan `rate_limit_buckets`, RPC `consume_rate_limit`, dan `cleanup_expired_rate_limits()` untuk membatasi `validate-nim`, `validate-nim-password`, `notify-buyer-cancelled`, dan `lookup-guest-order`; Fase 2b menambahkan rate limit pada `create-guest-complaint` serta mencabut INSERT langsung anon ke `complaints`.
- C1 (`20261216000000_decouple_tenant_reviews.sql`) memindahkan primary key review ke `id`, membuat `order_id` nullable dan unique dengan FK `ON DELETE SET NULL`, serta menyimpan snapshot `reviewer_type`, `reviewer_nama`, dan `order_snapshot`; review bertahan saat order direcycle.
- C2 (`20261216000001_recycle_temporary_data.sql`) menyediakan `recycle_temporary_data()` untuk `service_role` dan `admin_recycle_now()` dengan pemeriksaan admin. Job `recycle-temporary-data-weekly` berjalan Minggu 03:00 WIB (`0 20 * * 6` UTC), menghapus guest-ticket orders berstatus final dan guest complaints setelah tujuh hari; `cleanup-rate-limit-hourly` menjalankan cleanup bucket expired setiap jam. Guest NIM orders dan mahasiswa complaints dipertahankan sebagai audit trail; expired ticket cooldowns ikut dibersihkan mingguan.
- Fase 3 memperkaya `security_audit_logs` dengan severity, metadata, user agent, dan actor role; event denial Edge Function terpilih ditampilkan Admin Viewer `/admin/audit-log` dengan filter, pagination, dan Realtime.
- Keberadaan migration di repository tidak membuktikan migration sudah diterapkan atau diuji pada Supabase live. Status deployment, policy, trigger, dan rate limit harus diverifikasi pada project target.

## 8. Alur Bisnis Utama

1. Pembeli membuka beranda, memilih tenant, lalu masuk ke katalog tenant.
2. Pembeli memilih menu, jumlah, dan add-on. Katalog menyimpan keranjang sementara di `sessionStorage`.
3. Pembeli menekan **Lanjut ke Checkout**. `/checkout` memulihkan ringkasan cart berdasarkan tenant.
4. Guest dapat membuat Tiket Tamu melalui `/ambil-tiket-tamu`; tiket berlaku 5 jam dan UI menghapusnya otomatis saat kedaluwarsa tanpa refresh. Server menolak pembuatan tiket berulang selama cooldown 10 menit per fingerprint HMAC IP/User-Agent. Guest tanpa tiket memverifikasi password NIM terdaftar melalui floating modal sebelum nama/nomor profil diisi otomatis; mahasiswa login memakai profil.
5. Pembeli memilih QRIS atau tunai, Ambil atau Antar, dan estimasi waktu WIB. Antar mewajibkan alamat; QRIS mewajibkan bukti transfer.
6. Checkout mengirim data ke Edge Function. Server memvalidasi identitas yang berlaku, tenant, menu, pembayaran, tipe/alamat, dan waktu; menghitung harga/total, mendapatkan antrean, membuat token, lalu menyimpan `orders` dan `order_items`.
7. Sistem mencoba mengirim WhatsApp melalui gateway terpisah dan mengarahkan pembeli ke `/cek-pesanan?token=...`.
8. Tenant memverifikasi bukti QRIS secara manual atau menerima order tunai, lalu memproses hingga siap diambil/selesai. Tenant dan pembeli dapat membatalkan sesuai status yang diizinkan dengan alasan; notifikasi WA merupakan best-effort.
9. Pembeli melacak status secara realtime dan dapat membuka chat dengan tenant. Chat memakai RPC untuk riwayat/pengiriman dan private Broadcast untuk pesan baru. Setelah selesai, pembeli dapat mengirim rating dan saran opsional; detail order tersedia pada riwayat tenant.
10. Setelah alur selesai, guest kembali ke beranda. Mahasiswa yang berasal dari dashboard kembali ke `/mahasiswa-dashboard`; origin dan path katalog disimpan di `sessionStorage` agar link kembali di Checkout/Cek Pesanan tetap kontekstual. Jika storage kosong, berlaku fallback Guest.

## 9. Kebutuhan Nonfungsional

- **Konsistensi dan responsivitas UI:** greeting tenant memakai nama profil dan emoji `🖐️`, greeting mahasiswa `👋`, sedangkan dashboard admin tetap berorientasi operasional; kelas `.emoji` menyediakan fallback font lintas OS. Audit terhadap baseline target sentuh 44 px mencakup 33 file dan mencatat empat kelompok kritis (landing nav 42 px, catalog quantity 32 px, verifikasi NIM sekitar 40 px, tenant nav 42 px) serta enam kelompok menengah (back links, password toggles, pagination, filter, dan empty-state CTAs). Aturan dark mode dashboard tenant berada di luar media query reduced-motion. Regression website Playwright sesudah polish lulus 5/5.
- **Responsif:** alur Guest Tiket, Guest NIM, dan Mahasiswa memiliki UI pelacakan yang responsif; card status membungkus teks dan menata header secara vertikal di mobile serta berjajar pada desktop. Sidebar mahasiswa memakai breakpoint 768 px yang sama pada markup, CSS, dan `matchMedia`; Floating Chat Widget menjadi bottom sheet di mobile dan fixed di pojok kanan bawah pada desktop, dengan tinggi `80dvh`/safe-area untuk mobile dan ukuran desktop sekitar 380×500 px. Tabel tenant dapat digeser secara horizontal; tombol aksi penting memiliki target sentuh minimum 44 px.
- **Aksesibilitas:** kontrol menggunakan label, fokus keyboard, status live yang relevan, dan mempertimbangkan `prefers-reduced-motion`.
- **Keamanan:** jangan mengekspos service-role key ke browser; role dan hak akses database ditegakkan server-side/RLS.
- **Pengujian otomatis:** Playwright E2E mencakup 4 security tests dan 5 website tests. Security suite menguji rate limit, anon complaint yang dikunci, akses Admin Viewer khusus admin, dan pemuatan audit log.
- **Kredensial guest:** tiket 5 jam disimpan di browser dan masa berlakunya diperiksa frontend; cooldown pembuatannya divalidasi server-side. Tiket bukan identitas Auth atau autentikasi server. Token pesanan adalah bearer credential untuk pelacakan, pembatalan, dan chat.
- **Integritas transaksi:** server menghitung harga, subtotal, status tenant, dan kelayakan item sebelum menyimpan order.
- **Ketersediaan:** halaman lacak order tetap bersumber dari database ketika WhatsApp tidak tersedia.
- **SEO:** `Layout.astro` menghasilkan title, description, keywords, canonical path tanpa query string, Open Graph, dan Twitter Card dari props halaman. Sitemap dinamis memuat beranda, halaman publik `/bantuan`, dan katalog tenant ber-slug; tenant yang sedang tutup tetap termasuk karena `status_buka` adalah status operasional, bukan status publikasi. `robots.txt` menunjuk ke sitemap dan melarang crawl route privat.
- **Privasi:** gunakan akun, NIM, nomor, token, QRIS, dan bukti sintetis untuk demonstrasi. Jangan menampilkan data produksi.

## 10. Tech Stack dan Arsitektur

| Komponen | Teknologi / tanggung jawab |
|---|---|
| Frontend | Astro, HTML, JavaScript, Tailwind CSS, komponen dan script Astro. |
| Hosting web | Astro memakai adapter Vercel untuk deployment aplikasi. |
| DNS/edge delivery | Cloudflare dapat digunakan untuk DNS/proxy/CDN di depan domain web sesuai konfigurasi deployment; bukan bagian dari sumber data transaksi. |
| Database | Supabase PostgreSQL, SQL migrations, RPC dan trigger. |
| Auth | Supabase Auth; profil dan role aplikasi berada di `public.profiles`. |
| File | Supabase Storage untuk avatar, gambar menu, QRIS, dan bukti transfer. |
| Akses data | RLS dan privilege Postgres; beberapa operasi guest berjalan melalui Edge Function/RPC terkontrol. |
| Realtime | Supabase Realtime untuk status tenant/pesanan; chat memakai private Broadcast per token order. |
| Serverless | Supabase Edge Functions (Deno/TypeScript) untuk checkout, validasi NIM, pengelolaan akun, dan notifikasi. |
| Operasional otomatis | Ekstensi PostgreSQL `pg_cron` untuk sinkronisasi status tenant tiap menit. |
| WhatsApp | Gateway Node.js terpisah dengan Baileys; Ngrok dapat digunakan sebagai tunnel saat pengembangan lokal. |

### E2E Testing (Playwright)

- Empat security tests dan lima website tests (9 total) terakhir lulus pada 15 Desember 2026.
- Jalankan dari `sikantin-astro/`: `npm run test:e2e`, `npm run test:e2e:security`, `npm run test:e2e:website`, atau `npm run test:e2e:headed`.
- Fixture `humanClick` dan `humanFill` menyediakan simulasi interaksi bertahap; custom Markdown reporter memisahkan laporan security dan website ke `SECURITY/` yang di-gitignore.

## 11. Batasan dan Risiko

- QRIS manual; tidak ada payment gateway atau konfirmasi pembayaran otomatis.
- Tunai hanya mencatat metode bayar dan status awal; aplikasi tidak memverifikasi penerimaan uang tunai.
- Tiket Tamu hanya disimpan di `localStorage`. Frontend memeriksa masa berlaku 5 jam; Edge Function order masih hanya memeriksa bentuk ID tiket dan tidak memverifikasi kedaluwarsa atau kepemilikan tiket di server. Pembuatan tiket dibatasi 10 menit berdasarkan fingerprint IP/User-Agent yang di-HMAC di server.
- **Known Limitation — Verifikasi password Guest NIM:** `validate-nim-password` saat ini hanya menjadi gate di UI checkout. Edge Function `create-guest-order` belum mewajibkan proof token bahwa verifikasi password berhasil, sehingga pemanggil API langsung secara teori dapat melewati modal password. Batasan ini direncanakan untuk ditangani pada fase backend audit, misalnya dengan proof token HMAC berumur singkat dari `validate-nim-password` yang wajib dilampirkan ke `create-guest-order`.
- Token order menjadi bearer credential untuk pelacakan, pembatalan oleh pembeli, dan chat. Jika token bocor, pihak lain dapat mengakses kemampuan guest terkait order; pembatasan akses yang lebih kuat perlu mengikat akses ke identitas pembeli atau kredensial khusus.
- Chat tidak memiliki moderasi, lampiran, atau binding identitas pembeli terpisah. Subscriber yang mengetahui token dapat berlangganan channel order; tenant tetap harus terautentikasi sebagai pemilik untuk mengirim sebagai tenant.
- Badge unread hanya menghitung pesan realtime dari lawan bicara ketika panel tertutup; hitungan tidak tersimpan dan tidak menghitung pesan yang masuk saat browser/offline.
- Kontrol hardening, audit, serta rate limit yang didefinisikan pada `20261204000000_enterprise_security.sql` baru efektif pada database setelah migration diterapkan dan diverifikasi. Trigger tabel tidak dapat mencatat semua penolakan RLS, dan IP yang tercatat dapat berupa alamat proxy atau `NULL`.
- Baileys adalah integrasi WhatsApp tidak resmi dan bergantung pada layanan/sesi eksternal. Perubahan protokol, pemblokiran akun, jaringan, atau gateway dapat memengaruhi notifikasi.
- Email Auth mahasiswa memakai alamat internal sintetis berbasis NIM untuk autentikasi Supabase; aplikasi tidak mengirim email.
- Reset password admin mengatur password menjadi NIM dan mengharuskan mahasiswa menggantinya setelah login. Karena NIM mudah diketahui, mekanisme ini berisiko dan sebaiknya diganti dengan kredensial sementara acak untuk produksi.
- Scheduler memerlukan `pg_cron`, izin, dan migration diterapkan pada proyek Supabase.
- Penomoran antrean ditentukan per tenant/tanggal WIB, bukan antrean kampus global.
- Jadwal saat ini berulang tiap hari tanpa kalender libur, hari khusus, atau jadwal mingguan.
- Baseline DDL core tables tidak seluruhnya tersedia di repository. Tipe/FK/constraint aktual core table perlu dicocokkan dengan database Supabase sebelum restore/migrasi.
- Policies yang dibuat langsung pada Supabase Dashboard tidak otomatis tercatat dalam repository dan perlu diaudit saat deployment.
- Bucket `bukti-transfer` memiliki akses baca publik pada migration repository. URL bukti yang tersebar dapat diakses tanpa token order; jangan memakai bukti nyata untuk demo dan evaluasi akses Storage pada Supabase live sebelum produksi.
- Dashboard admin belum memiliki aksi verifikasi pembayaran; verifikasi berjalan dari dashboard pemilik tenant.

## 12. Di Luar Ruang Lingkup

- Pembayaran otomatis, settlement, refund otomatis, dan rekonsiliasi QRIS.
- Pembayaran tunai terverifikasi otomatis dan bukti penerimaan kasir.
- Kalender libur atau jadwal operasional berbeda per hari.
- Sistem reward/poin produksi (dashboard dapat menampilkan dummy).
- Penggantian gateway WhatsApp, implementasi Baileys, atau pembuatan ulang sesi.
- Klaim bahwa WhatsApp pasti terkirim pada setiap order.
- Verifikasi pembayaran dari dashboard admin sebelum fitur tersebut benar-benar diimplementasikan.

## 13. Kriteria Penerimaan

### Pembeli

- Guest dapat checkout menggunakan Tiket Tamu browser aktif atau NIM yang terdaftar, memilih QRIS/tunai, Ambil/Antar, estimasi WIB, dan menerima token serta antrean bila valid.
- Tiket Guest berlaku 5 jam, dihapus dan UI diperbarui tanpa refresh saat expiry; pembuatan ulang sebelum cooldown server 10 menit ditolak dengan durasi tunggu yang jelas.
- Checkout NIM Guest meminta verifikasi password akun mahasiswa; hanya setelah verifikasi berhasil nama dan nomor HP profil terisi otomatis. NIM yang diubah setelah verifikasi harus diverifikasi ulang.
- Pembayaran QRIS mewajibkan bukti transfer; tunai tidak meminta file bukti dan menghasilkan status awal `Menunggu`.
- Tiket Tamu mengisi nama dan nomor checkout selama belum kedaluwarsa di browser; dokumentasi dan UI tidak boleh menyatakan tiket tersebut diverifikasi server.
- Detail order menampilkan add-on terpilih dan harga tambahannya di bawah nama menu.
- Pesanan dapat dicari melalui token dan menunjukkan status yang tersimpan.
- Saat lookup, skeleton tampil selama pemuatan, card menyertakan penanda hijau “Pesanan berhasil ditemukan” saat berhasil, dan lookup menampilkan error merah saat gagal. Status sukses tidak ditampilkan sebagai banner terpisah.
- Teks status Guest/Mahasiswa menyesuaikan fase dan tipe pesanan; countdown `Diproses` diperbarui tanpa refresh setiap 60 detik dengan fallback target `created_at + 15 menit`. Timer tidak boleh bertumpuk dengan pembaruan Realtime.
- Alur pelacakan Guest Tiket, Guest NIM, dan Mahasiswa tetap mudah digunakan pada viewport mobile maupun desktop; teks panjang tidak terpotong.
- Tombol salin token berada di dalam input, memberikan centang hijau sementara setelah salin berhasil, dan mempertahankan input token yang dapat diedit.
- Chat order tampil sebagai bottom sheet pada mobile dan widget pojok kanan bawah pada desktop.
- Pembeli dapat membatalkan order pada status awal yang diizinkan melalui RPC dan alasan wajib; notifikasi WA pembeli bersifat best-effort.
- Pembeli dapat membuka chat, memuat riwayat melalui RPC, dan menerima pesan baru melalui private Realtime Broadcast.
- Pesan masuk dari lawan bicara saat chat tertutup menaikkan badge unread yang sesuai; membuka chat mereset badge. Hitungan tidak bertahan setelah halaman dimuat ulang.
- Halaman utama, dashboard, tabel, sidebar, dan panel chat telah diuji untuk penggunaan mobile dan desktop; target pengujian harus mencakup viewport sempit dan breakpoint sidebar 768 px.
- Mahasiswa login dapat auto-fill profil, melihat favorit/riwayat, dan memberi rating serta saran opsional setelah selesai.
- Mahasiswa login dapat membuat tiket, membaca hanya tiket dan balasan miliknya, serta melihat balasan Admin baru tanpa refresh melalui Supabase Realtime. Guest dapat mengirim laporan melalui `/bantuan`, tetapi tidak mendapat inbox atau balasan langsung.

### Tenant

- Tenant hanya dapat mengakses pesanan/operasional tenant miliknya.
- Bukti QRIS tersedia untuk pemeriksaan manual.
- Pesanan menampilkan badge Ambil/Antar, alamat Antar, estimasi waktu dan metode pembayaran.
- Tenant dapat mengubah status order sesuai alur dashboard dan melakukan override manual buka/tutup.
- Tenant dapat membatalkan order yang masih `Menunggu Verifikasi`, `Menunggu`, atau `Diproses` dengan alasan serta mencoba mengirim notifikasi WhatsApp kepada pembeli.
- Tenant dapat membuka chat pada order aktif; pengiriman sebagai tenant harus lolos pemeriksaan pemilik tenant.
- Ringkasan penjualan dapat difilter ke Hari Ini, 7 Hari Terakhir, atau Bulan Ini berdasarkan `created_at` dan tanggal WIB. Pendapatan mengecualikan order yang dibatalkan.
- Riwayat order selesai menampilkan antrean, mahasiswa, menu/add-on, total, rating, saran, dan tanggal selesai bila tersedia.
- Setelah perubahan status berhasil, data order/menu dan angka statistik dimuat ulang. Dashboard di tab lain memperbarui order dari event Realtime `INSERT`, `UPDATE`, dan `DELETE` tenant terkait; event review juga menyegarkan riwayat.
- Status otomatis menghormati jadwal WIB dan override sampai jadwal berikutnya.

### Admin

- Admin dapat membuat mahasiswa menggunakan NIM dan nama; password awal diatur sama dengan NIM tanpa pengiriman email/WhatsApp.
- Setelah login, mahasiswa diarahkan untuk mengganti password awal melalui Profil.
- Reset password hanya dapat dipanggil oleh admin dan targetnya hanya mahasiswa.
- Reset menetapkan password menjadi NIM dan mengaktifkan metadata agar mahasiswa diarahkan menggantinya melalui Profil.
- Panel admin menyediakan CRUD tenant/menu dan field jadwal; verifikasi pembayaran dicatat sebagai tindakan tenant saat ini.
- Route Admin berbagi `AdminShell.astro`; halaman Dashboard, User, Tenant, Menu, Pantau Pesanan, Laporan Keuangan, dan Laporan Keluhan dapat diakses melalui route terpisah.
- Dashboard admin menampilkan hitungan order `Menunggu Verifikasi`/`Menunggu`, `Diproses`, `Selesai`, dan `Dibatalkan`; setiap kartu menaut ke `/admin/pantau-pesanan`. Halaman Pantau Pesanan menampilkan tabel order dengan filter status/tenant dan memperbarui daftar saat event Realtime `orders` diterima.
- Laporan keuangan hanya menghitung pesanan berstatus `Selesai`, menampilkan jumlah order serta pendapatan per tanggal WIB/tenant dan rincian antrean per order, dengan filter tenant/periode dan ekspor CSV.
- Rentang laporan memakai WIB: hari ini/kemarin adalah hari kalender, “Minggu Lalu” adalah Senin–Minggu sebelumnya, “Bulan Lalu” adalah tanggal 1 hingga akhir bulan sebelumnya, dan “1 Tahun Lalu” adalah 1 Januari–31 Desember tahun kalender sebelumnya.
- Migration `20261213000000_admin_complaints_inbox.sql` membuat tabel `complaints` dan `complaint_replies`; `20261213000001_student_complaint_replies.sql` membatasi insert tiket mahasiswa ke status `Baru`, memberi mahasiswa akses baca hanya ke balasan tiketnya, dan mengaktifkan Realtime pada balasan. Migration `20261215000002_guest_complaint_rate_limit.sql` mencabut insert langsung anon; form `/bantuan` kini mengirim laporan Guest lewat Edge Function ber-rate-limit dan tetap one-way. `/mahasiswa-pusat-bantuan` menyediakan form tiket, riwayat, detail, dan balasan Admin realtime. Admin mengelola inbox pada `/admin/laporan-keluhan`.

### Teknis

- Build Astro lulus.
- [ ] `npm run test:e2e` lulus 9/9 (4 security tests dan 5 website tests).
- Migration database terpasang dan cron job berjalan pada Supabase target.
- Migration chat, RPC, policy private Broadcast, dan alur chat diuji pada project Supabase target; keberadaan berkas migration di repository saja tidak membuktikan konfigurasi live.
- Migration hardening `20261204000000_enterprise_security.sql` harus diverifikasi pada database target; validasi mencakup policy/grant efektif, trigger profil/order, rate limit order/chat, serta keterbatasan audit penolakan RLS.
- Edge Function pendaftaran mahasiswa dan gateway WhatsApp diuji pada proyek Supabase yang memiliki secret dan konfigurasi runtime sesuai domain aplikasi.
- `/sitemap.xml` dapat diakses publik dengan URL/key anon dan mencantumkan halaman publik tanpa login/dashboard; policy baca publik `tenants` tersedia.
- Skenario QRIS/WA tidak berubah hanya karena perubahan dokumentasi atau UI.
