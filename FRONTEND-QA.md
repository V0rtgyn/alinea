# Frontend QA — Alinea Network

Tanggal: 17 Desember 2026

## Status

**Lulus.** Frontend berjalan tanpa error JavaScript di halaman publik, aset vendor tersedia lokal, dan tidak ada inline event handler maupun referensi CDN untuk script/CSS. Backend, `lib/*`, `data/coverage.json`, `package.json`, dan file deploy tidak diubah.

## Lingkup pengujian

### 1. Dependency & aset vendor
- `bun install` berhasil (leaflet 1.9.4, qrcode 1.5.4).
- Leaflet disalin ke `public/vendor/leaflet/`:
  - `leaflet.js`, `leaflet.css`, `leaflet.js.map`, `LICENSE`
  - `images/` (marker-icon, marker-shadow, layers, dll.)
- Paket npm `qrcode@1.5.4` tidak menyertakan folder `build/`, sehingga bundle browser dibuat lokal dari `node_modules/qrcode/lib/browser.js` memakai `bun build` (IIFE + minify) ke:
  - `public/vendor/qrcode.min.js`
  - Global `window.QRCode.toCanvas` tersedia dan sudah diuji membuat canvas QR.
- Lisensi QRCode disalin ke `public/vendor/qrcode.LICENSE`.

### 2. QA statis
- `node --check public/assets/app.js` → **lulus**.
- Semua id/selector penting ada di `index.html`: `coverage-form`, `survey-form`, `package-grid`, `customer-login`, `login-form`, `dash-*`, `ticket-form`, `contact-form`, `modal`, `toast-wrap`, `map`, dll.
- Tidak ada ID duplikat, hash link menggantung, atau `<use href>` yang menunjuk symbol hilang.
- Tidak ada `onclick=`/inline handler lain.
- Tidak ada `<script src="http...">` atau stylesheet CDN.
- `aria-controls` dan `aria-labelledby` pada tab mengarah ke elemen yang ada.

### 3. HTTP & Content-Type (server uji port 3100)
| Path | Status | Content-Type |
|---|---|---|
| `/` | 200 | `text/html; charset=utf-8` |
| `/assets/app.js` | 200 | `text/javascript; charset=utf-8` |
| `/assets/styles.css` | 200 | `text/css; charset=utf-8` |
| `/vendor/leaflet/leaflet.js` | 200 | `text/javascript; charset=utf-8` |
| `/vendor/leaflet/leaflet.css` | 200 | `text/css; charset=utf-8` |
| `/vendor/leaflet/images/marker-icon.png` | 200 | `image/png` |
| `/vendor/qrcode.min.js` | 200 | `text/javascript; charset=utf-8` |
| `/assets/logo.svg` | 200 | `image/svg+xml` |
| `/assets/og.png` | 200 | `image/png` |
| `/manifest.webmanifest` | 200 | `application/manifest+json` |

### 4. Smoke test browser
Chrome headless 158 diuji lewat Chrome DevTools Protocol pada viewport desktop 1440×1000 dan mobile 390×844, dengan cache dinonaktifkan. Hasil:
- Render halaman publik, tile Leaflet termuat (12 tile), 8 area unggulan tampil.
- Pencarian coverage (`Jatiwangi`) dan klik area memunculkan status card, memfokuskan marker, dan mengisi form survey.
- Tombol “Pilih paket” membuka form survey dan mengisi catatan paket.
- Form survey dan kontak berhasil submit; validasi nomor telepon login berjalan.
- Geolocation (override koordinat Majalengka) menampilkan status “Area terjangkau”, marker user, dan mengisi koordinat form survey.
- QRCode membuat canvas QRIS.
- Menu mobile bisa dibuka/ditutup, termasuk via Escape; tidak ada horizontal overflow di 390px.
- Tab paket mendukung ArrowLeft/ArrowRight/Home/End dan roving `tabindex`.
- Tidak ada error console/CSP pada halaman publik. Satu-satunya respons 401 adalah `/api/me` saat belum login (perilaku normal backend).

Dashboard pelanggan diuji dengan API mock (tanpa memakai kredensial RLRadius asli): render nama/statistik/layanan/tagihan, tab dashboard, modal pembayaran QRIS + canvas, detail tiket + balasan, daftar WiFi, form tiket baru, dan logout semuanya berfungsi.

## Bug yang diperbaiki

