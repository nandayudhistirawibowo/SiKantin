# Product Requirements Document (PRD) — SiKantin UYM

**Produk:** SiKantin UYM — Sistem Informasi Kantin Universitas Yatsi Madani

**Jenis dokumen:** Ringkasan kebutuhan produk dan kondisi implementasi

**Audiens:** Tim produk, frontend, backend, QA, operator kampus, dan presenter

**Status:** Menggambarkan aplikasi dan migrasi yang tersedia di repository. Bagian yang belum tersedia ditandai secara eksplisit, bukan diasumsikan sudah berjalan.

## 1. Ringkasan Produk

SiKantin UYM adalah aplikasi web untuk menemukan tenant kantin kampus, melihat katalog menu, membuat pesanan, dan mengikuti status pesanan. Pengunjung dapat memilih menu di katalog lalu melanjutkan ke halaman Checkout terpisah sebagai guest; mahasiswa yang login memperoleh checkout dengan data profil, favorit, riwayat, dan akses untuk memberi rating serta saran opsional setelah pesanan selesai. Tenant menangani pesanan dan operasional kantinnya. Admin mengelola akun, tenant, menu, dan jadwal.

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
| Admin | Mengelola data platform dan membantu pemulihan akun mahasiswa. | Dashboard CRUD pengguna/tenant/menu, konfigurasi jadwal, dan Edge Function reset password. |

## 6. Ruang Lingkup Fitur per Role

### 6.1 Mahasiswa / Pengunjung Guest

- Melihat katalog tenant, lokasi, status buka/tutup, rating, dan kisaran harga yang tersedia.
- Membuka katalog menu per tenant; mencari, menyaring kategori, mengurutkan harga, memilih jumlah, dan add-on.
- Keranjang katalog disimpan sementara di `sessionStorage` dan dibawa ke `/checkout?tenant=[slug]`; data cart ditampilkan sebagai ringkasan agar pembeli tidak memilih menu ulang.
- Membuat Tiket Tamu dari halaman `/ambil-tiket-tamu` dengan nama lengkap dan nomor HP/WhatsApp.
- Tiket browser `sikantin_guest_ticket` berlaku 24 jam; Checkout otomatis menggunakan nama dan nomor HP dari tiket yang masih berlaku, dan menyembunyikan NIM.
- Tanpa tiket tamu yang berlaku, Guest mengisi NIM dan nomor HP/WhatsApp secara manual seperti alur sebelumnya.
- Memilih tipe pesanan Ambil di Tempat atau Di Antar; pilihan Di Antar mewajibkan alamat pengantaran.
- Mengunggah bukti pembayaran QRIS sesuai batas format/ukuran aplikasi.
- Melihat konfirmasi, nomor pesanan, nomor antrean, dan token.
- Membuka halaman **Cek Pesanan** dengan token untuk melihat item, total, status, dan pembaruan realtime.
- Memberi rating tenant dan saran/masukan opsional setelah pesanan berstatus selesai.

### 6.2 Mahasiswa Login

- Login memakai NIM dan password; alamat Auth dibentuk dengan pola `[NIM]@uym.ac.id`.
- Akun mahasiswa baru dibuat admin menggunakan NIM dan nama; password Auth awal sama dengan NIM. Pendaftaran tidak meminta nomor WhatsApp dan tidak mengirim email maupun WhatsApp.
- Login mendeteksi metadata `is_temp_password` dan mengarahkan mahasiswa ke Profil untuk mengganti password melalui Supabase Auth `updateUser`.
- Jika lupa password, mahasiswa menghubungi admin untuk reset manual; tautan reset email tidak digunakan.
- Memperbarui profil, nomor HP, avatar, dan password.
- Memilih tenant favorit dan melihatnya di dashboard.
- Checkout dengan data NIM dan nomor HP dari profil terisi otomatis. Profil harus memenuhi validasi sebelum checkout.
- Melihat maksimal tiga pesanan terbaru di dashboard serta daftar riwayat penuh.
- Memberi rating tenant dan saran/masukan opsional setelah pesanan selesai melalui token order.

