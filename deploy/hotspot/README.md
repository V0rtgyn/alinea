# Deploy Halaman Hotspot MikroTik

Panduan singkat untuk operator: memasang halaman login voucher di router
MikroTik dan menghubungkannya ke server Alinea (`https://alineanetwork.id`).
Detail teknis ada di [`HOTSPOT.md`](../../HOTSPOT.md).

## 1. Prasyarat

- Hotspot MikroTik sudah berjalan dan autentikasi memakai RADIUS **RLRadius**.
- Voucher/profile hotspot sudah dibuat di RLRadius (misalnya `1JAM`, `3HARI`,
  `1HARI`, `7HARI`). Nama profile harus sama dengan yang dipakai di pool lokal.
- Server Alinea aktif, `HOTSPOT_ENABLED=true`, dan dapat diakses publik.
- `HOTSPOT_PUBLIC_URL` di server sama dengan alamat API yang dipakai halaman.

## 2. Build halaman login

Dari root repository:

```bash
bun scripts/build-hotspot.js --api-base https://alineanetwork.id
```

Hasil: `deploy/hotspot/login.html` (sekitar 350 KiB, CSS/JS/logo sudah inline).
Build ulang setiap kali `public/hotspot/` berubah. Jangan edit `login.html`
secara manual.

Halaman login memuat: form voucher, tombol beli QRIS, **slider banner promo**,
**himbauan MAC perangkat** (matikan MAC acak agar perangkat tidak dianggap baru),
dan **FAQ** berisi pertanyaan umum (login, pembayaran, masa aktif, MAC, kontak
admin).

Slider promo ada di `public/hotspot/index.html` (`[data-promo-slide]`): tambah
atau ubah `<li class="promo-slide">` beserta `.promo-badge`, `.promo-title`,
`.promo-sub`, dan tautan CTA-nya. Jumlah titik navigasi (`.promo-dot`) harus
sama dengan jumlah slide. Slider berhenti otomatis saat kursor/fokus berada di
atasnya atau saat pengguna memilih `prefers-reduced-motion`.

## 3. Unggah ke router

1. Backup halaman lama lebih dulu. Lewat WinBox: **Files**, klik kanan
   `hotspot/login.html` → **Download** (atau salin ke `login.html.bak`).
2. Cek direktori HTML hotspot:
   `/ip hotspot profile print detail` → lihat `html-directory`
   (umumnya `hotspot`).
3. Upload `deploy/hotspot/login.html` ke router:
   - WinBox: drag & drop ke **Files** → folder `hotspot`, atau
   - SCP/FTP:
     ```bash
     scp deploy/hotspot/login.html admin@192.168.88.1:hotspot/login.html
     ```
4. Pastikan nama berkas tepat `login.html` dan menggantikan berkas lama.

## 4. Terapkan walled garden + jendela bayar 5 menit

Berkas `deploy/hotspot/walled-garden.rsc` (butuh **RouterOS 7.x**, diuji di 7.24.8) **dibangun** dari katalog
`deploy/hotspot/payment-domains.json` (108 root domain: WhatsApp, e-wallet,
bank nasional, bank daerah, QRIS/gateway). Jangan edit `.rsc` manual:

```bash
bun scripts/build-walled-garden.js
```

Upload `deploy/hotspot/walled-garden.rsc` ke router, lalu:

```routeros
/import file-name=walled-garden.rsc
```

Yang dipasang skrip ini:

1. **Portal selalu terbuka** — `alineanetwork.id` + seluruh subdomainnya
   (`*.alineanetwork.id`) dan `pay.tristan.center`, tanpa batas waktu, agar
   halaman login/status/kode tetap bisa dibuka walau jendela gratis habis.
   Ini memakai tabel `/ip hotspot walled-garden` (host-form) karena hanya tabel
   itu yang mendukung wildcard.
2. **Domain pembayaran lewat address-list `hg-pay`** — WhatsApp, e-wallet,
   m-banking, dan QRIS/gateway (108 root domain). Satu-satunya aturan di
   `/ip hotspot walled-garden ip` adalah:

   ```
   add action=accept dst-address-list=hg-pay src-address-list=hg-window
   ```

   Client di luar `hg-window` tidak bisa membuka domain pembayaran sebelum
   login.
3. **`hg-pay` diisi dari cache DNS router** — scheduler `alinea-hg-pay`
   (interval 5s) memindai `/ip dns cache`, lalu memasukkan semua IP dari nama
   yang berakhiran salah satu root domain katalog (termasuk subdomain dan
   CNAME/CDN-nya) dengan `timeout=20m`. Ini pengganti wildcard: walled-garden
   ip **tidak mendukung** `dst-host=*.domain` (entry seperti itu ditandai
   INVALID di RouterOS 7.24). Saat impor, apex + `www.` dari setiap domain
   juga di-resolve langsung supaya aplikasi bisa konek tanpa menunggu.
