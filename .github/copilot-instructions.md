# ATURAN KETAT PENGEMBANGAN SIKANTIN UYM

Panduan ini berlaku untuk perubahan kode dan dokumentasi di proyek SiKantin UYM. Ikuti pola arsitektur yang sudah ada dan batasi perubahan pada ruang lingkup yang diminta.

## 1. Tech Stack & Arsitektur

- Framework: Astro dengan Tailwind CSS.
- Database dan autentikasi: Supabase (PostgreSQL, Auth, dan Edge Functions).
- Jangan mengubah tipe data atau skema database tanpa instruksi eksplisit untuk membuat file migration SQL.
- Sebelum mengubah alur, telusuri implementasi dan pemanggil terkait agar perubahan tetap sesuai arsitektur yang ada.

## 2. Prinsip Data & Keamanan — Wajib Dipatuhi

- **Server-Side Truth:** Harga, subtotal, total, dan validasi status tenant wajib dihitung atau divalidasi ulang di Edge Function. Jangan mempercayai nilai kalkulasi maupun status yang dikirim browser.
- **Token adalah rahasia:** Jangan menampilkan token order sembarangan di UI publik atau menuliskannya ke log console.
- **Validasi NIM:** Alur pesanan Guest saat ini bergantung pada validasi NIM terhadap tabel `profiles`. Jangan menghapus atau melewati validasi ini kecuali instruksi secara eksplisit meminta alur baru, seperti Guest Ticket.
- **WhatsApp (Baileys):** WhatsApp hanya kanal notifikasi tambahan. Kegagalan WhatsApp tidak boleh membatalkan atau menggagalkan penyimpanan order di database.
- Jangan menaruh kredensial, service key, token, NIM, nomor telepon, atau data sensitif lain ke source code, log, maupun dokumentasi.

## 3. UI/UX & Routing Astro

- Jangan mengubah logic backend hanya untuk memperbaiki tampilan.
- Guest dan Mahasiswa menggunakan wrapper berbeda: Guest memakai halaman publik, sedangkan Mahasiswa memakai `StudentShell`.
- Pertahankan alur kembali, redirect, dan navigasi sesuai asal user. Jangan mengarahkan alur Mahasiswa ke UI Guest atau sebaliknya tanpa instruksi.
- Gunakan pola dan utilitas Tailwind yang sudah dipakai proyek.
- Hormati preferensi `prefers-reduced-motion` untuk animasi dan transisi.
- Hindari perubahan UI yang mengubah perilaku autentikasi, akses data, atau pemrosesan order.

## 4. Alur Kerja & Verifikasi

- Jangan mengerjakan perubahan pada lebih dari satu fitur besar dalam satu waktu. Jaga perubahan tetap kecil dan terfokus.
- Sebelum mendiagnosis bug, periksa error dan pesan console yang relevan; jangan menebak penyebab tanpa bukti.
- Setelah perubahan kode, jalankan `npm run build` dari direktori aplikasi Astro dan pastikan berhasil tanpa error.
- Laporkan validasi yang dijalankan serta kegagalan atau keterbatasan yang belum terselesaikan.
