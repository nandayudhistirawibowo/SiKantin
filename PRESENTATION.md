# Panduan Presentasi SiKantin UYM

> **Pembaruan terakhir: 15 Desember 2026** — milestone keamanan dan Playwright E2E.

Panduan ini membantu tim mempresentasikan produk dalam sekitar **7–10 menit**. Spesifikasi kebutuhan ada di [PRD.md](./PRD.md), alur sistem pada [FLOWCHART.md](./FLOWCHART.md), struktur data/RLS pada [DATABASE.md](./DATABASE.md), dan pembagian anggota tim pada [ROLES.md](./ROLES.md).

## 1. Tujuan Presentasi

Tunjukkan masalah pemesanan kantin, peragakan alur pembeli sampai tenant, lalu jelaskan bagaimana database, validasi server-side, token, antrean, realtime, dan WhatsApp mendukung proses.

**Narasi pembuka yang disarankan:**

> “SiKantin UYM membantu mahasiswa Universitas Yatsi Madani menemukan menu kantin dan memesan lebih awal, baik sebagai guest maupun mahasiswa login. Tenant mengelola pesanan, verifikasi bukti QRIS, dan status melalui dashboard; token dan database tetap menjadi sumber informasi order, sedangkan WhatsApp hanya kanal tambahan. Pembayaran QRIS masih diperiksa manual, Baileys bukan API resmi, dan konfigurasi Supabase live harus diverifikasi sebelum menyatakan seluruh kontrol produksi aktif.”

## 2. Persiapan Demo

### Akun dan data

- Akun demo peran mahasiswa, tenant, dan admin.
- Mahasiswa memiliki NIM demo; password awalnya adalah NIM dan telah diganti pada akun yang dipakai untuk demo.
- Satu tenant demo dengan jam operasional, menu tersedia dan habis, add-on opsional, harga, serta gambar QRIS demo. Pastikan migration `20261204000002_public_menu_stock_visibility.sql` sudah diterapkan pada Supabase demo agar kedua status dapat ditampilkan.
- Satu order demo yang statusnya dapat dilanjutkan dari `Menunggu Verifikasi` ke status berikutnya.
- Satu Tiket Tamu aktif yang baru dibuat pada browser demo; masa berlaku 5 jam dihitung oleh frontend. Cooldown pembuatan 10 menit memerlukan migration dan Edge Function sudah diterapkan.
- Siapkan waktu target pesanan yang dekat dengan waktu demo agar countdown status dapat diperagakan tanpa menunggu lama.
- Dua sesi browser untuk pembeli dan pemilik tenant, dengan order aktif yang punya tombol chat dan badge unread.
- Order sintetis terpisah untuk demonstrasi pembatalan pembeli, pembatalan tenant, dan chat. Siapkan konteks tenant login dan token order demo yang cocok tanpa menampilkannya ke proyektor.
- Satu order demo selesai agar rating, feedback opsional, ringkasan pembeli, dan riwayat tenant dapat diperagakan.
- Token demo untuk halaman Cek Pesanan.
- Bukti QRIS sintetis bila mendemokan QRIS; jangan gunakan transaksi/bukti asli. Siapkan juga order tunai untuk menunjukkan checkout tanpa unggah bukti.

### Infrastruktur