4. **Jendela 5 menit otomatis** — scheduler `alinea-hg-window` (interval 10s)
   memindai `/ip hotspot host`. Hanya host baru (uptime < 1 menit) dengan
   `authorized=false` yang dimasukkan ke `hg-window` (`timeout=5m`) dan
   ditandai di `hg-seen` (`timeout=2h`) supaya disconnect/reconnect tidak
   memberi jendela baru. Saat jendela habis, conntrack host tersebut diputus
   sekali (ditandai `hg-done`) agar koneksi WhatsApp yang sudah established
   tidak bertahan tanpa batas.

Cek status:

```routeros
/ip hotspot walled-garden print where comment~"alinea-hg"
/ip hotspot walled-garden ip print
/ip firewall address-list print count-only where list="hg-pay"
/ip firewall address-list print where list="hg-window"
/ip firewall address-list print where list="hg-seen"
/ip firewall address-list print where list="hg-done"
/system scheduler print where name~"alinea-hg"
```

Uji:

1. Dari perangkat baru (belum login), buka `https://wa.me` → harus terbuka.
2. Cek IP perangkat muncul di `hg-window` dengan sisa waktu < 5 menit.
3. Tunggu >5 menit → `https://wa.me` gagal, tetapi halaman login hotspot tetap
   terbuka.
4. Login dengan voucher → internet normal (batas hanya berlaku sebelum login).
5. Untuk mengulang uji dari perangkat yang sama:

```routeros
/ip firewall address-list remove [find where list="hg-window"]
/ip firewall address-list remove [find where list="hg-seen"]
/ip firewall address-list remove [find where list="hg-done"]
```

### Batasan yang perlu diketahui

- **Tidak mungkin benar-benar "semua" bank/e-wallet.** Aplikasi memakai CDN dan
  domain yang berubah-ubah. Daftar ini mencakup 108 root domain utama; bila ada
  bank yang gagal dibuka, tambahkan domainnya ke `payment-domains.json` lalu
  build + impor ulang. Cek domain yang dipakai aplikasi dari log DNS router
  (`/ip dns cache print where name~"bank"`).
- **Domain yang belum pernah di-resolve** belum ada di `hg-pay`, jadi koneksi
  pertama bisa tertunda sampai 5 detik (interval scheduler). Setelah itu
  alamatnya bertahan 20 menit.
- **Jangan menambahkan domain CDN umum** (`*.googleapis.com`, `*.cloudflare.com`,
  `*.akamai.net`) — itu membuka jalan internet gratis, bukan hanya pembayaran.
- **MAC acak (randomized MAC)** memberi IP baru sehingga bisa mendapat jendela
  baru (dibatasi `hg-seen` 2 jam per IP). Bila ini menjadi masalah, aktifkan
  pendataan MAC di router atau naikkan `SEEN_TIME` di generator.
- **DNS over HTTPS/DoT** (Private DNS di Android) melewati resolver router dan
  tidak bisa di-walled-garden. Jika pembeli memakai Private DNS, minta
  menonaktifkannya sementara.
- Aplikasi yang memerlukan Play Integrity/Play Services bisa tetap menolak
  transaksi walau domain bank sudah terbuka; ini di luar kendali walled garden.
- Walled garden berbasis alamat IP hasil cache DNS; jika sebuah bank berpindah
  CDN, alamat baru masuk otomatis saat client melakukan resolusi berikutnya.


## 5. Konfigurasi server

Isi `.env` di server (lihat `.env.example`), minimal:

```dotenv
HOTSPOT_ENABLED=true
HOTSPOT_PUBLIC_URL=https://alineanetwork.id
HOTSPOT_ADMIN_USER=admin
HOTSPOT_ADMIN_PASSWORD=<password acak min. 12 karakter>
# HOTSPOT_ADMIN_TOKEN=<token opsional untuk API/otomasi>
HOTSPOT_ALLOWED_ORIGINS=*
TRISTANPAY_MODE=sandbox
TRISTANPAY_API_KEY=tp_test_...
TRISTANPAY_WEBHOOK_SECRET=...
```

Untuk halaman yang dilayani router, `HOTSPOT_ALLOWED_ORIGINS=*` paling aman.
Bila dibatasi, sertakan origin router (misalnya `http://10.5.50.1`).

Restart layanan:

```bash
systemctl restart alinea-web
systemctl status alinea-web --no-pager
```