### 6.3 Pemilik Tenant

- Login ke dashboard dan hanya mengelola data tenant yang terkait dengan akunnya.
- Melihat ringkasan pendapatan dan jumlah pesanan dengan filter Hari Ini, 7 Hari Terakhir, atau Bulan Ini. Periode menggunakan `created_at` berdasarkan tanggal WIB; pendapatan tidak mencakup pesanan dibatalkan.
- Melihat pesanan baru, detail order, pesanan yang perlu diproses, pesanan siap diambil, dan riwayat order selesai beserta menu/add-on, rating, dan saran pelanggan.
- Memeriksa detail pesanan serta bukti pembayaran QRIS yang diunggah.
- Untuk pesanan QRIS, melakukan tindakan verifikasi manual pada dashboard tenant: menerima ke proses atau menolak dengan alasan.
- Mengubah status order melalui kontrol dashboard: status proses, siap diambil, dan selesai sesuai status awal.
- Mengelola ketersediaan dan informasi menu tenant pada cakupan akses yang diberikan aplikasi.
- Membuka/menutup tenant secara manual. Jika jadwal tersedia, status manual berlaku sampai perubahan jadwal berikutnya.
- Melihat pembaruan status pesanan dan status operasional melalui realtime.

### 6.4 Admin

- Mengelola data pengguna, termasuk mahasiswa dan pemilik tenant.
- Mendaftarkan mahasiswa dengan NIM dan nama; password awal diatur sama dengan NIM.
- Mengelola tenant, pemilik, kontak, QRIS, serta jam buka/tutup.
- Mengelola menu, harga, ketersediaan, gambar, dan add-on.
- Memicu reset password mahasiswa melalui Edge Function `admin-reset-password`; endpoint memverifikasi role admin dan hanya menerima target ber-role mahasiswa.
- Reset admin menetapkan password menjadi NIM dan mengembalikan nilainya di respons; NIM mudah diketahui, sehingga kredensial ini berisiko dan mahasiswa harus segera menggantinya.
- **Batasan verifikasi pembayaran:** implementasi yang tersedia menempatkan tindakan verifikasi bukti QRIS di dashboard tenant. Dashboard admin belum menyediakan tindakan verifikasi pembayaran. Jangan mempresentasikan verifikasi pembayaran sebagai fitur admin yang sudah tersedia.
- Melihat ringkasan data yang tersedia pada dashboard.

## 7. Aturan Produk dan Operasional

### 7.1 Jadwal Tenant

- `jam_buka` dan `jam_tutup` menggunakan tipe `time` dan zona interpretasi `Asia/Jakarta` (WIB).
- Jadwal berulang setiap hari; belum ada konfigurasi hari operasional atau hari libur.
- Jam buka lebih kecil dari jam tutup berarti rentang pada hari yang sama dengan awal inklusif dan akhir eksklusif.
- Jam tutup lebih kecil dari jam buka berarti jadwal melintasi tengah malam.
- Jam yang sama ditolak; kedua kolom harus sama-sama terisi atau sama-sama kosong.
- `pg_cron` menjalankan sinkronisasi setiap menit. Perubahan status dapat terlambat hingga satu interval scheduler.
- Override manual disimpan di `override_until` dan dipertahankan hingga batas jadwal buka/tutup berikutnya. Setelah itu scheduler menerapkan status sesuai jadwal.
- Tanpa jadwal, scheduler tidak memiliki rentang untuk dihitung; tenant tetap dapat mengubah status manual.
- Mengubah jadwal melalui panel admin menghapus override aktif agar konfigurasi terbaru berlaku.

### 7.2 Order dan Antrean