- Pastikan aplikasi web dan Supabase target dapat diakses.
- Pastikan Realtime tersedia bila ingin memperlihatkan perubahan langsung.
- Untuk demo stok katalog, terapkan migration `20261204000004_menu_items_realtime.sql` dan verifikasi `public.menu_items` tercantum pada publication `supabase_realtime` di proyek demo.
- Untuk demo Chat Realtime, migration `20261203000003_order_messages_chat.sql` harus diterapkan dan policy private channel/RPC harus berfungsi pada Supabase demo. Siapkan pembeli dan pemilik tenant dalam dua sesi browser.
- Untuk memperagakan Unread Badge, pastikan kedua sesi sudah berlangganan, panel penerima ditutup sebelum pesan dikirim, lalu buka panel untuk menunjukkan counter direset.
- Jika mempresentasikan rate limit/audit dari migration `20261204000000_enterprise_security.sql`, pastikan migration dan grants/policy terkait telah diverifikasi pada project demo; jangan menganggap file migration berarti kontrol sudah aktif.
- Migration pembatalan `20261203000001_cancel_guest_order.sql` serta Edge Functions `notify-buyer-cancelled` dan `notify-order-rejected` perlu tersedia bila akan mendemokan notifikasinya.
- Untuk demo pengiriman WA, gateway dan sesi uji harus sudah aktif. Jangan melakukan login ulang atau mengubah sesi Baileys di tengah presentasi.
- Akun mahasiswa demo memakai NIM sebagai password awal. Siapkan password baru untuk menggantinya melalui Profil; tidak ada email aktivasi atau reset password.
- Fitur jadwal otomatis memerlukan migration sudah diterapkan dan job `pg_cron` berjalan.
- Siapkan data order pada periode yang berbeda bila ingin memperlihatkan filter statistik tenant.
- Pastikan migration feedback/Realtime telah diterapkan pada proyek demo. Repository bukan dump live; verifikasi publication, policy, dan job di Supabase target.
- Untuk menampilkan sitemap, pastikan migration yang memberi akses baca publik ke `tenants` sudah diterapkan dan `PUBLIC_SUPABASE_URL` serta `PUBLIC_SUPABASE_ANON_KEY` tersedia di deployment.
- Untuk demo UI Antar pada halaman cek pesanan, pastikan migration `20261204000001_guest_order_delivery_details.sql` sudah diterapkan agar RPC mengembalikan `tipe_pesanan`, `alamat_antar`, dan `waktu_diinginkan`.
- Siapkan video/screenshot atau order cadangan bila koneksi, Realtime, atau WA lambat.

### Keamanan presentasi

- Gunakan data sintetis, bukan NIM, telepon, token, bukti pembayaran, email, atau kredensial pengguna nyata.
- Jangan menampilkan service-role key, secret `WA_API_KEY`, konfigurasi environment, isi sesi Baileys, QR login WhatsApp, atau URL publik bukti pembayaran.
- Password awal dan password hasil reset admin sama dengan NIM dan mudah ditebak. Jangan menampilkan atau menggunakan NIM asli saat demo; gunakan akun uji dan segera ganti password setelah login.

## 3. Alur Demo Langkah demi Langkah

> **Milestone 16 Desember 2026:** demo mencakup Panduan Peran, katalog Mode Preview, dashboard pesanan aktif, token warning, dan penghapusan keluhan admin.

