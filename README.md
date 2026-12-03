## 🎥 Video Demo

<video src="https://github.com/user-attachments/assets/5a6f98a6-6ef9-4c4f-ab77-ebc5431b3871" controls width="100%" style="max-width: 800px; border-radius: 12px;"></video>

*Video di atas menunjukkan alur pemesanan sebagai Guest / Tamu (Create Ticket).*

# SiKantin UYM

SiKantin UYM adalah aplikasi pemesanan kantin Universitas Yatsi Madani. Pembeli dapat melihat tenant dan menu, membuat pesanan sebagai guest atau mahasiswa login, lalu memantau status dan berkomunikasi dengan tenant. Tenant mengelola order, menu, jam operasional, dan riwayat; admin mengelola akun serta data tenant/menu.

## Fitur Utama

- Katalog tenant dan menu publik, termasuk pencarian/filter menu serta keranjang.
- Guest Ticket yang disimpan di browser selama 24 jam menurut pemeriksaan frontend; bukan autentikasi atau verifikasi server.
- Checkout QRIS (verifikasi bukti manual) atau tunai, pilihan Ambil/Antar, alamat delivery, dan estimasi waktu WIB.
- Perhitungan harga di Supabase Edge Function dan nomor antrean harian per tenant.
- Pelacakan status realtime, pembatalan sesuai status, rating/feedback setelah pesanan selesai, dan notifikasi WhatsApp best-effort.
- Chat pembeli–tenant melalui RPC dan private Realtime Broadcast. Unread Badge merah bertambah untuk pesan lawan bicara yang masuk ketika panel tertutup, lalu direset saat panel dibuka. Hitungan badge hanya di memori frontend.
- Migration hardening mendefinisikan pembatasan laju order/chat dan audit keamanan terbatas; penerapan serta efektivitasnya harus diverifikasi pada Supabase target.
- UI responsif untuk mobile dan desktop, termasuk drawer sidebar mahasiswa, panel chat mobile, target sentuh yang lebih besar, dan tabel tenant dengan scroll horizontal lokal.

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

## Batasan dan Status Deployment

QRIS diverifikasi tenant secara manual; tunai tidak diverifikasi otomatis. Guest Ticket diperiksa masa berlakunya di browser. Token order adalah bearer credential, sehingga harus dirahasiakan. Bukti transfer menggunakan bucket yang migration repository definisikan sebagai public-read. Chat unread count bukan read receipt dan tidak tersimpan lintas reload.

Migration, policy RLS, rate limit, scheduler, dan konfigurasi Realtime yang ada di repository tidak membuktikan bahwa semuanya telah diterapkan pada Supabase live. Verifikasi deployment sebelum menyatakan kontrol tersebut aktif di produksi.
