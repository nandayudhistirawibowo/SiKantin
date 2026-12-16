## 🎥 Video Demo

https://github.com/user-attachments/assets/fa4828ab-2e89-46a7-a330-71352abcc5eb

*Video di atas menunjukkan alur pemesanan sebagai Guest / Tamu (Create Ticket).*

# SiKantin UYM

> **Pembaruan terakhir: 16 Desember 2026** — portal tenant multi-page, onboarding peran, dan UX polish.

SiKantin UYM adalah aplikasi pemesanan kantin Universitas Yatsi Madani. Pembeli dapat melihat tenant dan menu, membuat pesanan sebagai guest atau mahasiswa login, lalu memantau status dan berkomunikasi dengan tenant. Tenant mengelola order, menu, jam operasional, dan riwayat; Admin menggunakan dashboard multi-page untuk mengelola data, memantau pesanan, melihat laporan keuangan, dan menangani customer support.

## Fitur Utama

- Katalog tenant publik pada `/<tenantSlug>` dan katalog menu dengan pencarian/filter, keranjang, serta **Status Stok** `Tersedia`/`Habis` yang tersinkron realtime saat tenant mengubah stok. Migration `20261204000002_public_menu_stock_visibility.sql` memungkinkan client publik dan authenticated membaca kedua status untuk menu yang tenant-nya ada; `20261204000004_menu_items_realtime.sql` mempublikasikan update menu; checkout tetap menolak menu habis melalui validasi server-side.
- Landing page menampilkan modal **Panduan Peran** pada kunjungan pertama dengan pilihan Pemilik Tenant, Mahasiswa, Tamu dengan NIM, dan Tamu Umum. Pilihan "Jangan tampilkan lagi" disimpan di `localStorage`.
- Katalog publik memakai cover tenant sebagai hero dengan fallback gradient. Pemilik dapat membuka katalog sendiri dalam **Mode Preview** tanpa kontrol keranjang/pemesanan.
- Status buka/tutup mengikuti jadwal `jam_buka`/`jam_tutup` WIB (format 24 jam), termasuk jadwal lintas tengah malam, dan menghormati override manual sampai `override_until`. Tanpa jadwal, `status_buka` menjadi fallback; Admin menampilkan status efektif dan `create-guest-order` memvalidasi ulang status berdasarkan jadwal.
- Katalog menyimpan ID menu dari atribut kartu `data-menu-id` ke keranjang checkout. Bila keranjang lama berisi ID/data yang tidak valid, pembeli perlu kembali ke katalog dan memilih ulang (atau menghapus data keranjang sesi) sebelum checkout.
- `TenantCatalogPage.astro` mendefinisikan tipe `TenantRating` dan `MenuAddon`, serta memakai aset `logo-uym.png` sebagai fallback gambar menu.
- Guest Ticket `sikantin_guest_ticket` berlaku 5 jam (bukan 24 jam); beranda, checkout, dan halaman pembuatan tiket memperbarui UI saat expiry tanpa refresh melalui interval dan storage event. `create-guest-ticket` memakai cooldown server-side 10 menit per fingerprint HMAC IP/User-Agent melalui `claim_guest_ticket_cooldown`; saat cooldown, server membalas 429 dengan durasi tunggu.
- Guest dengan NIM terdaftar memverifikasi password akun dashboard lewat floating modal dan `validate-nim-password` sebelum nama/no_telepon profil diisi otomatis secara read-only; nomor HP tidak perlu dimasukkan manual. Verifikasi password ini masih gate UI, bukan proof wajib pada `create-guest-order`.
- Checkout QRIS (verifikasi bukti manual) atau tunai, pilihan Ambil/Antar, alamat delivery, dan estimasi waktu WIB.
- Portal tenant menggunakan lima route terpisah (`/tenant-dashboard`, `/tenant-pesanan`, `/tenant-menu`, `/tenant-riwayat`, `/tenant-profil-toko`) dengan `TenantShell` bersama. Dashboard menonjolkan **Pesanan Aktif Sekarang**; pemilik mengelola order, CRUD menu, stok, add-on, foto, profil toko, dan upload cover. Form menu tidak memakai kolom DB `deskripsi`.
- Perhitungan harga di Supabase Edge Function dan nomor antrean harian per tenant.
- Pelacakan status realtime, termasuk status delivery `Segera Diantar`, pembatalan sesuai status, rating/feedback setelah pesanan selesai, dan notifikasi WhatsApp best-effort.
- Portal mahasiswa memakai flat routes (`/mahasiswa-dashboard`, `/mahasiswa-login`, `/mahasiswa-status-pesanan`, `/mahasiswa-riwayat`, dan lainnya); portal tenant memakai `TenantShell` pada `/tenant-dashboard`, `/tenant-pesanan`, `/tenant-menu`, `/tenant-riwayat`, dan `/tenant-profil-toko`, dengan login di `/tenant-login`. Flow order dari dashboard mahasiswa menyimpan `sikantin_order_origin` dan `sikantin_order_catalog_path` di sessionStorage agar tombol kembali/redirect selesai kembali ke Dashboard; jika storage kosong, berlaku fallback Guest.
- Admin memakai layout bersama `AdminShell.astro` dan route `/admin/dashboard`, `/admin/kelola-user`, `/admin/kelola-tenant`, `/admin/kelola-menu`, `/admin/pantau-pesanan`, `/admin/laporan-keuangan`, dan `/admin/laporan-keluhan`.
- `/admin/laporan-keuangan` menyediakan filter waktu berbasis WIB, filter tenant, ringkasan order selesai, dan ekspor CSV. `/admin/pantau-pesanan` menyatukan status order dengan filter status/tenant dan pembaruan Supabase Realtime.
- Customer support menggunakan tabel `complaints` dan `complaint_replies`: Admin mengelola inbox realtime, dapat menghapus keluhan (beserta balasan melalui cascade), dan perubahan tersinkron antartab; mahasiswa login membuat tiket serta membaca balasan miliknya, sedangkan form Guest di `/bantuan` bersifat one-way tanpa akses balasan.
- Setelah order berhasil dibuat, banner di `/cek-pesanan` mengingatkan Guest/Mahasiswa menyimpan token dan menyediakan aksi salin sebelum dilacak.
- Chat pembeli–tenant melalui RPC dan private Realtime Broadcast. Unread Badge merah bertambah untuk pesan lawan bicara yang masuk ketika panel tertutup, lalu direset saat panel dibuka. Hitungan badge hanya di memori frontend.
- Hardening mencakup rate limit order/chat dan endpoint melalui `rate_limit_buckets`, Guest complaint melalui Edge Function ber-rate-limit (anon INSERT langsung dicabut), serta Admin Audit Viewer `/admin/audit-log` untuk event keamanan terpilih. Efektivitas live harus diverifikasi pada Supabase target.
- Aplikasi **fully responsive** pada mobile dan desktop, termasuk drawer sidebar mahasiswa, panel chat mobile, audit target sentuh 44 px, greeting emoji konsisten, dark mode, dan tabel tenant dengan scroll horizontal lokal.

