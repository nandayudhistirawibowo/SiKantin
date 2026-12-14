## 🎥 Video Demo

https://github.com/user-attachments/assets/c7cd2af6-bbb0-4168-8657-cb582d053b66

*Video di atas menunjukkan alur pemesanan sebagai Guest / Tamu (Create Ticket).*

# SiKantin UYM

SiKantin UYM adalah aplikasi pemesanan kantin Universitas Yatsi Madani. Pembeli dapat melihat tenant dan menu, membuat pesanan sebagai guest atau mahasiswa login, lalu memantau status dan berkomunikasi dengan tenant. Tenant mengelola order, menu, jam operasional, dan riwayat; Admin menggunakan dashboard multi-page untuk mengelola data, memantau pesanan, melihat laporan keuangan, dan menangani customer support.

## Fitur Utama

- Katalog tenant publik pada `/<tenantSlug>` dan katalog menu dengan pencarian/filter, keranjang, serta **Status Stok** `Tersedia`/`Habis` yang tersinkron realtime saat tenant mengubah stok. Migration `20261204000002_public_menu_stock_visibility.sql` memungkinkan client publik dan authenticated membaca kedua status untuk menu yang tenant-nya ada; `20261204000004_menu_items_realtime.sql` mempublikasikan update menu; checkout tetap menolak menu habis melalui validasi server-side.
- Status buka/tutup mengikuti jadwal `jam_buka`/`jam_tutup` WIB (format 24 jam), termasuk jadwal lintas tengah malam, dan menghormati override manual sampai `override_until`. Tanpa jadwal, `status_buka` menjadi fallback; Admin menampilkan status efektif dan `create-guest-order` memvalidasi ulang status berdasarkan jadwal.
- Katalog menyimpan ID menu dari atribut kartu `data-menu-id` ke keranjang checkout. Bila keranjang lama berisi ID/data yang tidak valid, pembeli perlu kembali ke katalog dan memilih ulang (atau menghapus data keranjang sesi) sebelum checkout.
- `TenantCatalogPage.astro` mendefinisikan tipe `TenantRating` dan `MenuAddon`, serta memakai aset `logo-uym.png` sebagai fallback gambar menu.
- Guest Ticket yang disimpan di browser selama 5 jam menurut pemeriksaan frontend; halaman beranda dan checkout menghapus tiket otomatis saat kedaluwarsa. Pembuatan tiket memakai cooldown server-side 10 menit per fingerprint HMAC IP/User-Agent; tabel cooldown tidak dapat dibaca role anon/authenticated.
- Checkout QRIS (verifikasi bukti manual) atau tunai, pilihan Ambil/Antar, alamat delivery, dan estimasi waktu WIB.
- Dashboard tenant menyediakan CRUD menu, toggle stok, konfigurasi add-on JSON, deskripsi opsional, dan upload foto yang dibatasi ke folder tenant pada Storage.
- Perhitungan harga di Supabase Edge Function dan nomor antrean harian per tenant.
- Pelacakan status realtime, termasuk status delivery `Segera Diantar`, pembatalan sesuai status, rating/feedback setelah pesanan selesai, dan notifikasi WhatsApp best-effort.
- Portal mahasiswa memakai flat routes (`/mahasiswa-dashboard`, `/mahasiswa-login`, `/mahasiswa-status-pesanan`, `/mahasiswa-riwayat`, dan lainnya); autentikasi tenant memakai `/tenant-login` dan `/tenant-dashboard`.
- Admin memakai layout bersama `AdminShell.astro` dan route `/admin/dashboard`, `/admin/kelola-user`, `/admin/kelola-tenant`, `/admin/kelola-menu`, `/admin/pantau-pesanan`, `/admin/laporan-keuangan`, dan `/admin/laporan-keluhan`.
- `/admin/laporan-keuangan` menyediakan filter waktu berbasis WIB, filter tenant, ringkasan order selesai, dan ekspor CSV. `/admin/pantau-pesanan` menyatukan status order dengan filter status/tenant dan pembaruan Supabase Realtime.
- Customer support menggunakan tabel `complaints` dan `complaint_replies`: Admin mengelola inbox realtime, mahasiswa login membuat tiket serta membaca balasan miliknya, sedangkan form Guest di `/bantuan` bersifat one-way tanpa akses balasan.
- Chat pembeli–tenant melalui RPC dan private Realtime Broadcast. Unread Badge merah bertambah untuk pesan lawan bicara yang masuk ketika panel tertutup, lalu direset saat panel dibuka. Hitungan badge hanya di memori frontend.
- Migration hardening mendefinisikan pembatasan laju order/chat dan audit keamanan terbatas; penerapan serta efektivitasnya harus diverifikasi pada Supabase target.
- Aplikasi **fully responsive** pada mobile dan desktop, termasuk drawer sidebar mahasiswa, panel chat mobile, target sentuh yang lebih besar, dan tabel tenant dengan scroll horizontal lokal.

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
