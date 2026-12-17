# Alinea Network — Website & Customer Hub

Website interaktif ISP **Alinea Network** (Majalengka) dengan tema **dark neon glow**, fitur **cek coverage area**, dan **area pelanggan** yang terintegrasi langsung ke REST API **RLRadius**.

> Didukung oleh **PT. Sinergi Multidata Utama**.

---

## 1. Ringkasan

| Item | Nilai |
|---|---|
| Domain | `alineanetwork.id` + `www.alineanetwork.id` |
| Publikasi | Cloudflare Tunnel `alinea-network` (`fafa950d-2590-4207-a138-89bc2de3edb6`) |
| Runtime | Bun (JavaScript/ES modules terbaru) |
| Server | LXC CT **165** `alinea-web` · Debian 13 · `172.72.4.222/24` |
| Proxmox | `vps4-sma` (`10.0.32.36`) |
| Billing | RLRadius — `https://alineanetwork.rlradius.app` |
| Aplikasi | `/opt/alinea` (CT 165) |
| Repository | `https://github.com/V0rtgyn/alinea` (private) |
| Status | **live** — `https://alineanetwork.id` |

## 2. Fitur

### Publik
- Landing page interaktif: hero animasi jaringan, statistik, marquee, reveal on scroll.
- Paket **Home / Bisnis / Enterprise** dengan tab dan kartu harga:
  - Home Eco **Rp125.000** (10 Mbps), Home Silver **Rp165.000** (20 Mbps),
    Home Gold **Rp220.000** (30 Mbps), Home Lite **Rp240.000** (50 Mbps).
  - Bisnis: Biz Gold **Rp425.000** (30 Mbps), Biz Lite **Rp775.000** (50 Mbps),
    Biz Pro **Rp1.100.000** (100 Mbps), Biz Dedicated (penawaran khusus).
- SEO: canonical, Open Graph/Twitter, geo meta, JSON-LD LocalBusiness/WebSite/FAQPage,
  sitemap, robots, dan fallback `<noscript>` berisi paket & harga. Lihat `SEO.md`.
- **Cek coverage area**:
  - pencarian desa/kecamatan (data indikatif di `data/coverage.json`);
  - deteksi lokasi GPS + perhitungan jarak ke POP (Haversine);
  - peta Leaflet gelap dengan marker POP, radius layanan, dan status area;
  - form pengajuan survey gratis (tersimpan di `data/leads.jsonl`).
- Kontak, FAQ, testimoni, peta kantor.
- Form kontak tersimpan sebagai lead.
- **Looking Glass** publik: status backbone/OLT, latensi, ketersediaan 24 jam, dan throughput uplink dari Prometheus/Grafana NOC, plus latensi layanan populer (Google, YouTube, WhatsApp, Instagram, TikTok, Facebook, Shopee, Tokopedia, Netflix, Discord, Mobile Legends) yang diukur dengan koneksi TCP dari NOC. Riwayat latensi disimpan di `data/looking-glass-history.json` dan ditampilkan sebagai grafik tren 1 jam. Hanya metrik publik yang diambil; sesi pelanggan, ONU, IP internal, CPU/RAM tidak pernah dikirim ke browser.
- Halaman legal: `/syarat-langganan`, `/kebijakan-privasi`, `/kebijakan-penggunaan-wajar`.

### Hotspot & voucher
- Halaman login hotspot MikroTik bertema Alinea (`/hotspot`), bisa dibuka langsung
  dari router sebagai `login.html` mandiri.
- Login memakai kode voucher RLRadius; mendukung CHAP MikroTik dan password terpisah.
- Pembelian voucher online dengan QRIS TristanPay: pilih paket, bayar, kode voucher
  tampil otomatis setelah pembayaran terverifikasi. Paket murah dijual sebagai
  bundel beberapa kode agar memenuhi minimum Rp10.000 gateway.
- Pool voucher diimpor dari RLRadius (voucher tetap dikelola RLRadius untuk masa
  aktif, kuota, dan autentikasi RADIUS).
- Dashboard voucher di `voucher.alineanetwork.id` (juga `/hotspot-admin/`):
  stok per paket, impor massal/tambah kode, filter & hapus voucher belum terjual,
  ekspor CSV, dan pemantauan order. Login memakai akun admin
  (`HOTSPOT_ADMIN_USER` + `HOTSPOT_ADMIN_PASSWORD`).
  Panduan lengkap: `HOTSPOT.md`.

### Area pelanggan (RLRadius)
- Login dengan nomor WhatsApp (opsional password).
- Dashboard: profil, layanan, status online/offline, tagihan belum lunas, tiket, WiFi/ONU.
- Tagihan: daftar tagihan + **pembayaran QRIS** (generate via RLRadius) dengan polling status.
- Tiket: daftar, detail progres/balasan, buat tiket, balas, tutup tiket.
- WiFi: status ONU/SSID dari GenieACS (read-only).
- Sesi disimpan sebagai cookie **HttpOnly + Secure + SameSite=Lax**, isi token dienkripsi **AES-256-GCM**. Token RLRadius tidak pernah dikirim ke browser.

### Keamanan
- Tanda tangan HMAC-SHA256 RLRadius hanya di server.
- Validasi input, rate limit login/lead/payment/ticket, origin check untuk POST.
- CSP ketat, tanpa inline script, aset vendor lokal (Leaflet + QRCode).
- Rahasia hanya di `.env` (600) di server.

## 3. Struktur proyek