| Waktu | Langkah | Yang diperagakan | Narasi / poin utama |
|---|---|---|---|
| 0:00–0:30 | Beranda dan Panduan Peran | Buka `/` dalam sesi first visit; tunjukkan empat kartu Pemilik Tenant, Mahasiswa, Tamu dengan NIM, dan Tamu Umum. | “Panduan membantu pengguna memilih jalur yang sesuai. Pilihan ‘Jangan tampilkan lagi’ disimpan di browser, bukan sebagai data akun.” |
| 0:30–1:15 | Katalog dan Mode Preview | Dengan sesi pemilik tenant, buka katalog publik miliknya; tunjukkan hero cover, banner Mode Preview, kontrol cart yang disembunyikan, dan link kembali ke dashboard. | “Pemilik dapat melihat tampilan katalog publik tanpa membuat order; pengunjung lain tetap menggunakan katalog untuk memesan.” |
| 1:15–2:25 | Tiket Tamu dan Checkout | Tunjukkan pembuatan tiket dengan data sintetis; bila mendemokan Guest NIM, verifikasi password lewat floating modal. Jelaskan jalur QRIS/tunai dan Ambil/Antar. | “Tiket berlaku 5 jam dengan cooldown 10 menit per fingerprint HMAC. Guest NIM memverifikasi password melalui `validate-nim-password`; QRIS masih diperiksa manual.” |
| 2:25–2:55 | Token warning dan pelacakan | Setelah checkout demo, tunjukkan banner kuning di `/cek-pesanan`, tombol salin token dan dismiss, lalu status, nomor antrean, serta countdown. | “Banner mengingatkan pengguna menyimpan token setelah order. Token adalah bearer credential; jangan tampilkan token nyata saat demo.” |
| 2:55–3:45 | Dashboard tenant | Tunjukkan kartu **Pesanan Aktif Sekarang** dan status berjalan, lalu buka Pesanan, Menu Saya, Riwayat, dan Profil Toko melalui `TenantShell`. Perlihatkan update realtime pada sesi kedua bila siap. | “Dashboard memisahkan antrean aktif dari riwayat dan menyajikan aksi operasional secara langsung; lima halaman berbagi navigasi responsif.” |
| 3:45–4:15 | Pembatalan pembeli | Pada order sintetis berstatus `Menunggu Verifikasi` atau `Menunggu`, batalkan dari Cek Pesanan dengan alasan. | “Pembeli hanya dapat membatalkan pada status awal tertentu. Notifikasi WA dicoba setelah pembatalan dan bukan syarat keberhasilan status.” |
| 4:15–5:00 | Chat Realtime dan Unread Badge | Buka order di halaman pembeli dan dashboard tenant pada dua sesi. Kirim pesan dan tunjukkan badge unread saat panel penerima tertutup. | “Riwayat dan pengiriman memakai RPC; pesan baru menggunakan private Broadcast. Badge direset saat panel dibuka.” |
| 5:00–5:30 | Rating dan riwayat | Tunjukkan order selesai yang sudah disiapkan, rating/masukan, dan riwayat tenant. | “Rating bersifat opsional dan hanya dapat dikirim setelah order selesai.” |
| 5:30–6:05 | Login mahasiswa | Dari `/mahasiswa-dashboard`, buka katalog lalu checkout dan Cek Pesanan; tunjukkan tombol kembali menuju dashboard. | “Origin dan path katalog disimpan di `sessionStorage`; tombol kembali/redirect selesai mengikuti alur Mahasiswa.” |
| 6:05–7:35 | Admin operasional, keluhan, dan audit | Tunjukkan AdminShell, laporan keuangan, Pantau Pesanan, lalu buka inbox keluhan pada dua tab admin. Hapus tiket demo setelah konfirmasi dan perlihatkan tab kedua ikut refresh. Buka `/admin/audit-log` jika waktu tersedia. | “Penghapusan keluhan memerlukan konfirmasi, menghapus balasan melalui cascade, dan disebarkan melalui Realtime. Audit viewer hanya menampilkan event keamanan terpilih.” |
| 7:35–8:00 | Batasan dan penutup | Jelaskan risiko token/tiket dan dependensi eksternal; nyatakan konfigurasi Supabase live harus diverifikasi. | “Sebagian alur bergantung pada Supabase dan gateway; repository tidak membuktikan konfigurasi produksi.” |

### Jalur demo singkat (3–4 menit)

Beranda → buat Tiket Tamu → katalog → `/checkout` (tunjukkan tipe pesanan, jam, dan metode bayar) → Cek Pesanan → chat dengan tenant. Gunakan order demo yang telah disiapkan untuk pembatalan. Jelaskan bahwa tiket berlaku di browser, QRIS manual, token bersifat rahasia, dan WA adalah notifikasi tambahan; jangan menunggu transaksi atau pesan sungguhan.

## 4. Poin Penting untuk Dosen/Teman

### Problem solving

- Informasi tenant/menu terpusat di satu katalog kampus.
- Pembeli dapat memesan tanpa harus membuat akun.
- Nomor antrean dan status mengurangi ketidakjelasan setelah checkout.
- Halaman pelacakan Guest dan Mahasiswa menampilkan countdown estimasi dinamis tanpa refresh, skeleton saat memuat, dan penanda sukses di dalam card pesanan.
- UI responsif mencakup alur Guest dengan Tiket Tamu maupun NIM, alur Mahasiswa, dan widget chat yang menyesuaikan mobile/desktop.
- Token pesanan dapat disalin melalui ikon di dalam input; ikon centang hijau memberi konfirmasi setelah berhasil disalin.
- Tenant memperoleh dashboard untuk melihat order dan mengatur status.
- Tiket Tamu membantu mengisi identitas guest; checkout juga menyediakan QRIS/tunai, Ambil/Antar, alamat delivery, dan estimasi jam WIB.
- Pembeli dan tenant dapat membatalkan order dengan batas status dan alasan; pembeli dapat chat dengan tenant melalui panel realtime.
- Unread Badge menampilkan jumlah pesan realtime dari lawan bicara ketika panel chat tertutup, sehingga pesan tidak luput terlihat saat pengguna mengelola order lain.
- Add-on dan harga tambahannya tampil di rincian item order; perubahan order disinkronkan melalui Supabase Realtime antartab.
- Katalog menampilkan stok per menu melalui badge `Tersedia` atau `Habis`; menu habis tidak dapat ditambahkan ke keranjang.
- Pembeli dapat memberi rating dan feedback opsional setelah order selesai; tenant melihatnya pada riwayat order selesai.
- Filter statistik tenant menggunakan periode Hari Ini, 7 Hari Terakhir, atau Bulan Ini dalam tanggal WIB.
- Aplikasi responsif untuk mobile dan desktop pada alur Guest Tiket, Guest NIM, dan Mahasiswa, termasuk drawer sidebar mahasiswa, tabel tenant yang dapat digeser horizontal, serta target sentuh yang nyaman. Widget chat tampil sebagai bottom sheet di mobile dan di pojok kanan bawah pada desktop.

