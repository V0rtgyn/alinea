# Logo Alinea — versi kotak (square)

> **Acuan resmi:** `\\10.0.40.10\Alinea\Brosur\2026\Logo-Alinea`
> (disalin 17 Desember 2026). Folder ini adalah salinan kerja untuk situs.

Rekonstruksi vektor dari referensi `\\10.0.40.10\Alinea\alinea-logo-square.jpeg`.
Logo dibangun ulang dari path vektor resmi Alinea (simbol + kata "Alinea"),
bukan hasil tracing JPEG, sehingga garis tetap tajam di ukuran apa pun.

Kecocokan dengan referensi: IoU 0,94 keseluruhan; 0,97 pada elemen biru;
posisi dan ukuran selisih 1–2 px.

## Berkas

| Berkas | Isi |
| --- | --- |
| `alinea-logo-square.svg` | Vektor utama, latar transparan, teks abu `#515151` |
| `alinea-logo-square-white.svg` | Vektor dengan latar putih |
| `alinea-logo-square-dark.svg` | Vektor untuk latar gelap: warna dasar tetap, outline putih |
| `alinea-logo-square-dark-bg.svg` | Sama, dengan latar `#05070D` |
| `alinea-logo-square-dark-tight.svg` | Varian gelap, kanvas dirapatkan untuk header dan kartu LIVE NETWORK |
| `alinea-logo-square.pdf` / `alinea-logo-square-dark.pdf` | PDF vektor 1 halaman |
| `alinea-logo-square-512/1024/2048/4096.png` | PNG transparan |
| `alinea-logo-square-white-2048.png` | PNG latar putih |
| `alinea-logo-square-dark-2048.png` | PNG transparan untuk latar gelap |
| `alinea-logo-square-dark-bg-2048.png` | PNG latar gelap |

## Warna

- Biru Alinea: `#25AAE2`
- Teks (latar terang): `#515151`
- Teks (latar gelap): `#DBE7F7`
- Latar gelap: `#05070D`

## Penggunaan

- Kanvas 782 × 782 px, logo di tengah dengan margin lega (sesuai referensi).
- Jangan regangkan; selalu jaga rasio 1 : 1.
- Varian gelap **tidak mengubah warna dasar** (biru `#25AAE2`, abu `#515151`);
  logo diberi outline putih ± 8 px (pada kanvas 782) agar tetap jelas di latar gelap.
- Di ukuran kecil (≤ 64 px) gunakan hanya simbol (`logo-mark.svg`).

## Animasi

Kartu **LIVE NETWORK** memakai `public/assets/alinea-logo-square-dark-tight-animated.svg`,
yaitu varian `alinea-logo-square-dark-tight.svg` dengan aura biru berdenyut dan
sapuan kilau yang mengikuti bentuk logo. Animasi berhenti otomatis pada
`prefers-reduced-motion: reduce`.
