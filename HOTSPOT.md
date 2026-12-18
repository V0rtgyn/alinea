# Hotspot Voucher Portal

Portal login hotspot MikroTik + penjualan voucher QRIS untuk **Alinea Network**.
Halaman login dilayani langsung oleh router; pembelian voucher dan verifikasi
pembayaran ditangani server Alinea (`https://alineanetwork.id`).

Dokumen ini mencakup alur, arsitektur, konfigurasi, kontrak API, setup TristanPay,
pengelolaan pool voucher, deployment MikroTik, keamanan, dan operasional.

---

## 1. Ringkasan

| Komponen | Lokasi | Fungsi |
|---|---|---|
| Halaman hotspot | `public/hotspot/` → `deploy/hotspot/login.html` | Login voucher + pembelian QRIS, mandiri tanpa aset eksternal |
| API hotspot | `lib/hotspot/router.js` | Endpoint publik dan admin `/api/hotspot/*` |
| Logika bisnis | `lib/hotspot/service.js` | Order, rekonsiliasi, callback, fulfillment |
| Pool voucher | `lib/hotspot/store.js` + `data/hotspot/` | Stok voucher, assignment atomik, order |
| Pembayaran | `lib/hotspot/tristanpay.js` | TristanPay QRIS (`pay.tristan.center`; sandbox/live/mock) |
| Dashboard voucher | `public/hotspot-admin/` | Kelola stok, impor kode, pantau order (`voucher.alineanetwork.id`) |
| Build | `scripts/build-hotspot.js` | Menyatukan HTML/CSS/JS/logo menjadi satu berkas |
| Impor | `scripts/import-vouchers.js` | Impor voucher hasil ekspor RLRadius |
| Router | `deploy/hotspot/walled-garden.rsc` | Izinkan portal + API sebelum login |