### Integritas dan keamanan

- Edge Function membaca ulang tenant, status buka, NIM, item tersedia, harga, dan add-on.
- Total tidak dipercayakan pada nilai yang dikirim browser.
- RLS memisahkan akses mahasiswa, pemilik tenant, admin, dan guest; operasi privileged menggunakan service role hanya di sisi server.
- Migration `20261204000000_enterprise_security.sql` mendefinisikan policy/grant lebih ketat serta rate limit awal chat/order. Fase 2a/2b menambahkan rate limit terpusat dan mengunci INSERT langsung anon pada `complaints`; Fase 3 memperkaya audit log. Klaim bahwa kontrol aktif di deployment tetap harus diverifikasi pada project Supabase target.
- Demo IDS memerlukan migration `20261215000003_audit_log_enrichment.sql` dan halaman `/admin/audit-log` aktif pada Supabase demo. Gunakan event sintetis `RATE_LIMIT_DENIED_*`, `CHAT_RATE_LIMIT_EXCEEDED`, atau `NIM_PASSWORD_FAILED`; jangan gunakan kredensial asli.
- Token order memberi akses pelacakan dan harus disimpan/dibagikan dengan hati-hati.
- Tiket Tamu disimpan di `localStorage`; expiry lima jam diperiksa frontend, sedangkan cooldown pembuatan 10 menit diperiksa server-side. Tiket bukan otorisasi server. Token order adalah bearer credential untuk tracking, pembatalan guest, dan chat.
- Tabel pesan chat tidak dibuka melalui SELECT publik; RPC memvalidasi token dan role tenant. Namun pemegang token dapat mengakses riwayat/berlangganan channel dan mengirim sebagai pembeli, sehingga risiko kebocoran token tetap ada.
- Akun mahasiswa baru memakai NIM sebagai password awal. Admin mendaftarkan NIM dan nama saja; registrasi tidak mengirim email atau WhatsApp. Setelah login, mahasiswa mengganti password melalui Profil.

### Keamanan & Audit (15 Des 2026)

- Pilar keamanan: RBAC, RLS, rate limiting, IDS berbasis event audit terpilih, dan Admin Audit Viewer.
- Demo: buka `/admin/audit-log`, tunjukkan filter severity, lalu peragakan event sintetis `RATE_LIMIT_DENIED_*` muncul melalui Realtime.
- Bukti test: 9 Playwright E2E tests lulus pada 15 Desember 2026 (4 security + 5 website). Video dan screenshot tersimpan di `sikantin-astro/test-results/` (gitignored).

### Milestone UX dan Retensi (16 Des 2026)

- Role guide mengarahkan empat jenis pengguna; owner preview katalog hanya mengubah pengalaman UI dan tidak menggantikan RLS atau validasi server.
- C1 mempertahankan rating tenant sebagai snapshot saat order direcycle; C2 membersihkan data guest sementara tujuh hari setelah status final dan bucket/cooldown expired sesuai jadwal `pg_cron`.
- Audit baseline target sentuh 44 px mencakup 33 file: empat kelompok kritis (landing nav 42 px, catalog quantity 32 px, verifikasi NIM sekitar 40 px, tenant nav 42 px) dan enam kelompok menengah (back links, password toggles, pagination, filter, empty-state CTAs). Regression website setelah polish lulus 5/5.

### Integrasi WhatsApp

- Web dan gateway WhatsApp adalah komponen terpisah.
- Baileys digunakan pada gateway tidak resmi; koneksi dan sesi menjadi ketergantungan eksternal.
- Kegagalan kirim WA tidak berarti database order gagal; token dan halaman cek menjadi fallback.
- Jangan mengklaim delivery WhatsApp selalu berhasil atau menggunakan layanan resmi bila bukan demikian.