```
/root/alinea
├── server.js                 # Bun HTTP server + routing API
├── lib/
│   ├── rlradius.js           # Klien HMAC RLRadius
│   ├── session.js            # Cookie sesi AES-256-GCM
│   ├── coverage.js           # Pencarian area + Haversine + POP
│   ├── looking-glass.js      # Metrik publik dari Prometheus/Grafana NOC
│   └── hotspot/              # Pool voucher, TristanPay, order, router API
├── data/
│   ├── coverage.json         # Dataset POP/area (editable)
│   ├── looking-glass.json    # Pemetaan perangkat → label publik
│   └── hotspot/              # packages.json, vouchers.json, orders.json
├── public/
│   ├── index.html
│   ├── legal/                # Syarat, privasi, penggunaan wajar
│   ├── hotspot/              # UI login + beli voucher
│   ├── hotspot-admin/        # Dashboard voucher (voucher.alineanetwork.id)
│   ├── assets/{styles.css,legal.css,app.js,logo.svg,favicon.svg}
│   └── vendor/{leaflet,qrcode.min.js}
├── deploy/                   # Skrip bantu deploy + template hotspot MikroTik
├── scripts/                  # build-hotspot, import-vouchers
├── tests/                    # Uji unit hotspot
├── HOTSPOT.md                # Panduan hotspot, TristanPay, RLRadius
├── .env.example
└── README.md
```

## 4. Konfigurasi `.env`

```dotenv
PORT=3000
HOST=127.0.0.1

RLRADIUS_BASE=https://alineanetwork.rlradius.app
RLRADIUS_API_KEY=...
RLRADIUS_SECRET=...

SESSION_SECRET=<32+ karakter acak>
ADMIN_WHATSAPP=628xxxxxxxxxx
DATA_DIR=./data

# Prometheus backend Grafana NOC untuk fitur Looking Glass (opsional;
# default http://172.72.4.204:9090)
PROMETHEUS_URL=http://172.72.4.204:9090
```

> `ADMIN_WHATSAPP` dipakai untuk tautan WhatsApp di halaman kontak. Nomor resmi dari Google Maps: **+62 822-4933-7310** (``6282249337310``). Ganti bila ada nomor admin baru.

## 5. Menjalankan lokal

```bash
cd /root/alinea
bun install          # hanya untuk menyiapkan aset vendor
cp .env.example .env # isi nilai sebenarnya
bun server.js
# buka http://127.0.0.1:3000
```

Aset vendor (Leaflet & QRCode) sudah disalin ke `public/vendor/`, sehingga runtime di CT tidak membutuhkan `node_modules`.

## 6. Data coverage

`data/coverage.json` berisi:
- `pops`: titik POP/ODC dengan koordinat, radius layanan, kapasitas.
- `areas`: desa/kecamatan dengan status `available` / `survey` / `planned`, kecepatan, target waktu.

Data bersifat **indikatif** dan ditampilkan sebagai estimasi. Status final ditentukan survey ODP. Perbarui file ini saat ada ekspansi jaringan; server membaca ulang otomatis ketika mtime berubah.

## 7. Integrasi RLRadius

Autentikasi:

```
dataToSign = "{timestamp}.{nonce}.{apiKey}.{body}"
signature  = HMAC-SHA256(dataToSign, secretKey)
header     = X-API-KEY, X-TIMESTAMP, X-NONCE, X-SIGNATURE
```

Endpoint yang dipakai:
- `POST /rest/v1/client/login`
- `GET /rest/v1/client/dashboard`
- `GET /rest/v1/client/tagihan` (+ `/riwayat`, `/pay`, `/status`)
- `GET/POST /rest/v1/client/tiket` (+ detail, reply, close)
- `GET /rest/v1/client/wifi`

Dokumentasi resmi: `https://<tenant>.rlradius.app/docs/rest-api`.

## 8. Deploy

Lihat laporan detail:
- `DEPLOY-PROXMOX.md` — pembuatan CT 165.
- `DEPLOY-CLOUDFLARE.md` — tunnel + DNS.
- `TEST-API.md` — hasil uji API.
- `FRONTEND-QA.md` — hasil uji frontend.

Ringkasan alur:

1. CT 165 dibuat, Bun dipasang, systemd unit disiapkan.
2. Kode + `.env` dipush ke `/opt/alinea`, permission dirapikan.
3. `systemctl enable --now alinea-web`.
4. `cloudflared` dipasang di CT dengan token tunnel.
5. DNS `@` dan `www` diarahkan ke `<tunnel-id>.cfargotunnel.com` (lihat laporan).
6. Uji `https://alineanetwork.id/api/health`.

## 9. Operasional

```bash
# dari host Proxmox
pct exec 165 -- systemctl status alinea-web --no-pager
pct exec 165 -- journalctl -u alinea-web -n 100 --no-pager
pct exec 165 -- systemctl restart alinea-web
pct exec 165 -- systemctl status cloudflared --no-pager

# uji lokal di CT
pct exec 165 -- curl -s http://127.0.0.1:3000/api/health
```

Backup data lead:

```bash
pct exec 165 -- tar -czf - -C /opt/alinea data | cat > alinea-data-$(date +%F).tar.gz
```

## 10. Catatan & batasan

- Dataset coverage adalah estimasi operasional; verifikasi ODP sebelum menjanjikan instalasi.
- Harga paket di frontend adalah konten pemasaran dan dapat diubah di `public/assets/app.js` (`PACKAGES`).
- Fitur WiFi bersifat read-only untuk menghindari perubahan konfigurasi ONU tanpa konfirmasi.
- Pembayaran QRIS bergantung pada channel yang aktif di tenant RLRadius. Jika QRIS tidak tersedia, API akan mengembalikan pesan error yang ditampilkan ke pelanggan.
- Nomor WhatsApp admin harus diisi sebelum go-live.