- Order dibuat melalui Edge Function yang memvalidasi tenant buka, NIM yang terdaftar, profil login bila ada, menu tersedia, add-on yang sah, kuantitas, harga, bukti transfer, dan total.
- Edge Function memvalidasi tipe pesanan dan alamat untuk delivery; `tipe_pesanan` serta `alamat_antar` tersimpan pada baris `orders`.
- Nilai harga dan subtotal dihitung dari data yang dibaca server, bukan dipercaya dari browser.
- Nomor antrean dibuat oleh fungsi database per tenant dan tanggal lokal WIB, misalnya `A-01`; counter dimulai kembali pada tanggal berikutnya.
- Token order adalah kredensial pelacakan. Token tidak boleh dibagikan secara publik.
- Checkout guest yang aktif saat ini menggunakan QRIS dan status awal `Menunggu Verifikasi`.
- Saat status order berubah menjadi `Selesai`, trigger mengisi `completed_at`; order lama yang telah selesai di-backfill oleh migration.
- Rating dan saran disimpan melalui RPC yang memvalidasi token dan status selesai. Saran opsional dibatasi maksimal 1000 karakter.

### 7.3 Status Pesanan

Status yang dijumpai pada implementasi saat ini:

1. `Menunggu Verifikasi` — order QRIS menunggu pemeriksaan tenant; dashboard menyediakan aksi verifikasi ke `Diproses` atau pembatalan dengan alasan.
2. `Menunggu` — dashboard menyediakan aksi menerima pesanan ke `Diproses`.
3. `Diproses` — tenant menyiapkan pesanan.
4. `Siap diambil` — dashboard menyediakan aksi menyelesaikan pesanan.
5. `Selesai` — order selesai; waktu selesai dicatat dan rating/saran dapat diberikan.
6. `Dibatalkan` — pesanan ditolak/dibatalkan; alasan dapat disimpan.

Status disimpan sebagai teks pada baseline yang ada. Urutan di atas merangkum aksi yang tampak pada dashboard, bukan berarti setiap transisi bebas dilakukan.

### 7.4 Pembayaran dan WhatsApp

- QRIS adalah pembayaran manual. Unggah bukti tidak otomatis mengonfirmasi dana diterima.
- Tenant memeriksa bukti sebelum menandai pembayaran terverifikasi/memproses pesanan.
- Baileys digunakan oleh gateway WhatsApp terpisah. Ketersediaan bergantung pada koneksi gateway, konfigurasi environment, dan sesi WhatsApp.
- Kegagalan pengiriman WA tidak boleh diperlakukan sebagai bukti order tidak tersimpan. Pembeli tetap dapat memakai token dan dashboard.
- `create-guest-order` mencoba mengirim ringkasan order ke nomor pembeli dan notifikasi order baru ke nomor tenant. Penolakan order mencoba mengirim alasan ke nomor pembeli melalui `notify-order-rejected`.
- Registrasi mahasiswa tidak mengirim WhatsApp. Semua notifikasi pesanan tetap bergantung pada gateway/Baileys dan konfigurasi secret yang benar.
- Nomor antrean/status database menjadi sumber data; notifikasi hanya kanal penyampaian.

## 8. Alur Bisnis Utama

1. Pembeli membuka beranda, memilih tenant, lalu masuk ke katalog tenant.
2. Pembeli memilih menu, jumlah, dan add-on. Katalog menyimpan keranjang sementara di `sessionStorage`.
3. Pembeli menekan **Lanjut ke Checkout**. `/checkout` memulihkan ringkasan cart berdasarkan tenant.
4. Guest membuat Tiket Tamu terlebih dahulu atau mengisi NIM pada Checkout; mahasiswa login memakai data profil yang diisi otomatis. Pembeli memilih Ambil atau Antar; pilihan Antar mewajibkan alamat. Untuk QRIS, pembeli mengunggah bukti pembayaran.
5. Halaman Checkout mengirim informasi order, pilihan tipe pesanan, alamat (jika diantar), dan bukti QRIS (jika dipilih) ke Edge Function. Edge Function melakukan validasi ulang ke Supabase.
6. Server menghitung harga dan total, membuat token, mendapatkan nomor antrean, lalu menyimpan `orders` dan `order_items`.
7. Sistem mencoba mengirim WhatsApp melalui gateway terpisah dan mengarahkan pembeli ke `/cek-pesanan?token=...`.
8. Tenant memeriksa bukti pembayaran secara manual, menerima/menolak order, lalu memperbarui status hingga siap diambil/selesai.
9. Pembeli melacak order melalui token dan realtime. Setelah selesai, pembeli dapat mengirim rating bintang dan saran opsional; waktu selesai, menu, total, dan feedback tersedia pada riwayat tenant. Setelah menyelesaikan alur, guest kembali ke beranda dan mahasiswa yang berasal dari dashboard kembali ke dashboard.