## 6. Impor voucher

Voucher dibuat di RLRadius, diekspor ke CSV/Excel, lalu diimpor. Cara termudah
lewat dashboard `https://voucher.alineanetwork.id` (login dengan
`HOTSPOT_ADMIN_USER` + `HOTSPOT_ADMIN_PASSWORD`) → **Impor massal** → tempel
daftar kode → pilih profil.

Alternatif CLI di server:

```bash
bun scripts/import-vouchers.js vouchers.csv --batch rlradius-2026-12
```

Catatan: paket bisa berupa bundel (`quantity`). Untuk paket `1 Jam × 5`, satu
order membutuhkan 5 voucher `1JAM`; stok dianggap habis bila voucher tersisa
kurang dari jumlah tersebut.

Cek stok:

```bash
curl -s -H "Authorization: Bearer $HOTSPOT_ADMIN_TOKEN" \
  https://alineanetwork.id/api/hotspot/stock
```

## 6a. Dashboard voucher

Dashboard statis dilayani server Alinea, bukan router. Aktifkan dengan
`HOTSPOT_ADMIN_HOST=voucher.alineanetwork.id` lalu arahkan DNS subdomain itu ke
server yang sama. Dashboard juga tetap bisa dibuka di
`https://alineanetwork.id/hotspot-admin/`.

Fitur: stok per paket, impor massal/tambah satu kode, filter & hapus voucher
belum terjual, ekspor CSV, daftar order, dan tombol **Penuhi** untuk order
`PAID` yang menunggu stok.

## 7. Uji

- Buka `http://<ip-router>/login` dari perangkat yang belum terautentikasi.
  Halaman harus tampil lengkap (CSS, logo, daftar paket).
- Cek API: `curl -s https://alineanetwork.id/api/hotspot/health`.
- Login dengan satu kode voucher percobaan.
- Beli voucher memakai `TRISTANPAY_MODE=mock` atau sandbox, lalu pastikan kode
  muncul setelah pembayaran dan bisa dipakai login.
- Uji dari jaringan luar hotspot: halaman menampilkan mode pratinjau dan
  pembelian tetap berjalan.

## 8. Troubleshooting

| Gejala | Penyebab umum | Tindakan |
|---|---|---|
| QR tidak muncul | Payload `qr_string` kosong atau pustaka QR tidak termuat | Pastikan `login.html` hasil build terbaru (QRCode di-inline). Payload datang dari `qris_content` TristanPay |
| Error CORS / "Tidak dapat menghubungi server" | Origin router tidak diizinkan | Set `HOTSPOT_ALLOWED_ORIGINS=*` atau tambahkan origin router |
| Halaman redirect loop | `login.html` lama masih terpasang, atau form action salah | Pastikan `login.html` hasil build terpasang; cek `action="$(link-login-only)"` |
| Voucher ditolak | Kode salah huruf besar/kecil, profile beda, atau user belum ada di RLRadius | Kode dinormalkan ke huruf besar; samakan nama profile; pastikan user hotspot ada di RLRadius |
| Stok habis | Pool lokal kosong atau kurang dari jumlah bundel | Pembelian baru ditolak sampai stok cukup diimpor. Order yang telanjur `PAID` tanpa kode terisi otomatis saat impor |
| Halaman tampil tanpa gaya | `login.html` tidak lengkap atau CSP router | Build ulang dan upload ulang; jangan memisahkan CSS/JS |
| Pembayaran tidak terkonfirmasi | Webhook URL salah atau signature gagal | Pastikan callback `https://alineanetwork.id/api/hotspot/payment/callback` dan webhook secret benar. Cek `GET /api/hotspot/health` (`payment.webhookConfigured`) |
| WhatsApp/m-banking tidak bisa dibuka | `hg-window` habis (>5 menit), IP belum ada di `hg-pay`, atau domain belum masuk katalog | Cek `/ip firewall address-list print where list="hg-window"` dan `... list="hg-pay"`. Tambah domain ke `payment-domains.json`, build, impor ulang |
| `hg-pay` kosong | Belum ada resolusi DNS untuk domain katalog, atau scheduler mati | `/system scheduler print where name="alinea-hg-pay"`, lalu akses satu domain katalog dan cek lagi |
| Semua situs terbuka sebelum login | `hg-window`/`hg-seen` berisi IP lama atau walled-garden terlalu lebar | Jangan tambah domain CDN umum; bersihkan ketiga list lalu uji ulang |
| Pembeli memakai Private DNS | DoT/DoH melewati resolver router | Minta nonaktifkan Private DNS sementara, atau gunakan jaringan lain untuk bayar |