### Batasan produk saat ini

- QRIS manual; pembayaran diverifikasi visual oleh tenant.
- Tunai dibayar di kasir dan tidak diverifikasi oleh payment gateway di aplikasi.
- Dashboard admin belum memiliki aksi verifikasi pembayaran.
- Laporan keluhan Guest bersifat one-way; Guest tidak memiliki inbox atau akses ke balasan Admin.
- Verifikasi password Guest NIM melalui floating modal saat ini hanya gate UI; `create-guest-order` belum mewajibkan proof token verifikasi.
- Inbox dan balasan mahasiswa bergantung pada migration complaints/replies dan Realtime yang telah diterapkan serta diverifikasi pada project Supabase demo.
- Jadwal buka/tutup berulang setiap hari tanpa kalender libur.
- Job jadwal berjalan per menit dan membutuhkan konfigurasi `pg_cron`.
- Password awal dan reset admin ditetapkan sama dengan NIM. Ini berisiko karena NIM bukan rahasia; ganti password setelah login dan gunakan hanya akun demo sintetis.
- WhatsApp hanya untuk notifikasi pesanan, bukan pendaftaran mahasiswa. Pengiriman WA tetap bergantung pada gateway dan sesi Baileys.
- Tiket guest belum berupa kredensial tersimpan di server; masa berlaku di frontend tidak mencegah pemalsuan payload ID tiket pada request langsung.
- Chat menggunakan token sebagai bearer capability; belum ada moderasi atau autentikasi pembeli yang terpisah dari token.

## 5. Q&A yang Mungkin Ditanyakan

### 1. Mengapa menggunakan Baileys?

Baileys menyediakan integrasi WhatsApp melalui gateway Node.js yang sudah terpisah dari web. Ini membantu mengirim notifikasi tanpa menjadikan WhatsApp sumber data order. Namun Baileys bukan API resmi WhatsApp Business, sehingga sesi, perubahan protokol, stabilitas, dan kebijakan layanan menjadi risiko yang harus dikelola.

### 2. Mengapa pembayaran QRIS masih manual?

SiKantin UYM saat ini menerima bukti transfer untuk diperiksa tenant; belum ada koneksi payment gateway atau callback pembayaran otomatis. Pendekatan manual membatasi ruang lingkup awal, tetapi status “bukti diunggah” tidak sama dengan “pembayaran terkonfirmasi”.

### 3. Apakah pembeli dapat membayar tunai?

Ya. Checkout menyediakan QRIS dan tunai di kasir. Tunai tidak meminta bukti transfer dan order dimulai pada status `Menunggu`; aplikasi belum memverifikasi penerimaan uang tunai secara otomatis.

### 4. Apa fungsi Tiket Tamu?

Tiket menyimpan nama dan nomor WhatsApp di `localStorage` browser agar checkout guest lebih cepat. Masa berlaku lima jam diperiksa frontend dan tiket dihapus otomatis saat expired; cooldown pembuatan 10 menit diperiksa server-side. Tiket bukan akun/Auth atau identitas yang diverifikasi server, sehingga jangan menyebutnya kontrol keamanan.

### 5. Bagaimana hosting dan arsitekturnya?

Frontend Astro dibangun menggunakan adapter Vercel. Auth, PostgreSQL, Storage, Realtime, dan Edge Functions menggunakan Supabase. Cloudflare menangani DNS/proxy/CDN jika diaktifkan untuk domain deployment; gateway WhatsApp berjalan sebagai komponen terpisah. Ngrok dapat membantu mengekspos gateway lokal untuk development, bukan sebagai pengganti deployment produksi.

### 6. Bagaimana mencegah harga diubah melalui browser?

Edge Function mengambil data menu dan add-on dari database, memvalidasi ketersediaan, lalu menghitung subtotal dan total di server. Nilai total dari browser tidak menjadi sumber kebenaran.

### 7. Apa yang terjadi jika WhatsApp tidak terkirim?

Order disimpan di database sebelum notifikasi dicoba. Pembeli tetap menerima token/nomor antrean dari alur checkout dan dapat memakai halaman Cek Pesanan. Gateway failure harus ditangani sebagai kegagalan notifikasi, bukan pembatalan order.

### 8. Bagaimana nomor antrean dibuat dan apakah global?