## 9. Kebutuhan Nonfungsional

- **Responsif:** halaman publik dan dashboard harus dapat digunakan pada viewport mobile dan desktop.
- **Aksesibilitas:** kontrol menggunakan label, fokus keyboard, status live yang relevan, dan mempertimbangkan `prefers-reduced-motion`.
- **Keamanan:** jangan mengekspos service-role key ke browser; role dan hak akses database ditegakkan server-side/RLS.
- **Integritas transaksi:** server menghitung harga, subtotal, status tenant, dan kelayakan item sebelum menyimpan order.
- **Ketersediaan:** halaman lacak order tetap bersumber dari database ketika WhatsApp tidak tersedia.
- **SEO:** `Layout.astro` menghasilkan title, description, keywords, canonical path tanpa query string, Open Graph, dan Twitter Card dari props halaman. Sitemap dinamis hanya memuat beranda dan katalog tenant ber-slug yang dapat diakses publik; tenant yang sedang tutup tetap termasuk karena `status_buka` adalah status operasional, bukan status publikasi. `robots.txt` menunjuk ke sitemap dan melarang crawl route privat.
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
| Realtime | Supabase Realtime untuk status tenant dan pesanan. |
| Serverless | Supabase Edge Functions (Deno/TypeScript) untuk checkout, validasi NIM, pengelolaan akun, dan notifikasi. |
| Operasional otomatis | Ekstensi PostgreSQL `pg_cron` untuk sinkronisasi status tenant tiap menit. |
| WhatsApp | Gateway Node.js terpisah dengan Baileys; Ngrok dapat digunakan sebagai tunnel saat pengembangan lokal. |

## 11. Batasan dan Risiko

- QRIS manual; tidak ada payment gateway atau konfirmasi pembayaran otomatis.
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
- Kalender libur atau jadwal operasional berbeda per hari.
- Sistem reward/poin produksi (dashboard dapat menampilkan dummy).
- Penggantian gateway WhatsApp, implementasi Baileys, atau pembuatan ulang sesi.
- Klaim bahwa WhatsApp pasti terkirim pada setiap order.
- Verifikasi pembayaran dari dashboard admin sebelum fitur tersebut benar-benar diimplementasikan.

## 13. Kriteria Penerimaan

### Pembeli

- Guest dapat menelusuri tenant/menu, mengisi identitas, mengunggah bukti, dan menerima token serta antrean bila checkout valid.
- Detail order menampilkan add-on terpilih dan harga tambahannya di bawah nama menu.
- Pesanan dapat dicari melalui token dan menunjukkan status yang tersimpan.
- Penolakan order mencoba mengirim alasan ke nomor pembeli (`orders.phone`) dengan template penolakan yang ditentukan; gagalnya WA tidak membatalkan order.
- Mahasiswa login dapat auto-fill profil, melihat favorit/riwayat, dan memberi rating serta saran opsional setelah selesai.

### Tenant

- Tenant hanya dapat mengakses pesanan/operasional tenant miliknya.
- Bukti QRIS tersedia untuk pemeriksaan manual.
- Tenant dapat mengubah status order sesuai alur dashboard dan melakukan override manual buka/tutup.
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

### Teknis

- Build Astro lulus.
- Migration database terpasang dan cron job berjalan pada Supabase target.
- Edge Function pendaftaran mahasiswa dan gateway WhatsApp diuji pada proyek Supabase yang memiliki secret dan konfigurasi runtime sesuai domain aplikasi.
- `/sitemap.xml` dapat diakses publik dengan URL/key anon dan mencantumkan halaman publik tanpa login/dashboard; policy baca publik `tenants` tersedia.
- Skenario QRIS/WA tidak berubah hanya karena perubahan dokumentasi atau UI.
