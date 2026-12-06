# Aceh Camera: Buku Rental Demo

Demo browser berdasarkan PRD v2.4, dengan pencarian alat satu kolom, checklist 5 jenis (termasuk Aksesoris) terpisah untuk keluar dan kembali, denda keterlambatan otomatis, pembatasan reschedule maksimal 1 kali, serta unduhan kwitansi PDF langsung. Bukan sistem produksi. Tidak ada Firebase, API, autentikasi sungguhan, pengiriman WhatsApp, maupun sambungan Drive. Semua perubahan disimpan di browser yang sama. Jangan masukkan data penyewa sungguhan.

## Jalankan

```sh
npm ci
npm run dev -- --port 4173
```

Buka http://127.0.0.1:4173. `npm run build` membuat situs statis di `dist/`. Untuk deploy demo di Vercel gunakan preset Vite, build command `npm run build`, dan output `dist`. Tidak perlu menambah kredensial. Demo ini belum dideploy.

## Alur presentasi

1. Masuk sebagai Admin Demo. Di dashboard, buka booking Kabel HDMI 20 Meter.
2. Pilih **Barang diambil**, lalu konfirmasi serah terima.
3. Pilih **Catat retur** dan kembalikan satu unit. Nota menunjukkan dua unit masih dibawa.
4. Buat booking dengan paket 12 jam. Coba tanpa DP, lalu isi pembayaran dan simpan. Gunakan alat yang tersedia.
5. Buka nota untuk revisi, refund, cetak, atau salin ringkasan WhatsApp. Tidak ada pesan yang dikirim.
6. Masuk sebagai Owner Demo untuk rekap, audit, pengaturan jeda, akses rekap Admin, dan reset data demo.

Katalog memakai nama dan tarif dari Excel Owner: 236 entri setelah penggabungan nama identik. Stok bukan data operasional terverifikasi. Untuk memperagakan retur bertahap, Kabel HDMI 20 Meter memiliki tiga unit simulasi. Semua nama penyewa, nota, DP contoh, dan angka rekap transaksi adalah data demo.

## Pemeriksaan

Jalankan Chromium pertama kali dengan `npx playwright install chromium`. Dengan server demo berjalan di port 4173, jalankan `node verify.mjs`. Skrip menguji peran, pengambilan, retur bertahap/rusak, DP, konflik stok, refund, revisi, pembatalan, persistensi, pengaturan, dan lebar layar 360–1440 px. Cetak memanggil dialog browser; WhatsApp hanya menyiapkan teks.

## Keputusan tampilan

Buku kerja studio: ENERGY 1, RHYTHM 2, MOTION 1. Warna kertas hangat memisahkan halaman dari panel data; aksen merah dipakai untuk aksi utama dan penanda status yang juga memakai teks. Dashboard mendahulukan antrean alat telat, sedangkan form memisahkan jadwal dari tagihan. Navigasi berpindah dari sidebar ke bar bawah agar aksi utama terjangkau di HP. Tidak ada animasi berulang.