Nomor dibuat per tenant dan per tanggal `Asia/Jakarta`, misalnya `A-01`. Counter tiap tenant dimulai lagi pada tanggal berikutnya; nomor bukan antrean global untuk seluruh kampus.

### 9. Siapa yang memverifikasi pembayaran?

Saat ini pemilik tenant memeriksa bukti QRIS di dashboard tenant, lalu menerima atau membatalkan order dengan alasan. Dashboard admin belum memiliki tindakan verifikasi pembayaran. Ini perlu disebut sebagai batasan, bukan diklaim sudah tersedia.

### 10. Bagaimana jadwal buka/tutup otomatis dan override manual bekerja?

Admin menentukan jam buka/tutup WIB. `pg_cron` memperbarui status setiap menit. Pemilik tenant dapat melakukan override manual; status manual berlaku hingga batas jadwal buka/tutup berikutnya, lalu scheduler kembali menghitung status dari jadwal.

### 11. Bagaimana mahasiswa mengatur atau memulihkan password?

Admin membuat akun menggunakan NIM dan nama; password awalnya adalah NIM. Setelah login, mahasiswa mengganti password melalui Profil. Jika lupa password, mahasiswa meminta admin melakukan reset; password dikembalikan menjadi NIM dan harus segera diganti lagi. Alur ini tidak menggunakan SMTP atau email.

### 12. Apakah data guest dan akun terisolasi?

Mahasiswa login dibatasi oleh RLS berdasarkan user/tenant/admin. Guest tidak menulis order langsung ke tabel melalui browser; checkout diproses Edge Function dengan validasi server-side. Pelacakan guest menggunakan token unik, sehingga token perlu diperlakukan seperti kredensial.

### 13. Bagaimana menjaga data selama demo?

Gunakan akun demo, NIM dan nomor sintetis, bukti pembayaran contoh, dan token uji. Hindari memproyeksikan kredensial, service key, QR sesi Baileys, atau URL bukti pembayaran publik.

### 14. Apakah sistem mendukung hari libur dan jadwal berbeda tiap hari?

Belum. Implementasi saat ini menggunakan satu rentang jam yang berulang setiap hari dan scheduler per menit. Kalender libur dan aturan per hari dapat menjadi pengembangan berikutnya.

### 15. Mengapa bukti QRIS dapat diakses melalui URL publik?

Implementasi saat ini menyimpan URL bukti pada bucket `bukti-transfer` yang kebijakan repository-nya public-read agar dashboard tenant dapat menampilkan bukti. Ini memiliki risiko privasi: URL yang tersebar dapat diakses tanpa token order, sehingga jangan gunakan data pembayaran nyata saat demo dan konfigurasi live perlu dievaluasi.

### 16. Mengapa password awal mahasiswa sama dengan NIM?

Itu adalah alur pembuatan akun yang tersedia saat ini, bukan praktik keamanan ideal. NIM dapat diketahui pihak lain, sehingga risikonya tinggi; mahasiswa diminta mengganti password setelah login, dan demo hanya boleh memakai akun sintetis.

### 17. Bagaimana Chat Realtime bekerja dan siapa yang dapat mengaksesnya?

Pesan disimpan pada `order_messages`; riwayat dan pengiriman menggunakan RPC. Trigger menyiarkan pesan baru melalui private Supabase Realtime Broadcast, bukan publikasi perubahan tabel. Pemilik tenant harus login untuk mengirim sebagai tenant. Untuk sisi pembeli, token order berfungsi sebagai bearer credential; siapa pun yang memilikinya dapat mengakses riwayat dan chat, sehingga token tidak boleh dibagikan.

### 18. Bagaimana pembatalan dan estimasi waktu bekerja?

Pembeli membatalkan melalui RPC hanya saat `Menunggu Verifikasi` atau `Menunggu`; tenant dapat membatalkan saat `Menunggu Verifikasi`, `Menunggu`, atau `Diproses`. Keduanya wajib mengisi alasan. Notifikasi WA bersifat best-effort; function pembatalan pembeli saat ini mengirim ke nomor pembeli dan judulnya masih menyebut pembatalan oleh kantin, jadi jangan menyatakan bahwa tenant pasti sudah diberi tahu. Waktu dipilih per 15 menit dari 07:00–23:00 WIB; jika jam terpilih sudah lewat, server menjadwalkannya untuk hari berikutnya. Waktu tersebut adalah estimasi, bukan jaminan. Halaman pelacakan menampilkan countdown yang dihitung ulang tiap 60 detik tanpa refresh; perubahan status order tetap diterima melalui Supabase Realtime.

