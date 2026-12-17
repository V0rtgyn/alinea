# Brand Alinea Network

Logo di-vektor ulang dari foto logo resmi di Google Maps (Desember 2026).
Semua teks pada logo sudah menjadi path, jadi tidak bergantung pada font.

Logo kotak mengacu ke `\\10.0.40.10\Alinea\Brosur\2026\Logo-Alinea`
(salinan lokal: `brand/square/`). Folder NAS tersebut adalah acuan resmi untuk
varian square, termasuk SVG, PNG, dan PDF.

## Warna

| Peran | Hex |
| --- | --- |
| Biru Alinea | `#25AAE2` |
| Abu-abu logo (latar terang) | `#515151` |
| Teks terang (latar gelap) | `#DBE7F7` |
| Tagline (latar gelap) | `#93A4BC` |
| Latar gelap | `#05070D` |

## Berkas

| Berkas | Keterangan |
| --- | --- |
| `logo.svg` | Logo resmi untuk latar terang, vektor, latar transparan |
| `logo-dark.svg` | Varian untuk latar gelap (bagian abu-abu diterangkan) |
| `logo-animated.svg` | Varian gelap + aura berdenyut dan kilau berkala |
| `logo-mark.svg` | Simbol saja (square), latar transparan, untuk ukuran kecil |
| `logo-square.svg` | Logo kotak lengkap (simbol + kata “Alinea”), latar transparan |
| `logo-mark-bright.svg` | Simbol versi terang untuk latar gelap (arsip, tidak lagi dipakai) |
| `alinea-logo-square-dark-tight-animated.svg` | Logo kotak gelap untuk kartu LIVE NETWORK: aura biru berdenyut + kilau berkala |
| `logo.png` | Ekspor PNG 3000 px, latar transparan |
| `logo.pdf` | Ekspor PDF vektor, 1 halaman |
| `logo-mark.png` | Simbol 1024 px, latar transparan |
| `logo-square.png` | Logo kotak lengkap 1024 px, latar transparan |
| `icon.svg` | Ikon/favicon 512 px, hanya simbol, latar transparan |
| `sinergi-logo.png` | Logo PT Sinergi Multidata Utama, latar transparan |
| `source-logo.jpg` | Foto logo Alinea dari Google Maps |
| `source-sinergi.png` | Foto logo Sinergi dari Google Maps |

Berkas siap pakai juga tersedia di `public/assets/` dan dapat diakses langsung dari situs:

- <https://alineanetwork.id/assets/logo.svg>
- <https://alineanetwork.id/assets/logo.png>
- <https://alineanetwork.id/assets/logo.pdf>
- <https://alineanetwork.id/assets/logo-animated.svg>
- <https://alineanetwork.id/assets/logo-mark.png>
- <https://alineanetwork.id/assets/logo-square.svg>
- <https://alineanetwork.id/assets/sinergi-logo.png>

## Catatan animasi

`logo-animated.svg` selalu menampilkan logo dalam keadaan utuh. Animasi hanya
menambahkan aura dan kilau, sehingga tetap terbaca bila animasi tidak berjalan.
`prefers-reduced-motion` mematikan kilau dan denyut aura.

## Regenerasi ekspor

```bash
rsvg-convert -w 3000 logo.svg -o ../public/assets/logo.png
rsvg-convert -f pdf -o ../public/assets/logo.pdf logo.svg
rsvg-convert -w 1024 logo-mark.svg -o ../public/assets/logo-mark.png
cp square/alinea-logo-square.svg ../public/assets/logo-square.svg
cp square/alinea-logo-square-1024.png ../public/assets/logo-square.png
rsvg-convert -w 512 square/alinea-logo-square-dark-bg.svg -o ../public/assets/icon-512.png
rsvg-convert -w 192 square/alinea-logo-square-dark-bg.svg -o ../public/assets/icon-192.png
rsvg-convert -w 180 square/alinea-logo-square-dark-bg.svg -o ../public/assets/apple-touch-icon.png
cp icon.svg ../public/assets/favicon.svg
```

`alinea-logo-square-dark-tight-animated.svg` dibuat dari
`square/alinea-logo-square-dark-tight.svg` dengan tambahan aura radial dan
sapuan kilau (mask mengikuti bentuk logo). Animasi dimatikan otomatis saat
`prefers-reduced-motion: reduce`.