## Teknologi

- Astro dengan Tailwind CSS, di-deploy melalui adapter Vercel.
- Supabase PostgreSQL, Auth, Storage, Realtime, RPC, RLS, dan Edge Functions.
- Gateway WhatsApp Node.js/Baileys sebagai kanal notifikasi terpisah.

## Menjalankan Aplikasi

```powershell
cd sikantin-astro
npm install
npm run dev
npm run build
```

Konfigurasi Supabase dan gateway hanya melalui environment server yang sesuai. Jangan memasukkan service-role key, token, kredensial, NIM, nomor telepon, atau data pembayaran ke source code maupun dokumentasi.

## Testing (Playwright E2E)

Suite Playwright terdiri dari 4 security tests dan 5 website tests; seluruh 9 test terakhir lulus pada 15 Desember 2026. Regression website sesudah UX polish mencatat 5/5 test lulus.

```powershell
cd sikantin-astro
Copy-Item .env.test.example .env.test.local
# Isi URL/anon key Supabase dan akun khusus test di .env.test.local.
npx playwright install chromium
npm run test:e2e:security
npm run test:e2e:website
npm run test:e2e
```

Video dan screenshot disimpan di `sikantin-astro/test-results/`. Laporan Markdown dibuat di `SECURITY/hasil-audit-*.md`; kedua lokasi di-gitignore dan tidak di-commit. Gunakan akun/data sintetis untuk test.

## Dokumentasi

- [PRD.md](./PRD.md) — kebutuhan, batasan, dan kriteria penerimaan.
- [DATABASE.md](./DATABASE.md) — skema, RPC, RLS, Realtime, dan catatan migration.
- [FLOWCHART.md](./FLOWCHART.md) — alur pembeli, tenant, admin, chat, dan responsivitas.
- [PRESENTATION.md](./PRESENTATION.md) — panduan demo dan Q&A.
- [codebase_summary.md](./codebase_summary.md) — arsitektur, peta folder, dan panduan modifikasi.

RPC pelacakan `lookup_guest_order_with_queue` mengembalikan tipe order dan detail delivery (`tipe_pesanan`, `alamat_antar`, `waktu_diinginkan`) bersama ringkasan order. Kontrak tersebut diperbarui oleh migration `20261204000001_guest_order_delivery_details.sql`. Migration `20261204000002_public_menu_stock_visibility.sql` membuka pembacaan kedua status stok bila tenant terkait ada. Migration `20261204000003_tenant_menu_crud.sql` menambahkan `menu_items.deskripsi` dan memberi pemilik tenant akses Storage pada folder fotonya. Migration harus diterapkan terpisah pada Supabase target.

Migration keluhan `20261213000000_admin_complaints_inbox.sql` membuat tabel `complaints`/`complaint_replies`, sedangkan `20261213000001_student_complaint_replies.sql` menambahkan akses baca balasan yang dibatasi ke tiket mahasiswa dan Realtime pada balasan. Terapkan dan verifikasi kedua migration pada Supabase target sebelum mengandalkan fitur ticket di deployment.

## Batasan dan Status Deployment

QRIS diverifikasi tenant secara manual; tunai tidak diverifikasi otomatis. Masa berlaku Guest Ticket 5 jam tetap diperiksa di browser; penciptaan tiket dibatasi cooldown server-side 10 menit. Token order adalah bearer credential, sehingga harus dirahasiakan. Bukti transfer menggunakan bucket yang migration repository definisikan sebagai public-read. Chat unread count bukan read receipt dan tidak tersimpan lintas reload.

Migration, policy RLS, rate limit, scheduler, dan konfigurasi Realtime yang ada di repository tidak membuktikan bahwa semuanya telah diterapkan pada Supabase live. Verifikasi deployment sebelum menyatakan kontrol tersebut aktif di produksi.