### 19. Apakah status deployment dan RLS sudah pasti sama dengan repository?

Belum dapat disimpulkan hanya dari repository. Migration mendokumentasikan konfigurasi yang diharapkan, tetapi sebelum menyatakan kondisi live, tim perlu mencocokkan tabel/kolom dan policy melalui `pg_catalog`/`pg_policies`, serta memeriksa publication Realtime dan job `pg_cron` pada proyek Supabase target.

### 20. Apa fungsi Unread Badge dan apakah status baca disimpan?

Badge merah menghitung pesan realtime dari lawan bicara per order ketika panel chat tertutup, pada sisi pembeli maupun tenant. Membuka panel mereset hitungan. Ini state frontend di memori browser, bukan read receipt di database; hitungan tidak dipulihkan setelah reload atau saat pengguna offline. Pesan tetap disimpan di `order_messages` dan riwayat dimuat melalui RPC.

### 21. Bagaimana memastikan UI nyaman di mobile dan desktop?

UI responsif pada perangkat mobile dan desktop untuk alur Guest Tiket, Guest NIM, dan Mahasiswa. Dukungan mencakup lebar layar sempit, breakpoint sidebar mahasiswa 768 px, card status yang dapat membungkus teks, target sentuh tombol, serta tabel tenant dengan scroll horizontal lokal. Floating Chat Widget menjadi bottom sheet di mobile dan berada di pojok kanan bawah pada desktop; panel mobile menghormati tinggi viewport dinamis dan safe-area. Untuk demo langsung, siapkan satu viewport mobile dan satu desktop sebagai pembanding.

### 22. Gimana membuktikan rate limit jalan?

Playwright security test mengirim 11 request ke `validate-nim` dan mengharapkan HTTP 429 pada call ke-11; counter bucket juga diverifikasi di database.

### 23. Gimana memastikan RLS benar?

Test `admin-audit-log-requires-admin` login sebagai mahasiswa lalu membuka `/admin/audit-log`; test mengharapkan redirect atau akses diblokir.

### 24. Apa fungsi Panduan Peran dan apakah pilihan disimpan di akun?

Modal muncul pada kunjungan awal dan memberi empat jalur penggunaan. Pilihan "Jangan tampilkan lagi" hanya disimpan di `localStorage` browser; tidak terkait autentikasi atau profil.

### 25. Apakah pemilik tenant dapat memesan dari katalog Mode Preview?

Tidak melalui kontrol UI: mode preview menyembunyikan cart dan menjaga penyimpanan cart checkout. Mode ini membantu pemilik meninjau katalog publik dan bukan pengganti pemeriksaan authorization database/server.

### 26. Mengapa token warning muncul setelah checkout?

Token diperlukan untuk melacak order Guest. Banner muncul setelah order baru dan menyediakan salin/dismiss; token tetap rahasia karena berfungsi sebagai bearer credential.

### 27. Apa dampak menghapus keluhan admin?

Admin mengonfirmasi penghapusan. Balasan yang terkait terhapus oleh FK cascade dan subscription Realtime menyegarkan tab admin lain.

### 28. Data apa yang dibersihkan otomatis?

Job mingguan C2 menghapus guest ticket orders final dan guest complaints setelah tujuh hari, serta bucket/cooldown expired. Order guest NIM dan keluhan mahasiswa dipertahankan sebagai audit trail; rating tenant bertahan berkat C1.

## 6. Pembagian Tugas Tim

| Peran | Penanggung jawab | Fokus persiapan dan presentasi |
|---|---|---|
| Product Engineer / Lead | **Nanda Yudhistira Wibowo** | Menjelaskan latar belakang, target pengguna, prioritas, scope, metrik, dan keputusan produk; membuka serta menutup presentasi. |
| Product Designer | **Isya Prasetia** | Mendemonstrasikan dan menjelaskan alur UX, katalog, checkout, dashboard, responsive UI, dan aksesibilitas. |
| QA Engineer | **Rifqi Zaki Bahriansyah, Barkah** | Menyiapkan akun/data sintetis; menguji skenario guest/login/tenant/admin, validasi input, status, jadwal, fallback WA, SEO, sitemap/robots, dan build. |
| User Research | **Muhammad Dirham, Evandra Septian, Muhammad Afif Fadila** | Menjelaskan riset kantin, pencatatan menu, wawancara, kebutuhan pengguna, temuan yang benar-benar diperoleh, dan alasan UX. |

