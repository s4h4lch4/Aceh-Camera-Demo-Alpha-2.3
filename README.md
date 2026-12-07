# Aceh Camera: Buku Rental Demo

Demo browser berdasarkan PRD v2.5, dengan pencarian alat satu kolom, checklist 5 jenis (termasuk Aksesoris) terpisah untuk keluar dan kembali, denda keterlambatan otomatis, pembatasan reschedule maksimal 1 kali, Kode Admin, serta unduhan kwitansi PDF formal tanpa tanda tangan. Bukan sistem produksi. Tidak ada backend, database cloud, autentikasi sungguhan, pengiriman WhatsApp, maupun sambungan Drive. Semua perubahan disimpan di browser yang sama. Jangan masukkan data penyewa sungguhan.

## Jalankan lokal

```sh
npm ci
npm run dev -- --port 4173
```

Buka `http://127.0.0.1:4173`. `npm run build` membuat situs statis di `dist/`.

## Deploy ke Cloudflare (GitHub -> Cloudflare Workers Builds)

1. Push repo ini ke GitHub (`main` untuk produksi, branch/PR untuk preview).
2. Di Cloudflare Dashboard, buka **Workers & Pages -> Create -> Import a repository**, lalu pilih repo GitHub ini.
3. Konfigurasi build memakai `wrangler.jsonc` yang sudah tersedia:
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy`
   - **Root directory:** `/` (atau `aceh-camera-demo` bila repo menyimpan folder parent)
4. Setiap PR otomatis mendapat Preview URL; merge ke `main` otomatis men-deploy versi terbaru setelah GitHub Actions CI (`npm test` dan `npm run build`) lulus.

Untuk menguji hasil build lokal lewat runtime Cloudflare Wrangler:

```sh
npm run build
npm run cf:dev
```

## Alur presentasi

1. Masuk sebagai Admin Demo. Di dashboard, perhatikan radar Telat Kembali yang menampilkan denda keterlambatan otomatis.
2. Buka booking Kabel HDMI 20 Meter, pilih **Barang diambil**, lalu konfirmasi serah terima.
3. Pilih **Catat retur** dan kembalikan satu unit. Nota menunjukkan dua unit masih dibawa.
4. Buat booking dengan paket 12 jam dan Kode Admin. Coba tanpa DP, lalu isi DP dan simpan.
5. Uji ubah jadwal (reschedule 1/1) lalu lihat jadwal terkunci pada percobaan berikutnya, sementara tukar alat di jadwal yang sama tetap bisa disimpan.
6. Klik **Cetak PDF** untuk mengunduh kwitansi formal tanpa tanda tangan dengan checkbox jaminan dan Kode Admin, atau salin ringkasan WhatsApp.
7. Masuk sebagai Owner Demo untuk rekap, audit, pengaturan jeda, akses rekap Admin, dan reset data demo.

Katalog memakai nama dan tarif dari Excel Owner: 236 entri setelah penggabungan nama identik. Stok bukan data operasional terverifikasi. Untuk memperagakan retur bertahap, Kabel HDMI 20 Meter memiliki tiga unit simulasi. Semua nama penyewa, nota, DP contoh, dan angka rekap transaksi adalah data demo.

## Pemeriksaan

Jalankan Chromium pertama kali dengan `npx playwright install chromium`.

```sh
npm test
npm run build
```

Dengan server demo berjalan di port 4173, jalankan `node verify.mjs`, `node search-verify.mjs`, dan `node checklist-verify.mjs`. Skrip menguji peran, denda otomatis, batas reschedule 1 kali, pengambilan, retur bertahap/rusak, DP, konflik stok, refund, revisi, pembatalan, persistensi, pengaturan, dan lebar layar 360-1440 px.

## Keputusan tampilan

Buku kerja operasional: `ENERGY 1`, `RHYTHM 2`, `MOTION 1`. Latar kertas bersih `#f7f8fb` memisahkan halaman dari kartu putih `#ffffff`; aksen biru `#2359d4` dipakai untuk aksi utama, sementara merah bata `#8f2a14` di atas `#fff1eb` khusus untuk status telat dan batas maksimal yang selalu disertai teks. Navigasi berpindah dari sidebar ke bar bawah agar aksi utama terjangkau di HP. Tidak ada animasi berulang.