Voucher **tidak dibuat** oleh server ini. Voucher dibuat di RLRadius, diekspor,
lalu diimpor ke pool lokal. Lihat bagian [4](#4-kenapa-pool-voucher).

---

## 2. Alur

### 2.1 Login dengan voucher

1. Perangkat terhubung ke SSID hotspot dan membuka halaman apa pun.
2. Router mengarahkan ke `login.html` dan menyisipkan variabel MikroTik:
   `$(link-login-only)`, `$(link-orig)`, `$(mac)`, `$(ip)`, `$(chap-id)`,
   `$(chap-challenge)`, `$(error)`.
3. Pengguna memasukkan kode voucher. Halaman menormalkan kode ke huruf besar.
4. Jika hotspot memakai CHAP, halaman menghitung
   `MD5(chap-id + password + chap-challenge)` dan mengirim hasilnya sebagai
   `password`. Jika tidak, password = kode (atau password yang diisi pengguna).
5. Form di-POST ke `$(link-login-only)` dengan field `username`, `password`,
   `dst=$(link-orig)`, dan `popup=true`.
6. Router memverifikasi ke RADIUS RLRadius. Voucher harus sudah ada sebagai
   user hotspot di RLRadius.

### 2.2 Beli voucher QRIS
1. Halaman memuat `GET /api/hotspot/config`: brand, paket aktif, harga, dan
   stok per profile.
2. Pengguna memilih paket dan mengisi nama/WhatsApp, lalu halaman
   memanggil `POST /api/hotspot/orders`. Bila `WAGATEWAY_DEVICE_TOKEN` diisi,
   nomor WhatsApp **wajib** karena kode voucher dikirim ke nomor itu. Paket
   bisa berupa **bundel** beberapa voucher (mis. 5 kode 1 jam untuk memenuhi
   minimum Rp10.000 TristanPay). Bila stok voucher kurang dari jumlah bundel,
   server menolak lebih awal dengan `409`.
3. Server memvalidasi paket, mengambil **harga dari server** (bukan dari
   browser), membuat transaksi QRIS di TristanPay, lalu menyimpan order
   `PENDING` beserta `qris_content` (payload EMVCo).
4. Halaman menampilkan QR melalui proxy
   payload `qr_string` yang dirender di perangkat memakai pustaka QR lokal
   (`qrcode.min.js`, ikut di-inline saat build). Proxy
   `GET /api/hotspot/orders/<id>/qr` hanya dipakai bila penyedia memberi `qr_url`.
5. Halaman melakukan polling `GET /api/hotspot/orders/<id>` setiap ±4 detik.
   Server merekonsiliasi status ke TristanPay (throttle 8 detik; lebih agresif
   mendekati kedaluwarsa).

### 2.3 Callback, polling, fulfillment

1. TristanPay mengirim `POST /api/hotspot/payment/callback` dengan header
   `X-TristanPay-Signature` dan `X-TristanPay-Timestamp`.
2. Server memverifikasi HMAC-SHA256 atas `timestamp + raw body` memakai webhook
   secret, dan menolak timestamp lebih tua dari 5 menit (anti-replay).
3. Order ditandai `PAID` (idempoten), lalu **sebanyak `quantity`** voucher
   dengan profile yang cocok diambil dari pool dan ditandai `sold`. Assignment
   bersifat semua-atau-tidak-sama-sekali agar tidak ada order yang menerima
   kode sebagian.
4. Pembelian baru untuk profile yang stoknya kosong **ditolak lebih awal**
   (`409`) agar pembeli tidak tertagih tanpa voucher. `fulfillment="awaiting_stock"`
   hanya terjadi pada kondisi balapan, mis. dua pembeli terakhir membuat order
   bersamaan sehingga satu kehabisan stok setelah pembayaran. Voucher otomatis
   di-assign saat batch baru diimpor (`importVouchers` memanggil
   `fulfillPaidOrders`).
5. Polling berikutnya menampilkan kode voucher. Kode juga dikirim pada respons
   status order, tetapi hanya untuk order tersebut.
6. Bila `WAGATEWAY_DEVICE_TOKEN` diisi, kode voucher dikirim ke WhatsApp pembeli
   **sekali per order** (`whatsappSentAt`). Pengiriman bersifat best effort:
   maksimal 3 percobaan, jeda 60 detik, kegagalan tidak menghalangi pembayaran.
   Order yang semula `awaiting_stock` dikirimi WhatsApp setelah batch voucher
   diimpor. Ini penting untuk pembeli yang membayar dengan data seluler lalu
   mematikan WiFi hotspot: kode tetap mereka terima.

Di bagian atas halaman login ada **slider banner promo** (3 slide, autoplay 6,5
detik, dukung geser/swipe, berhenti saat hover atau fokus) yang seluruhnya
didefinisikan di `public/hotspot/index.html`. Isinya dapat diganti tanpa
menyentuh JavaScript.

Halaman login juga memuat himbauan untuk memakai **MAC perangkat** (mematikan
MAC acak / Private Wi-Fi Address) supaya perangkat tidak dianggap baru setiap
tersambung, serta bagian **FAQ** (login, pembayaran, masa aktif, MAC, kontak
admin) yang bisa dibuka tanpa JavaScript.

Di sisi halaman, pembeli yang membayar dari perangkat yang sama (mis. lewat
m-banking di HP yang sedang terhubung hotspot) bisa menekan **Unduh QR** lalu
mengunggah gambar QRIS ke aplikasi bank. Tombol **Lanjutkan pesanan saya**
muncul otomatis di halaman login selama ±3 jam dan menyimpan ID order di
`localStorage`, sehingga status dan kode voucher tetap bisa dibuka setelah WiFi
dimatikan atau halaman tertutup.

**Jendela gratis 5 menit.** Sebelum login, perangkat hanya boleh membuka portal
Alinea dan — selama 5 menit sejak pertama terlihat — domain WhatsApp, e-wallet,
m-banking, dan QRIS. Daftar domain dikelola di
`deploy/hotspot/payment-domains.json` dan dibangun menjadi
`deploy/hotspot/walled-garden.rsc` oleh `scripts/build-walled-garden.js`.
Implementasinya: satu aturan `/ip hotspot walled-garden ip` berisi
`dst-address-list=hg-pay src-address-list=hg-window`. Scheduler
`alinea-hg-window` menambahkan IP host baru (uptime < 1 menit, belum login) ke
`hg-window` (`timeout=5m`) dan menandainya di `hg-seen` (`timeout=2h`) agar
reconnect tidak menambah waktu; scheduler `alinea-hg-pay` mengisi `hg-pay` dari
cache DNS router untuk semua nama yang berakhiran domain katalog (pengganti
wildcard, karena `walled-garden ip` tidak mendukung `dst-host=*.domain`).
Setelah jendela habis, halaman login tetap terbuka tetapi aplikasi
bank/WhatsApp tidak bisa menjangkau internet.

Urutan status:

```
PENDING -> PAID (fulfillment: assigned | awaiting_stock)
PENDING -> EXPIRED
PENDING -> FAILED
```

---

### 2.4 Dashboard voucher

Operator membuka `https://voucher.alineanetwork.id`, login dengan
akun admin (`HOTSPOT_ADMIN_USER` + `HOTSPOT_ADMIN_PASSWORD`) atau token,
lalu dapat:

- melihat stok per paket dan sisa set yang bisa dijual;
- mengimpor kode (tempel teks/CSV atau unggah via API), menambah satu kode,
  mencari/memfilter, menyalin, menghapus kode yang belum terjual;
- mengekspor pool ke CSV;
- memantau order QRIS dan memenuhi order `PAID` yang menunggu stok.

Dashboard memakai cookie sesi HttpOnly; token tidak disimpan di browser.
Semua mutasi dari cookie wajib same-origin.

---

## 3. Arsitektur & berkas

```
lib/hotspot/
├── config.js    # baca env, normalisasi, dataDir
├── router.js    # routing /api/hotspot, CORS, rate limit, admin gate, proxy QR
├── service.js   # order, rekonsiliasi, callback, health, stock
├── store.js     # packages/vouchers/orders JSON, serialisasi mutasi
└── tristanpay.js # create/detail transaksi, verifikasi webhook, mock

public/hotspot/
├── index.html   # markup portal
├── hotspot.css  # gaya
└── hotspot.js   # logika frontend (tanpa dependensi)

public/hotspot-admin/   # dashboard voucher (voucher.alineanetwork.id)
├── index.html
├── admin.css
└── admin.js

scripts/
├── build-hotspot.js    # public/hotspot -> deploy/hotspot/login.html
└── import-vouchers.js  # CSV/JSON -> pool voucher

deploy/hotspot/
├── login.html       # hasil build (jangan diedit manual)
├── walled-garden.rsc
└── README.md        # panduan operator singkat

data/hotspot/        # runtime, tidak di-commit
├── packages.json    # paket + quantity/unitPrice (bundel)
├── vouchers.json
└── orders.json
```

### 3.1 Bundel voucher

Setiap paket memiliki `quantity` (jumlah voucher per order) dan `unitPrice`
(harga per voucher). Harga yang ditagihkan adalah `price = unitPrice × quantity`.
Paket lama tanpa `quantity` otomatis dimigrasi saat startup: jumlahnya dibulatkan
ke atas agar total memenuhi `TRISTANPAY_MIN_AMOUNT` (default Rp10.000). Contoh
default:

| Paket | Harga/voucher | Jumlah | Total |
|---|---|---|---|
| 1 Jam × 5 | Rp2.000 | 5 | Rp10.000 |
| 3 Jam × 4 | Rp3.000 | 4 | Rp12.000 |
| 1 Hari × 2 | Rp5.000 | 2 | Rp10.000 |
| 7 Hari | Rp15.000 | 1 | Rp15.000 |

Integrasi server: `server.js` memanggil `handleHotspotApi()` untuk semua path
`/api/hotspot` sebelum routing lain, dan menyajikan `/hotspot` sebagai halaman
web biasa (versi non-router).

---

## 4. Kenapa pool voucher

API pembuatan voucher hotspot RLRadius **tidak terdokumentasi** untuk kebutuhan
ini. Karena itu portal tidak memanggil RLRadius untuk membuat voucher. Alur yang
dipakai:

1. Admin membuat user/voucher hotspot di RLRadius (bulk/generate), dengan
   profile sesuai paket (misalnya `1JAM`, `1HARI`, `7HARI`).
2. Admin mengekspor daftar tersebut dari RLRadius ke Excel/CSV.
3. Simpan/ekspor sebagai CSV dengan kolom minimal `code` (atau `kode`), plus
   `profile`/`paket` dan opsional `price`/`harga`.
4. Impor ke pool lokal:

   ```bash
   bun scripts/import-vouchers.js vouchers.csv --batch rlradius-2026-12
   ```

5. Pool dipakai untuk assignment otomatis setelah pembayaran. Kode yang sama
   tetap harus ada sebagai user hotspot di RLRadius agar login berhasil.

Asumsi yang perlu dipahami:

- Ekspor RLRadius berisi username/kode voucher dan nama profile. Bila nama
  kolom berbeda, sesuaikan CSV sebelum impor.
- Nama profile di pool harus sama dengan profile user di RLRadius. Pencocokan
  pool tidak peka huruf besar/kecil, tetapi login tetap ditentukan RLRadius.
- Tidak ada klaim bahwa RLRadius menyediakan API voucher. Bila kelak tersedia,
  adapter opsional dapat ditambahkan (misalnya `lib/hotspot/rlradius-voucher.js`)
  tanpa mengubah kontrak API portal.

---

## 5. Konfigurasi env

Diambil dari `.env.example`. Nilai rahasia hanya di server.

| Variabel | Default | Keterangan |
|---|---|---|
| `HOTSPOT_ENABLED` | `true` | Nonaktifkan untuk menutup portal (API config/order → 503) |
| `HOTSPOT_BRAND_NAME` | `Alinea Hotspot` | Nama pada halaman |
| `HOTSPOT_BRAND_TAGLINE` | `Internet cepat, bayar pakai QRIS.` | Tagline |
| `HOTSPOT_PUBLIC_URL` | `https://alineanetwork.id` | Basis URL publik; dipakai callback/return URL dan default build |
| `HOTSPOT_ADMIN_USER` | `admin` | Username login dashboard |
| `HOTSPOT_ADMIN_PASSWORD` | kosong | Password login dashboard (min. 12 karakter acak) |
| `HOTSPOT_ADMIN_TOKEN` | kosong | Bearer token untuk API/otomasi dan login cadangan |
| `HOTSPOT_ADMIN_HOST` | `voucher.alineanetwork.id` | Host yang menyajikan dashboard voucher di `/` |
| `HOTSPOT_ORDER_TTL_MIN` | `30` | Masa berlaku pembayaran (menit) |
| `HOTSPOT_ALLOWED_ORIGINS` | `*` | Origin yang boleh memanggil API, pisahkan koma |
| `HOTSPOT_DATA_DIR` | `$DATA_DIR/hotspot` | Opsional; lokasi data runtime |
| `TRISTANPAY_MODE` | `sandbox` | `sandbox` \| `live` \| `mock` |
| `TRISTANPAY_BASE_URL` | `https://pay.tristan.center` | Basis API |
| `TRISTANPAY_API_KEY` | kosong | API key (`tp_test_...` sandbox / `tp_live_...` live) |
| `TRISTANPAY_WEBHOOK_SECRET` | kosong | Secret HMAC webhook |
| `TRISTANPAY_PAY_METHOD` | `ID_QRIS` | Metode pembayaran |
| `TRISTANPAY_MIN_AMOUNT` | `10000` | Batas minimum platform |
| `TRISTANPAY_MAX_AMOUNT` | `50000000` | Batas maksimum platform |
| `WAGATEWAY_BASE_URL` | `https://wagateway.tristan.center` | Basis Tristan WhatsApp Gateway |
| `WAGATEWAY_DEVICE_TOKEN` | kosong | Token perangkat gateway; bila diisi, kode voucher dikirim via WhatsApp dan nomor WA wajib saat checkout |

Catatan:

- `HOTSPOT_PUBLIC_URL` tanpa trailing slash.
- `DATA_DIR` default `./data`; pool berada di `data/hotspot/`.
- Wajib isi salah satu: `HOTSPOT_ADMIN_PASSWORD` (login dashboard) atau
  `HOTSPOT_ADMIN_TOKEN` (API). Bila keduanya kosong, seluruh endpoint admin
  mengembalikan `404`.
- Buat password acak, misalnya `openssl rand -hex 12`; token opsional
  `openssl rand -hex 24`.
- Dashboard juga bisa dibuka di `https://<domain-utama>/hotspot-admin/` untuk
  masa transisi DNS; produksi sebaiknya memakai `HOTSPOT_ADMIN_HOST`.

---

## 6. Kontrak API

Semua respons JSON. CORS default `Access-Control-Allow-Origin: *` (dapat
dibatasi). `OPTIONS` mengembalikan 204.

### 6.1 `GET /api/hotspot/health`

Publik, tanpa rate limit khusus.

```json
{
  "ok": true,
  "enabled": true,
  "payment": { "mode": "sandbox", "channel": "QRIS", "configured": true },
  "stock": 12,
  "pending": 1
}
```

### 6.2 `GET /api/hotspot/config`

Rate limit 120/menit per IP. `503` bila portal nonaktif.

```json
{
  "ok": true,
  "brand": { "name": "Alinea Hotspot", "tagline": "Internet cepat, bayar pakai QRIS.", "whatsapp": "6282249337310" },
  "packages": [
    {
      "id": "1hari",
      "name": "1 Hari × 2",
      "price": 10000,
      "unitPrice": 5000,
      "quantity": 2,
      "duration": "24 jam / voucher",
      "quota": "Unlimited",
      "description": "2 kode voucher 24 jam.",
      "popular": true,
      "stock": 4
    }
  ],
  "payment": { "channel": "QRIS", "mode": "sandbox", "configured": true },
  "serverTime": "2026-12-17T12:00:00.000Z"
}
```

`stock` adalah jumlah **bundel** yang bisa dijual: `floor(voucher_available / quantity)`.

### 6.3 `POST /api/hotspot/orders`

Rate limit 8 per 10 menit dan 60 per jam per IP.

Request:

```json
{ "packageId": "1hari", "name": "Budi", "phone": "081234567890" }
```

Respons `201`:

```json
{
  "ok": true,
  "order": {
    "id": "HS-m5x1a2-b3c4",
    "status": "PENDING",
    "amount": 10000,
    "unitPrice": 5000,
    "quantity": 2,
    "packageId": "1hari",
    "packageName": "1 Hari × 2",
    "expiresAt": "2026-12-17T12:30:00.000Z",
    "createdAt": "2026-12-17T12:00:00.000Z",
    "paidAt": null,
    "voucherCode": null,
    "voucherCodes": [],
    "qrString": "000201...",
    "qrImageUrl": "/api/hotspot/orders/HS-m5x1a2-b3c4/qr",
    "payUrl": "https://pay.tristan.center/pay/...",
    "message": "Menunggu pembayaran. Scan QRIS sebelum batas waktu.",
    "fulfillment": null
  }
}
```

`amount` selalu dari harga paket di server (total bundel). Nama kosong menjadi
`Pelanggan Hotspot`; nomor tidak valid → `400`; stok voucher kurang dari
`quantity` atau sedang dipesan order `PENDING` lain → `409`.

### 6.4 `GET /api/hotspot/orders/{id}`

Rate limit 180/menit per IP. ID harus berformat `HS-[A-Za-z0-9-]{4,64}`.

Respons `200`: `{ "ok": true, "order": { ... } }` dengan bentuk order seperti di
atas. `voucherCodes` berisi semua kode setelah `PAID` dan stok tersedia
(`voucherCode` = kode pertama, untuk kompatibilitas). `404` bila tidak ada.

Status yang mungkin: `PENDING`, `PAID`, `EXPIRED`, `FAILED`.
`fulfillment`: `assigned`, `awaiting_stock`, `pending`, atau `null`.

### 6.5 `GET /api/hotspot/orders/{id}/qr`

Proxy gambar QR opsional. Dipakai hanya bila penyedia memberi URL gambar QR
(`qrUrl`); untuk TristanPay, halaman merender `qris_content` secara lokal
sehingga endpoint ini biasanya `404`. Server hanya memakai `qrUrl` yang
tersimpan pada order (tidak menerima URL dari pengguna), timeout 10 detik,
hanya `image/*`, maksimal 4 MiB. `404` bila QR tidak ada, `502` bila gagal
mengambil.

### 6.6 `POST /api/hotspot/payment/callback`

Header wajib: `X-TristanPay-Signature` (hex) dan `X-TristanPay-Timestamp`
(milidetik). Body: JSON mentah dari TristanPay.

```json
{
  "event": "payment.paid",
  "environment": "sandbox",
  "data": {
    "id": "8f1c...",
    "order_id": "HS-m5x1a2-b3c4",
    "status": "paid",
    "amount": 5000,
    "paid_at": 1765974000000
  }
}
```

Event yang ditangani: `payment.paid`, `payment.expired`, `payment.failed`,
`payment.refunded`; `webhook.test` diabaikan. Event dari lingkungan berbeda
(sandbox vs live) diabaikan. Nominal yang tidak cocok dengan order diabaikan.

Respons: `200` diterima/diproses, `401` signature salah, `400` body tidak
valid. Callback untuk `merchant_ref` tak dikenal tetap `200` (idempoten, hanya
dicatat di log).

### 6.7 `GET /api/hotspot/stock` (admin)

Header: `Authorization: Bearer <HOTSPOT_ADMIN_TOKEN>`.
Tanpa token yang dikonfigurasi → `404`; token salah → `401`.

```json
{
  "ok": true,
  "stock": { "total": 20, "available": 12, "sold": 8, "byProfile": { "1JAM": 5, "1HARI": 7 } },
  "byProfile": { "1JAM": 5, "1HARI": 7 },
  "pending": 1,
  "awaiting": 0,
  "orders": { "total": 9, "PENDING": 1, "PAID": 8, "EXPIRED": 0, "FAILED": 0, "awaiting": 0 }
}
```

### 6.8 `POST /api/hotspot/admin/import` (admin)

Maksimal 2.000 baris per request (router memotong `slice(0, 2000)`).

```json
{
  "batch": "rlradius-2026-12",
  "vouchers": [{ "code": "A3K7BX9P", "profile": "1JAM", "price": 2000 }]
}
```

Respons:

```json
{
  "ok": true,
  "imported": 2,
  "skipped": 1,
  "fulfilled": 0,
  "stock": { "total": 22, "available": 14, "sold": 8, "byProfile": { "1JAM": 7, "1HARI": 7 } }
}
```

### 6.9 Dashboard admin & sesi

Dashboard statis ada di `public/hotspot-admin/`, disajikan di host
`HOTSPOT_ADMIN_HOST` (default `voucher.alineanetwork.id`) dan tetap tersedia di
`/hotspot-admin/` pada domain utama.

Login memakai **username + password** (`HOTSPOT_ADMIN_USER`,
`HOTSPOT_ADMIN_PASSWORD`). Untuk kompatibilitas API/otomasi, body boleh berisi
`{"token":"..."}` yang dicocokkan dengan `HOTSPOT_ADMIN_TOKEN`. Setelah berhasil,
server mengirim cookie `alinea_hs_admin` (HttpOnly, SameSite=Strict, 12 jam)
yang ditandatangani HMAC dengan `SESSION_SECRET` (fallback: token/password
admin). Rotasi kredensial otomatis membatalkan semua sesi dashboard.

| Endpoint | Keterangan |
|---|---|
| `POST /api/hotspot/admin/login` | Body `{"username":"admin","password":"..."}` atau `{"token":"..."}`; `200` + `Set-Cookie`, `401` bila salah |
| `POST /api/hotspot/admin/logout` | Hapus cookie sesi |
| `GET /api/hotspot/admin/session` | `{"ok":true,"authenticated":true,"mode":"cookie","passwordLogin":true}` |

Bearer token tetap diterima untuk seluruh endpoint admin (curl/otomasi).
Mutasi berbasis cookie wajib same-origin (`Origin` harus cocok dengan host).
Rate limit login 12/menit per IP.

### 6.10 `GET /api/hotspot/admin/overview`

Ringkasan untuk dashboard: status pembayaran, stok, jumlah order, dan daftar
paket dengan `quantity`, `unitPrice`, `vouchers`, serta `sets`
(`floor(vouchers / quantity)`).

### 6.11 `GET /api/hotspot/admin/vouchers`

Query: `status` (`available`/`sold`), `profile`, `q` (kode/batch),
`limit` (maks 1000, default 200), `offset`.

```json
{
  "ok": true,
  "vouchers": [
    { "code": "A3K7BX9P", "profile": "1JAM", "status": "available", "batch": "rlradius-2026-12", "orderId": null, "importedAt": "2026-12-17T12:00:00.000Z", "soldAt": null }
  ],
  "counts": { "total": 12, "available": 9, "sold": 3 },
  "profiles": ["1JAM", "3JAM", "1HARI", "7HARI"]
}
```

`POST /api/hotspot/admin/vouchers` menambah satu kode
(`{"code":"A3K7BX9P","profile":"1JAM","price":2000}`), `409` bila duplikat.

`DELETE /api/hotspot/admin/vouchers/{code}` menghapus voucher yang belum
terjual; voucher `sold` dilindungi (`409`).

### 6.12 `GET /api/hotspot/admin/orders`

Query: `status` (`PENDING`/`PAID`/`EXPIRED`/`FAILED`), `q` (id/nama/nomor/ref),
`limit` (maks 500, default 100), `offset`. Setiap order menyertakan
`voucherCodes`, `quantity`, dan `fulfillment`.

`POST /api/hotspot/admin/orders/{id}/assign` memenuhi order `PAID` yang masih
menunggu stok (idempoten; `409`/`404` bila tidak memungkinkan).

### 6.13 `GET /api/hotspot/admin/export`

Unduh CSV pool voucher (`code,profile,status,batch,price,order_id,imported_at,sold_at`).
Query opsional `status`.

### 6.14 `POST /api/hotspot/dev/mock-pay/{id}` (admin, mock)

Hanya aktif bila `TRISTANPAY_MODE=mock`. Menandai order lunas tanpa gateway.

```json
{ "ok": true, "order": { "...": "..." } }
```

### Ringkasan status HTTP

| Kode | Arti |
|---|---|
| `200` | Sukses |
| `201` | Order dibuat |
| `204` | Preflight CORS |
| `400` | Input tidak valid |
| `401` | Token/signature salah |
| `404` | Tidak ditemukan / endpoint admin nonaktif |
| `413` | Payload terlalu besar |
| `429` | Rate limit |
| `502` | TristanPay/proxy QR gagal |
| `503` | Portal nonaktif / pembayaran belum dikonfigurasi |

---

## 7. Setup TristanPay

TristanPay adalah payment gateway QRIS di `https://pay.tristan.center`.
Dokumentasi API: `https://pay.tristan.center/docs`.

### 7.1 Membuat akun

Pendaftaran tidak dapat diotomatiskan (ada Turnstile/CAPTCHA, verifikasi email,
dan persetujuan syarat layanan). Langkah manual:

1. Buka `https://pay.tristan.center/register`.
2. Isi **nama lengkap**, **nama bisnis/toko** (mis. `Alinea Network`), email
   aktif, dan password.
3. Selesaikan Turnstile, setujui syarat layanan, lalu kirim.
4. Verifikasi email (cek kotak masuk dan spam) sampai akun aktif.
5. Masuk ke dashboard. Pada bagian **API Key**, salin key:
   - `tp_test_...` untuk **sandbox**
   - `tp_live_...` untuk **live** (biasanya perlu aktivasi/verifikasi bisnis)
6. Pada bagian **Webhook**, salin **webhook secret**.
7. Isi `.env`:

   ```dotenv
   TRISTANPAY_MODE=sandbox
   TRISTANPAY_API_KEY=tp_test_...
   TRISTANPAY_WEBHOOK_SECRET=...
   ```

8. Set webhook URL di dashboard:
   `https://alineanetwork.id/api/hotspot/payment/callback`
   (HTTPS, tanpa query string). Return URL diisi server ke
   `https://alineanetwork.id/hotspot`.
9. Restart layanan.

Lingkungan ditentukan prefix API key. `TRISTANPAY_MODE` hanya menentukan
lingkungan saat key belum diisi atau saat `mock`.

### 7.2 Kontrak yang dipakai

Pembuatan transaksi:

```http
POST /api/v1/payments
X-Api-Key: tp_test_...
Content-Type: application/json

{
  "order_id": "HS-m5x1a2-b3c4",
  "amount": 5000,
  "pay_method": "ID_QRIS",
  "customer": { "name": "Budi", "email": "...", "phone": "08..." },
  "description": "Voucher 1 Hari",
  "callback_url": "https://alineanetwork.id/api/hotspot/payment/callback",
  "return_url": "https://alineanetwork.id/hotspot",
  "metadata": { "packageId": "1hari" }
}
```

Respons menyimpan `data.id` (provider ref), `data.qris_content` (payload QR),
`data.expires_at`, dan `data.status`.

Rekonsiliasi: `GET /api/v1/payments/{id-atau-order_id}`. Status provider
`initializing|pending` → `PENDING`, `paid` → `PAID`, `expired` → `EXPIRED`,
`failed` → `FAILED`, `refunded` → `REFUNDED` (tidak mengubah voucher).

### 7.3 Webhook

```
signature = HMAC-SHA256( secret, timestamp + raw_body )  # hex
```

Header: `X-TristanPay-Signature`, `X-TristanPay-Timestamp`,
`X-TristanPay-Event`. Server membandingkan dengan `crypto.timingSafeEqual` dan
menolak timestamp lebih tua dari 5 menit.

Uji manual (sandbox):

```bash
BODY='{"event":"payment.paid","environment":"sandbox","data":{"order_id":"HS-test-0001","status":"paid","amount":3000}}'
TS=$(date +%s000)
printf '%s%s' "$TS" "$BODY" | openssl dgst -sha256 -hmac "$TRISTANPAY_WEBHOOK_SECRET" -hex
curl -X POST https://alineanetwork.id/api/hotspot/payment/callback \
  -H "Content-Type: application/json" \
  -H "X-TristanPay-Signature: <hasil>" \
  -H "X-TristanPay-Timestamp: $TS" \
  --data "$BODY"
```

Untuk simulasi status di sandbox tanpa webhook, gunakan
`POST /api/v1/payments/{id-atau-order_id}/simulate` dengan
`{"status":"paid|failed|expired|refunded"}`, atau endpoint admin mock-pay saat
`TRISTANPAY_MODE=mock`.

### 7.4 Batas nominal

Platform membatasi nominal **Rp10.000 – Rp50.000.000** (cek
`GET /api/public/config`). Paket di bawah Rp10.000 ditolak server dengan `400`
sebelum transaksi dibuat. Solusi yang dipakai: paket murah dijual sebagai
bundel beberapa voucher (`quantity`) sehingga total ≥ Rp10.000, lihat
[3.1](#31-bundel-voucher).

### 7.5 Whitelist IP

Bila server di belakang Cloudflare, pastikan tidak ada challenge/cache pada
path callback dan raw body tidak diubah. Signature tetap menjadi kontrol utama;
jangan menebak daftar IP penyedia, ambil dari dokumentasi/dashboard resmi.

---

## 8. Format pool voucher & impor

Item `data/hotspot/vouchers.json`:

```json
{
  "code": "A3K7BX9P",
  "profile": "1JAM",
  "status": "available",
  "batch": "rlradius-2026-12",
  "importedAt": "2026-12-17T12:00:00.000Z",
  "orderId": null,
  "soldAt": null,
  "price": 2000
}
```

`status`: `available` atau `sold`. Kode dinormalkan ke huruf besar dan
diduplikasi terhadap pool lama maupun batch yang sama. Kode valid:
`^[A-Za-z0-9_-]{3,64}$`; profile 1–40 karakter.

### CSV

```csv
code,profile,price
A3K7BX9P,1JAM,2000
B4X7C2QD,3JAM,3000
C5Y7Z9Q1,1HARI,5000
```

Pemisah koma atau titik koma, field boleh dikutip. Baris kosong dan baris
berawalan `#` dilewati. Header minimal `code`/`kode`; opsional
`profile`/`paket`, `price`/`harga`.

### JSON

```json
{
  "vouchers": [
    { "code": "A3K7BX9P", "profile": "1JAM", "price": 2000 },
    { "code": "B4X7C2QD", "profile": "3JAM", "price": 3000 }
  ]
}
```

Array objek langsung juga diterima; string biasa dianggap kode.

Field `price` pada voucher hanya metadata (misalnya harga beli batch). Nominal
yang ditagihkan ke pembeli selalu harga paket di `packages.json`.

### Perintah

```bash
# Pratinjau
bun scripts/import-vouchers.js vouchers.csv --dry-run

# Impor dengan batch dan default profile/harga
bun scripts/import-vouchers.js vouchers.csv --batch rlradius-2026-12 \
  --profile 1JAM --price 2000

# JSON
bun scripts/import-vouchers.js vouchers.json --batch desember

# Lewat API admin (disarankan saat server aktif)
curl -X POST https://alineanetwork.id/api/hotspot/admin/import \
  -H "Authorization: Bearer $HOTSPOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  --data '{"batch":"desember","vouchers":[{"code":"A3K7BX9P","profile":"1JAM","price":2000}]}'
```

Batas CLI: berkas < 2 MiB, maksimal 5.000 baris. Ringkasan yang dicetak:
total, diimpor, dilewati, stok tersedia, dan stok per profile.

---

## 9. Build & deployment MikroTik

### 9.1 Build halaman

```bash
bun scripts/build-hotspot.js --api-base https://alineanetwork.id
```

- Input: `public/hotspot/index.html`, `hotspot.css`, `hotspot.js`.
- Output default: `deploy/hotspot/login.html` (opsi `--out`).
- CSS di-inline; tag JS dari `<head>` dihapus; JS di-inline sebelum `</body>`.
- Form diberi `action="$(link-login-only)"`.
- Logo dan favicon diubah menjadi data URI. Bila berkas aset hilang, referensi
  asli dipertahankan dan build memberi peringatan.
- Komentar generasi ditambahkan di awal `<head>`.

Isi keluaran yang diinjeksi sebelum JS utama:

```js
window.__HOTSPOT_MIKROTIK__ = {
  linkLoginOnly: "$(link-login-only)",
  linkOrig: "$(link-orig)",
  mac: "$(mac)",
  ip: "$(ip)",
  chapId: "$(chap-id)",
  chapChallenge: "$(chap-challenge)",
  error: "$(error)"
};
window.__HOTSPOT_API_BASE__ = "https://alineanetwork.id";
```

### 9.2 Shim API

Halaman dilayani router (origin berbeda), sedangkan API ada di server publik.
Build menambahkan shim kecil sebelum JS utama:

- `window.fetch` dipatch: string yang diawali `/api/hotspot` diberi prefix
  `__HOTSPOT_API_BASE__`.
- `MutationObserver` menulis ulang `img[src]` yang mengarah ke
  `/api/hotspot/...` pada origin router (misalnya gambar QR yang di-set JS
  menjadi URL absolut) ke basis API.

Tanpa shim, permintaan `/api/hotspot/*` akan menuju router dan gagal. Shim hanya
ada di hasil build, bukan di versi web.

### 9.3 Langkah deploy

1. Backup `hotspot/login.html` lama dari router.
2. Upload `deploy/hotspot/login.html` ke folder HTML hotspot
   (`/ip hotspot profile print detail` → `html-directory`, umumnya `hotspot`).
3. Impor `deploy/hotspot/walled-garden.rsc`.
4. Pastikan server aktif dan `.env` benar, lalu restart layanan.
5. Arahkan DNS `voucher.alineanetwork.id` ke server yang sama dan pastikan
   reverse proxy meneruskan `Host` apa adanya; dashboard tampil di `/`.
6. Impor voucher lewat dashboard atau CLI, lalu uji login + pembelian.

Panduan langkah demi langkah: [`deploy/hotspot/README.md`](deploy/hotspot/README.md).

### 9.4 CHAP

Bila router mengirim `$(chap-id)` dan `$(chap-challenge)`, halaman menghitung:

```
password_field = MD5(chap_id + password + chap_challenge)
```

Ini sesuai perilaku template hotspot MikroTik. Bila CHAP tidak aktif, password
dikirim apa adanya. Karena itu halaman memakai `password` tersembunyi yang
diisi sebelum submit.

### 9.5 Walled garden

Entry minimum: `alineanetwork.id` dan `www.alineanetwork.id`. DNS static tidak
diperlukan. `pay.tristan.center` perlu ditambahkan agar pembayaran dapat dibuat
(dan halaman checkout dapat dibuka). Detail di
berkas `.rsc`.

### 9.6 Keamanan halaman di router

- Halaman login hotspot umumnya HTTP. Kode voucher dapat terlihat di jaringan
  lokal; ini risiko bawaan hotspot. Aktifkan HTTPS hotspot bila router
  mendukung dan perangkat pengguna kompatibel.
- Jangan menaruh kredensial admin (username/password/token) di halaman mana pun.
- API publik memakai HTTPS.

---

## 10. Keamanan

| Aspek | Implementasi |
|---|---|
| Rahasia | Hanya di `.env` server (600). Halaman tidak memuat API key/private key |
| Harga | Diambil dari paket di server; body klien tidak menentukan nominal |
| Assignment | Mutasi diserialisasi per proses; order yang sudah punya `voucherCode` tidak di-assign ulang |
| Callback | Verifikasi HMAC-SHA256 raw body; idempoten untuk `PAID` berulang |
| Order ID | `HS-<waktu base36>-<4 hex>`; status publik hanya per ID |
| Kode voucher | Tidak pernah masuk payload config/stock publik; hanya pada order terkait |
| Admin | Bearer token, perbandingan timing-safe, 404 bila token kosong |
| Dashboard | Username+password (atau token) → cookie HttpOnly + SameSite=Strict bertanda tangan HMAC; login rate-limited; mutasi wajib same-origin; kredensial tidak disimpan di browser |
| Rate limit | Config 120/menit; order 8/10 menit + 60/jam; status 180/menit; login admin 12/menit |
| CORS | Default `*`; dapat dibatasi via `HOTSPOT_ALLOWED_ORIGINS` |
| QR proxy | URL hanya dari `order.qrUrl`, hanya http(s), `image/*`, maks 4 MiB, timeout 10 detik |
| Payload | Body order 8 KiB, callback 32 KiB, import 256 KiB |

Catatan CORS: halaman router memakai origin `http://<ip-router>`. Bila
`HOTSPOT_ALLOWED_ORIGINS` tidak `*`, tambahkan origin tersebut atau pembelian
akan gagal.

---

## 11. QA checklist & mode mock

### Build

```bash
bun scripts/build-hotspot.js --api-base https://alineanetwork.id
grep -c '<style>' deploy/hotspot/login.html
grep -o 'action="$(link-login-only)"' deploy/hotspot/login.html
grep -c './hotspot.css\|./hotspot.js' deploy/hotspot/login.html   # harus 0
```

### Mock mode

```bash
TRISTANPAY_MODE=mock HOTSPOT_ADMIN_TOKEN=test-admin-token-1234567890 bun server.js
```

Di terminal lain:

```bash
curl -s http://127.0.0.1:3000/api/hotspot/config

curl -s -X POST http://127.0.0.1:3000/api/hotspot/orders \
  -H 'Content-Type: application/json' \
  --data '{"packageId":"1jam","name":"Tes","phone":"081234567890"}'

# ganti <id> dari respons di atas
curl -s -X POST http://127.0.0.1:3000/api/hotspot/dev/mock-pay/<id> \
  -H 'Authorization: Bearer test-admin-token-1234567890'

curl -s http://127.0.0.1:3000/api/hotspot/orders/<id>
```

Pastikan `voucherCode` muncul dan stok berkurang.

### Checklist

- [ ] `GET /api/hotspot/health` → `ok:true`, `configured:true`.
- [ ] Config memuat paket aktif dan stok per paket.
- [ ] Order baru `PENDING`, QR dapat dimuat lewat proxy.
- [ ] Mock/sandbox payment → `PAID`, voucher ter-assign.
- [ ] Callback dengan signature salah → `401`.
- [ ] Callback `PAID` dua kali tidak mengurangi stok dua kali.
- [ ] Order saat stok kosong → `409`; order yang telanjur `PAID` tanpa kode
      (`awaiting_stock`) terisi otomatis setelah impor batch.
- [ ] `GET /api/hotspot/stock` tanpa token → `404`/`401`.
- [ ] Preflight `OPTIONS` → `204` dengan header CORS.
- [ ] Halaman di router: CSS/logo tampil, daftar paket termuat.
- [ ] Login voucher valid berhasil; kode salah menampilkan pesan.
- [ ] Halaman tetap berfungsi di luar jaringan hotspot (mode pratinjau).
- [ ] Build ulang tidak menyisakan referensi `./hotspot.css`/`./hotspot.js`.

---

## 12. Operasional

```bash
# Status dan log
systemctl status alinea-web --no-pager
journalctl -u alinea-web -n 100 --no-pager

# Restart setelah mengubah .env
systemctl restart alinea-web

# Cek stok
curl -s -H "Authorization: Bearer $HOTSPOT_ADMIN_TOKEN" \
  https://alineanetwork.id/api/hotspot/stock

# Impor batch baru
bun scripts/import-vouchers.js batch-desember.csv --batch desember

# Backup data hotspot (voucher + order + paket)
tar -czf hotspot-data-$(date +%F).tar.gz -C /opt/alinea data/hotspot
```

Catatan:

- `store.js` membaca ulang JSON setiap permintaan; impor tidak memerlukan
  restart.
- CLI berjalan di proses terpisah. Saat server aktif dan ramai, gunakan endpoint
  admin `/api/hotspot/admin/import` agar penulisan diserialisasi dalam proses
  server. CLI cocok untuk operasi awal atau maintenance.
- Jangan mengedit `vouchers.json`/`orders.json` saat server menulis.

---

## 13. Batasan & asumsi

- Tidak ada API pembuatan voucher RLRadius yang dipakai; voucher dibuat manual
  di RLRadius lalu diimpor.
- Hanya QRIS (`ID_QRIS`). Biaya kanal mengikuti ketentuan TristanPay dan dapat
  mengurangi `amount_received`; harga paket tetap yang ditagihkan.
- Masa berlaku pembayaran default 30 menit (`HOTSPOT_ORDER_TTL_MIN`).
- Order baru ditolak (`409`) bila stok profile kosong, sehingga pembeli tidak
  tertagih tanpa voucher. `awaiting_stock` hanya mungkin pada balapan order;
  pembayaran yang telanjur lunas tetap terpenuhi otomatis saat impor berikutnya.
- Nama profile pada pool dan paket harus konsisten dengan profile hotspot di
  RLRadius agar login berhasil. Perbedaan nama dapat membuat voucher ditolak
  router meskipun sudah ter-assign.
- Voucher dianggap sekali pakai: pool menandai `sold`. Penegakan akhir tetap di
  RLRadius.
- Tidak ada refund otomatis; penanganan dilakukan manual oleh admin.
- Halaman hasil build berukuran sekitar 300 KiB karena logo/favicon inline.
  Pastikan ruang flash router cukup.
- Nilai `$(...)` disisipkan MikroTik ke dalam JavaScript. Karakter kutip pada
  pesan error router sangat jarang, tetapi dapat merusak string; pesan error
  utama tetap ditampilkan oleh router setelah submit.
- Webhook bergantung pada webhook secret yang benar. Ganti kredensial TristanPay harus
  diikuti restart dan pengujian callback.