1. **Spinner dashboard tampil permanen** — `#dash-loading[hidden]` tetap terlihat karena `.dash-loading { display: flex }` mengalahkan style bawaan `[hidden]`. Ditambahkan aturan global `[hidden] { display: none !important; }` di `styles.css`.
2. **Survey mengirim koordinat 0,0 saat kosong** — field lat/lng kosong dikirim sebagai string kosong, yang oleh backend dibaca sebagai `Number('') = 0`. Sekarang properti `lat`/`lng` dihilangkan dari payload bila tidak ada nilai, dan `focusArea()` tidak lagi mengubah nilai kosong menjadi `0`.
3. **Form survey sisa di luar viewport setelah “Pilih paket”** — urutan scroll diperbaiki: scroll ke section coverage dulu, lalu buka form dan scroll ke tengah viewport.
4. **Pesan error form menetap setelah submit sukses** — class `is-error` dan teks lama sekarang dibersihkan pada form survey, kontak, dan tiket.
5. **Koordinat GPS tidak diteruskan ke form survey** — setelah “Gunakan lokasi saya”, lat/lng perangkat kini terisi otomatis di hidden field survey.
6. **Aksesibilitas QR canvas** — canvas QRIS diberi `role="img"` dan `aria-label`.
7. **Aksesibilitas tab dan ikon** — ditambahkan `aria-controls`/`aria-labelledby`/`role="tabpanel"`, navigasi keyboard tab, `aria-live` pada hasil coverage, dan `aria-hidden` pada ikon dekoratif.
8. **Menu mobile** — sekarang juga menutup saat klik di luar menu atau menekan Escape.
9. **Hardening kecil** — `data-ticket` di-escape, guard nilai lat/lng diperketat.
10. **Metadata/PWA** — `index.html` sekarang menautkan `manifest.webmanifest` dan memakai `og.png` 1200×630 untuk preview sosial.

## Catatan / belum terselesaikan

- Login dan dashboard **belum diuji dengan akun RLRadius asli**; pengujian memakai API mock agar tidak menyentuh data pelanggan. Mapping field dashboard/tiket mengikuti bentuk respons yang diasumsikan frontend.
- Saat belum login, browser tetap mencatat request `/api/me` 401 di console/network. Ini perilaku backend yang wajar dan tidak mengganggu UI.
- Aset statis memakai cache `max-age=3600`; setelah deploy perubahan `app.js`/CSS, pengguna mungkin perlu hard refresh sampai cache kedaluwarsa.
- Request eksternal yang tersisa hanya tile OpenStreetMap dan iframe Google Maps (diizinkan CSP). Tidak ada script/style dari CDN.
- Leaflet disajikan versi unminified (147 KB); bisa diminifikasi nanti bila ingin menghemat transfer.
- Data uji form ditulis ke `DATA_DIR=/tmp/alinea-data`, bukan ke `data/`. `data/coverage.json` tidak diubah.

## 6. Audit mobile lanjutan (390 / 360 / 320 / 414 px)

Diuji ulang pada situs produksi via Chrome DevTools Protocol (`Emulation.setDeviceMetricsOverride`, touch aktif).

**Hasil ukur**
- Tidak ada overflow horizontal halaman: `scrollWidth == innerWidth` di 320, 360, 390, 414, dan 768 px.
- Elemen lebar yang keluar layar hanya dekoratif (orb hero, marquee, orbit, ribbon “Paling Diminati”) dan sudah terpotong oleh `overflow: hidden`.
- Login pelanggan kini tampil **lebih dulu** di mobile (form 601 px), info portal (297 px) di bawahnya.
- Tab dashboard pas 328 px tanpa scroll, tinggi **44 px**; input login & pencarian 49 px; tombol utama 46 px.

**Perbaikan yang diterapkan**
- Header mobile diringkas 76 → **64 px**; logo 156 px; tombol hamburger 44 px.
- Line-height H1 1.08 agar descender tidak terpotong.
- Teks mikro (label jaringan, badge area, meta coverage, hint, footer, panel dashboard) dinaikkan ke **~12 px** di mobile.
- Target sentuh: tab paket, `.btn-sm`, ikon, link footer/kontak, dan kontrol zoom peta diperbesar (38–44 px).
- Tab dashboard memakai `overflow-x: auto` sebagai cadangan bila label bertambah panjang.

**Catatan**: screenshot tersimpan di `/tmp/shots/` (mob-hero, mob-paket, mob-coverage, mob-pelanggan, mob-menu, mob-dash-ringkasan, live-mobile). Marque dan atribusi peta tetap memakai teks < 12 px karena dekoratif.

## 7. Posisi ikon hamburger (mobile)

Ditemukan: `.nav-actions` tidak punya `margin-left: auto`, sehingga saat `.nav` disembunyikan (≤1080 px) tombol hamburger menempel di samping logo, bukan di kanan header. Pada 390 px tombol berada di `x=198` (jarak kanan **148 px**); pada 620 px jarak kanan **378 px**.

Perbaikan: `@media (max-width: 1080px) { .nav-actions { margin-left: auto; } }`.

Hasil setelah perbaikan (diukur di produksi):
- 320–1080 px: tombol menempel kanan dengan jarak **14 px** (20 px pada ≥1000 px), ukuran **44×44** (≤620 px) / 42×42.
- Selisih pusat vertikal tombol vs header hanya **0,5 px**.
- Tiga garis ikon berada tepat di tengah tombol (13 px kiri/kanan, 18 px lebar).
- Menu terbuka pada `y=64` (tepi bawah header 65 px), `x=20–370` (inset 20 px), `aria-expanded` berubah `true/false`.
