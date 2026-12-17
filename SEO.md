# SEO — Alinea Network

Tanggal: 17 Desember 2026 · Domain: `https://alineanetwork.id`

## 1. Ringkasan implementasi

| Area | Status |
|---|---|
| Title & meta description | Dioptimalkan (62 & 152 karakter) |
| Canonical | `https://alineanetwork.id/` (semua route SPA mengarah ke root) |
| Robots meta | `index, follow, max-image-preview:large` |
| Open Graph | title, description, type, url, site_name, locale, image 1200×630 + alt |
| Twitter Card | `summary_large_image` + gambar & alt |
| Geo meta | `geo.region ID-JB`, `geo.placename`, `geo.position`, `ICBM` |
| Structured data | **LocalBusiness**, **WebSite**, **FAQPage** (3 blok JSON-LD valid) |
| Sitemap | `/sitemap.xml` (200, `application/xml`) |
| robots.txt | allow semua, disallow `/api/`, menunjuk sitemap |
| Heading | H1 tunggal + konteks “internet fiber optik Majalengka” via `.sr-only` |
| Konten tanpa JS | `<noscript>` berisi 4 paket Home + harga dan ringkasan paket bisnis |
| Performa | preconnect/dns-prefetch tile OSM, preload logo, `loading="lazy"` pada iframe peta |

## 2. Structured data

### LocalBusiness
- Nama: Alinea Network · `alternateName` Alinea_Network
- Telepon: `+6282249337310` · harga: `Mulai Rp125.000` (paket bisnis/enterprise: penawaran khusus)
- Alamat lengkap Cicurug, Majalengka 45412 + koordinat `-6.847096, 108.2318731`
- Jam buka: Sen–Jum 09.00–17.00, Sab 09.00–15.30 (sesuai Google Maps)
- `hasMap` + `sameAs`: tautan Google Maps
- `parentOrganization`: PT. Sinergi Multidata Utama
- `areaServed`: Kab. Majalengka, Kec. Majalengka, Jatiwangi, Kadipaten, Cikijing, Sumberjaya
- `hasOfferCatalog`: 7 paket — Home Eco–Lite dengan harga tetap, Bisnis/Enterprise tanpa harga publik (hubungi kami)

### FAQPage
6 pertanyaan disalin persis dari bagian FAQ yang terlihat: pemasangan, FUP, cek coverage, login pelanggan, pembayaran, paket bisnis.

### WebSite
Menautkan `publisher` ke entitas LocalBusiness (`@id` bersama).

## 3. Perbaikan teknis terkait SEO

1. **Aset anti-cache-basi**: `server.js` menyuntikkan `?v=<mtime app.js+styles.css>` ke URL aset saat menyajikan HTML. HTML sendiri `Cache-Control: no-cache`. Ini memastikan crawler & pengunjung selalu mendapat JS/CSS terbaru meski edge Cloudflare menyimpan salinan lama.
2. **Purge Cloudflare** diubah menjadi `purge_everything` setiap deploy.
3. CSP diperluas untuk beacon Cloudflare Web Analytics (`static.cloudflareinsights.com`) agar tidak diblokir dan data kunjungan tetap tercatat.
4. Jam layanan pada halaman kontak diselaraskan dengan Google Maps.

## 4. Verifikasi produksi

```
title 62 char · description 152 char · canonical OK · robots OK
og:image + alt + twitter:card OK · geo.region OK · preconnect OK
JSON-LD: LocalBusiness (7 offer), WebSite, FAQPage (6 pertanyaan) — valid
/robots.txt 200 text/plain · /sitemap.xml 200 application/xml
assets ?v=… 200 text/javascript & text/css
/paket 200 (canonical ke root)
HTML baru → browser memuat app.js versi baru (paket Home Eco/Silver/Gold/Lite)
```

## 5. Rekomendasi lanjutan (di luar kode)

1. Daftarkan `https://alineanetwork.id` di **Google Search Console**, kirim sitemap, pantau Coverage & Core Web Vitals.
2. Verifikasi/optimalkan **Google Business Profile** “Alinea_Network” (kategori Internet Service Provider, jam, foto, layanan, posting).
3. Kumpulkan backlink lokal: direktori ISP, sponsor komunitas Majalengka, situs desa/sekolah.
4. Tambah halaman konten lokal (mis. “Pasang WiFi Majalengka”, “Internet Jatiwangi”) bila ingin menargetkan kata kunci per kecamatan — saat ini satu landing page.
5. Minifikasi Leaflet (147 KB) atau muat peta hanya saat section coverage mendekati viewport untuk LCP lebih baik.
6. ~~Konversi `og.png` (379 KB) ke WebP/JPEG ~120 KB untuk preview sosial lebih cepat.~~ **Selesai:** `og.jpg` 64 KB (1200×630) dan ikon PWA 192/512 + apple-touch-icon sudah dipasang.