> Satu anggota boleh memegang lebih dari satu peran. Selaraskan pembagian dengan kontribusi aktual tim sebelum presentasi.

## 7. Checklist Sebelum Presentasi

- [ ] Beranda, katalog tenant, dan dashboard berhasil dimuat pada jaringan demo.
- [ ] Verifikasi responsivitas UI pada viewport mobile sempit dan desktop: alur Guest Tiket/NIM, pelacakan Guest/Mahasiswa, menu sidebar, tabel tenant, tombol aksi, serta bottom sheet chat dan widget pojok kanan bawah.
- [ ] Menu dan harga sesuai data demo; tenant demo berada pada status yang diperlukan.
- [ ] Token order demo telah disiapkan dan tidak berasal dari pembeli nyata.
- [ ] Tiket Tamu dibuat pada browser demo dan masih berada dalam jendela lima jam; cooldown server-side aktif pada Supabase demo.
- [ ] Bukti QRIS sintetis digunakan; tidak ada transaksi asli.
- [ ] Siapkan order berbeda untuk pembatalan pembeli/tenant dan chat; jangan membatalkan order yang dipakai untuk demo status lanjutan.
- [ ] Akun mahasiswa dapat login dan profilnya cukup lengkap untuk auto-fill.
- [ ] Password awal mahasiswa demo sudah diganti melalui Profil; alur reset admin diuji hanya dengan akun sintetis.
- [ ] Jika mendemokan Realtime, buka dashboard tenant di dua tab dan siapkan order uji untuk memperlihatkan sinkronisasi.
- [ ] Migration `20261203000000_order_delivery_details.sql`, `20261203000001_cancel_guest_order.sql`, `20261203000002_order_desired_time.sql`, `20261203000003_order_messages_chat.sql`, dan `20261204000001_guest_order_delivery_details.sql` telah diverifikasi pada project demo bila fitur terkait akan diperagakan.
- [ ] Chat diuji dengan token sintetis yang sama pada pembeli dan tenant; jangan tampilkan token atau isi pesan pribadi.
- [ ] Unread Badge diuji pada pembeli dan tenant: pesan dari lawan saat panel tertutup menaikkan badge per order, dan membuka panel meresetnya.
- [ ] Siapkan order selesai untuk mendemokan rating/feedback serta riwayat tenant, dan siapkan data periode berbeda bila filter statistik akan ditunjukkan.
- [ ] Pastikan migration feedback (`20261102000000_order_feedback.sql`) dan Realtime review (`20261103000000_tenant_reviews_realtime.sql`) telah diterapkan pada proyek demo; verifikasi publication `supabase_realtime` dan policy review.
- [ ] Gateway WA siap atau screenshot/video fallback sudah tersedia.
- [ ] Sitemap dapat diakses jika SEO/deployment akan didemokan; isinya hanya beranda/katalog tenant publik dan akses anon ke slug tenant telah diverifikasi.
- [ ] Migration jadwal dan cron telah diverifikasi di Supabase bila fitur jadwal didemokan.
- [ ] Jangan mengklaim konfigurasi Supabase live berdasarkan repository saja; verifikasi schema/policy lewat `pg_catalog`/`pg_policies` dan status job `pg_cron`.
- [ ] Kredensial, token, service key, nomor pribadi, dan QR sesi tidak terlihat di layar.
- [ ] Tim mengetahui dengan jelas bahwa verifikasi pembayaran dilakukan tenant, bukan admin.

## 8. Referensi Teknis

- Aplikasi Astro: [`sikantin-astro/`](./sikantin-astro/).
- SQL migrations: [`supabase/migrations/`](./supabase/migrations/).
- Supabase Edge Functions: [`supabase/functions/`](./supabase/functions/).
- Spesifikasi produk: [PRD.md](./PRD.md).
- Diagram proses: [FLOWCHART.md](./FLOWCHART.md).
- Struktur data dan RLS: [DATABASE.md](./DATABASE.md).
- Daftar anggota dan peran: [ROLES.md](./ROLES.md).
- Jalankan web dari `sikantin-astro/` dengan `npm run dev`; validasi build dengan `npm run build`.
