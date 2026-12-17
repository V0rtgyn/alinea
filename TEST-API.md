# Laporan QA API & Integrasi RLRadius — Alinea Network

Tanggal: 17 Desember 2026
Lingkup: backend/API `server.js`, `lib/rlradius.js`, `lib/session.js`, `lib/coverage.js`, integrasi HMAC ke tenant `https://alineanetwork.rlradius.app`.
Tidak ada perubahan pada `public/*`, `data/coverage.json`, `package.json`. Tidak ada perubahan kode backend; seluruh temuan dilaporkan di sini.

## Lingkungan uji

- Server uji terpisah: `127.0.0.1:3102` (bukan 3000/3100), proses dihentikan setelah pengujian.
- Kredensial RLRadius dibaca dari `/root/trisatel/app/config.php` dan hanya diteruskan lewat environment.
- `SESSION_SECRET` acak 32 byte per sesi uji, disimpan sementara dengan permission `600` dan dihapus setelah uji.
- Data uji `data/leads.jsonl` (9 baris) dihapus seluruhnya setelah pengujian; file tersebut tidak ada sebelum uji.

Perintah server (secret disamarkan):

```bash
cd /root/alinea
PORT=3102 HOST=127.0.0.1 \
RLRADIUS_API_KEY=*** RLRADIUS_SECRET=*** SESSION_SECRET=*** \
bun server.js
```

## Ringkasan hasil

| Area | Hasil |
|---|---|
| Endpoint publik (health/config/coverage/map/check) | Lulus |
| Validasi input leads & coverage request | Lulus |
| Login pelanggan tidak terdaftar | Lulus (401, pesan ramah) |
| Proteksi sesi tanpa cookie | Lulus (401) |
| Sesi AES-256-GCM (roundtrip/tamper/expired/wrong key) | Lulus |
| Path traversal / kebocoran file | Lulus (tidak ada kebocoran) |
| Security headers & CSP | Sebagian (lihat temuan) |
| Rate limit login | Lulus per-IP, **dapat di-bypass dengan header IP palsu** |
| HMAC ke RLRadius | Lulus (signature diterima server RLRadius) |
| Timeout & respons non-JSON RLRadius | Lulus (error ramah) |
| Konsistensi status error sesi kedaluwarsa | **Gagal sebagian** (401 vs 502) |
| Pemetaan error login saat RLRadius down | **Gagal** (outage dilaporkan sebagai 401) |

## Tabel pengujian

| # | Uji | Perintah/aksi | Hasil |
|---|---|---|---|
| 1 | `GET /api/health` | `curl -s http://127.0.0.1:3102/api/health` | 200, `rlradius:"configured"`, meta coverage benar |
| 2 | `GET /api/config` | `curl -s .../api/config` | 200, adminWhatsapp & meta coverage |
| 3 | `GET /api/coverage?q=cicurug` | `curl -s '.../api/coverage?q=cicurug'` | 200, area Cicurug ditemukan |
| 4 | `GET /api/coverage/map` | `curl -s .../api/coverage/map` | 200, 10 POP + area, ukuran ±13 KB |
| 5 | `GET /api/coverage/check?lat=-6.84&lng=108.23` | `curl -s '.../api/coverage/check?...'` | 200, status `available`, POP terdekat 0.1 km |
| 6 | `GET /api/coverage/check` koordinat invalid | `lat=abc&lng=200` | 400 "Koordinat tidak valid." |
| 7 | `GET /api/coverage?q=a` (query pendek) | — | 200, array kosong (tanpa rate limit) |
| 8 | `POST /api/coverage/request` valid | nama/phone/alamat valid | 200, lead tercatat |
| 9 | `POST /api/coverage/request` invalid | nama "A" / phone "123" / alamat "x" | 400 dengan pesan spesifik per field |
| 10 | `POST /api/leads` valid | nama/phone/pesan valid | 200, lead tercatat |
| 11 | `POST /api/leads` invalid | nama "A", phone "abc", pesan "x" | 400 "Nama minimal 2 karakter." |
| 12 | `POST /api/leads` JSON rusak | body `{oops` | 400 "Body JSON tidak valid." |
| 13 | Body melebihi limit | 20 KB via `--data-binary` | 413 "Payload terlalu besar." |
| 14 | `POST /api/auth/login` nomor tidak terdaftar | `{"phone":"081234567890"}` | 401 `code:401`, pesan "Nomor tidak ditemukan..." (bukan stack trace) |
| 15 | `POST /api/auth/login` format nomor invalid | `{"phone":"123"}` | 400 "Masukkan nomor WhatsApp yang terdaftar." |
| 16 | Rate limit login | 12 percobaan tambahan | Percobaan ke-9 dst → 429 (total 10/15 menit) |
| 17 | `GET /api/me` tanpa cookie | — | 401 "Sesi berakhir..." |
| 18 | Sesi seal/open valid | `bun -e` impor `lib/session.js` | `true` (payload utuh, `exp` numerik) |
| 19 | Sesi diubah 1 karakter (payload) | `bun -e` | `open()` → `null` |
| 20 | Sesi diubah 1 karakter (tag GCM) | `bun -e` | `open()` → `null` |
| 21 | Sesi kedaluwarsa (`ttl=-60`) | `bun -e` | `open()` → `null` |
| 22 | Sesi dengan SESSION_SECRET berbeda | proses terpisah | `open()` → `null` |
| 23 | Cookie valid berisi token upstream palsu | `GET /api/me` + Cookie | 401, `expired:true`, `Set-Cookie` penghapus sesi |
| 24 | Cookie tampered / expired via HTTP | `GET /api/me` | 401 "Sesi berakhir..." |
| 25 | Validasi invoice | `GET /api/me/invoice?invoice=abc` | 400 "Nomor invoice tidak valid." |
| 26 | Validasi tiket | judul/deskripsi/prioritas/nolayanan invalid | 400 sesuai field pertama yang gagal |
| 27 | Path traversal | `/../etc/passwd`, `/assets/../../server.js`, `/%2e%2e/...`, `/..%2f..%2f...` | 404 atau fallback `index.html`; **tidak ada isi file sistem** |
| 28 | Akses file backend langsung | `/server.js`, `/../data/coverage.json`, `/..%2fdata%2fcoverage.json` | 404 |
| 29 | Directory listing | `/assets/` | 404 |
| 30 | Method tidak didukung pada static | `POST /` | 405 |
| 31 | URL encoding rusak | `/%zz` | 500 halaman generik (bukan stack trace) — lihat temuan |
| 32 | Header keamanan HTML | `GET /` | CSP, X-Frame-Options, Referrer-Policy, nosniff, Permissions-Policy ada; HSTS tidak ada |
| 33 | Header keamanan API | `GET /api/health` | Sama + `Cache-Control: no-store` |
| 34 | 404 static | `/nonexistent.js` | 404 tanpa security headers |
| 35 | Origin check | `Origin: https://evil.example` pada POST | 403 "Origin tidak diizinkan." |
| 36 | Origin `null` | `Origin: null` | 403 |
| 37 | Origin same-host | `Origin: http://127.0.0.1:3102` | Diterima (diproses normal) |
| 38 | HMAC login langsung | `rlLogin("081234567890")` via `bun -e` | `httpStatus:401`, `message:"Login gagal"` → signature valid, bukan signature error |
| 39 | HMAC GET langsung | `rlRequest("GET","/rest/v1/client/nonexistent-endpoint-probe")` | `500 "Rute tidak ditemukan."` → signature diterima |
| 40 | Bearer token palsu | `GET /api/me` dengan sesi berisi token palsu | RLRadius balas "Token pelanggan tidak valid atau kedaluwarsa" |
| 41 | Timeout RLRadius | base diarahkan ke IP blackhole, timeout 800 ms | ±802 ms, pesan "Server RLRadius tidak merespons tepat waktu." |
| 42 | Respons RLRadius non-JSON | fake server balas HTML 200 | `ok:false`, pesan generik, tidak crash |
| 43 | RLRadius 500 saat login | fake upstream 500 | **401** "Nomor tidak ditemukan..." (pesan menyesatkan) |
| 44 | Token sesi kedaluwarsa di endpoint lain | `wifi`, `tickets`, `history`, `ticket detail`, create ticket | 502 untuk sebagian besar endpoint (bukan 401) |

## Temuan

### Kritis

1. **Fallback `SESSION_SECRET` hard-coded** — `lib/session.js:4` memakai `'alinea-dev-secret-change-me'` bila env tidak diset. Siapa pun yang mengetahui nilai ini dapat memalsukan cookie sesi (termasuk token bearer pelanggan). Server tetap start normal tanpa peringatan. Sebaiknya gagal start bila `SESSION_SECRET` kosong/terlalu pendek, dan rotasi secret produksi.
2. **Rate limit dapat di-bypass dengan header IP palsu** — `clientIp()` (`server.js:88-94`) selalu memercayai `CF-Connecting-IP` lalu `X-Forwarded-For` tanpa verifikasi proxy. Pada uji, setelah bucket IP asli habis, 7/7 request dengan `CF-Connecting-IP: 10.9.9.x` tetap 200. Dampak: brute-force login, spam leads, dan penghitungan rate limit per-IP tidak efektif bila server dapat diakses langsung. Solusi: hanya percayai header tersebut dari reverse proxy tepercaya (allowlist IP proxy) atau gunakan `server.requestIP()`; validasi format IP.

### Tinggi

3. **Outage RLRadius dilaporkan sebagai kredensial salah** — `POST /api/auth/login` mengembalikan 401 untuk semua `!result.ok`, termasuk timeout/500/non-JSON. Uji fake upstream 500 menghasilkan 401 "Nomor tidak ditemukan...". Pengguna diarahkan menyalahkan nomor/password, dan admin tidak melihat indikasi gangguan. Sebaiknya: 401 hanya untuk `code` 401/404; 502/503 untuk `httpStatus === 0` atau 5xx, dengan pesan "Layanan sedang gangguan".
4. **Status sesi kedaluwarsa tidak konsisten** — Sebagian endpoint memakai `res.code === 401 ? 401 : 502`, tetapi `wifi`, `history`, `ticket detail`, `create ticket`, `reply`, `close`, dan `status` selalu 502. Frontend yang mengandalkan 401 untuk redirect login tidak akan bekerja pada endpoint tersebut. Standarkan pemetaan 401 (dan hapus cookie) di satu helper.

### Sedang

5. **Batas ukuran body diterapkan setelah `req.text()`** — `readJson()` memeriksa `content-length` lebih dulu, tetapi bila header tidak ada (chunked) seluruh body dibaca ke memori sebelum dicek panjangnya. Body besar dapat memicu konsumsi memori. Gunakan pembacaan stream dengan akumulasi berbatas.
6. **Tidak ada HSTS** — Tidak ada `Strict-Transport-Security` pada HTML/API. Bila TLS diterminasi di proxy, tambahkan di lapisan proxy atau aplikasi.
7. **CSRF pada aksi state-changing via GET** — `rlCloseTicket` memakai `GET /rest/v1/client/tiket/:id/close`, dan endpoint aplikasi `POST /api/me/tickets/:id/close` memanggilnya. Origin check hanya untuk POST, sedangkan cookie `SameSite=Lax` tetap dikirim pada navigasi top-level GET. Penyerang dapat membuat tautan yang menutup tiket korban. Ganti ke POST (dan/atau verifikasi Origin untuk semua metode non-GET).
8. **Tidak ada revokasi sesi server-side** — Logout hanya menghapus cookie; cookie yang tercuri tetap valid sampai `exp` (maks 7 hari) atau token upstream kedaluwarsa. Pertimbangkan daftar revokasi/versi sesi.
9. **Rate limiter in-memory** — Reset saat restart, tidak dibagi antar-proses, dan key dapat tumbuh tak terbatas bila IP dipalsukan. Gunakan store bersama (Redis) dan batasi jumlah key.
10. **Error handling statis** — `decodeURIComponent` yang gagal (`/%zz`) menghasilkan 500 + halaman "503"; sebaiknya 400/404. Respons 404/405 statis tidak menyertakan security headers. Fallback SPA mengembalikan `index.html` 200 untuk path tak dikenal (termasuk `/../etc/passwd`), sehingga status 404 tidak akurat meski tidak ada kebocoran file.

### Rendah / catatan

11. Pesan error upstream diteruskan apa adanya ke klien (`dash.message`, `res.message`). Saat ini pesan RLRadius generik dan ramah, tetapi pastikan upstream tidak membocorkan detail internal.
12. `isSecure()` memercayai `X-Forwarded-Proto`; bila header hilang di belakang HTTPS, cookie tidak memakai `Secure`; bila dipalsukan, cookie `Secure` tidak tersimpan di HTTP. Konfigurasi proxy harus konsisten.
13. Login hanya dibatasi per-IP, tanpa lockout per akun/nomor.
14. `GET /api/health` membuka status konfigurasi RLRadius dan meta coverage (risiko rendah, informasi publik).
15. Tidak ada validasi kepemilikan invoice/tiket di aplikasi; seluruhnya bergantung pada scoping token RLRadius. Perlu uji lintas-pelanggan di staging untuk memastikan upstream menolak akses invoice/tiket milik pelanggan lain.
16. Login sukses dengan pelanggan nyata tidak diuji (tidak ada kredensial pelanggan uji); jalur `Set-Cookie` sukses diverifikasi secara tidak langsung lewat `seal`/`sessionCookie` dan pembacaan sesi.

## Hal yang sudah baik

- Signature HMAC benar: `HMAC-SHA256(secret, timestamp.nonce.apiKey.body)` dengan raw JSON body, header `X-API-KEY/X-TIMESTAMP/X-NONCE/X-SIGNATURE`, dan `Authorization: Bearer` untuk endpoint pelanggan. Terbukti diterima RLRadius (balasan "Login gagal", bukan error signature).
- Timeout 15 dtk dan kegagalan jaringan/non-JSON ditangani tanpa crash dan tanpa stack trace ke klien.
- Sesi AES-256-GCM: tamper payload/tag, cookie kedaluwarsa, dan secret berbeda semuanya ditolak.
- Cookie `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age` sesuai TTL, dan `Secure` saat HTTPS terdeteksi.
- Tidak ada token/secret yang dikembalikan di body respons; login hanya mengembalikan data pelanggan.
- Validasi input konsisten (nama, phone, alamat, pesan, prioritas, nolayanan, invoice) dengan pesan berbahasa Indonesia.
- Path traversal tertahan; `data/` dan kode backend tidak dapat diakses.
- Security headers dan CSP ada pada HTML/API, tanpa inline script sehingga CSP `script-src 'self'` kompatibel.
- Rate limit bekerja per-IP (kecuali saat header IP dipalsukan), dan payload >16 KB ditolak 413.

## Rekomendasi prioritas

1. Wajibkan `SESSION_SECRET` kuat (fail-fast) dan rotasi bila pernah memakai default.
2. Perbaiki `clientIp()` agar tidak memercayai header dari klien langsung.
3. Bedakan 401 vs 502/503 pada login dan standarkan penanganan 401 di semua endpoint `/api/me/*` (termasuk hapus cookie).
4. Ubah tutup tiket menjadi POST dan terapkan pemeriksaan Origin untuk semua metode non-GET.
5. Terapkan limit body saat streaming, tambahkan HSTS, dan perbaiki status untuk URL encoding rusak.
6. Tambahkan uji regresi otomatis untuk HMAC, sesi (tamper/expired), path traversal, dan rate limit dengan IP tepercaya.

## Perintah uji utama (tanpa secret)

```bash
# Server uji
cd /root/alinea
PORT=3102 HOST=127.0.0.1 RLRADIUS_API_KEY=*** RLRADIUS_SECRET=*** SESSION_SECRET=*** bun server.js

# Endpoint publik
curl -s http://127.0.0.1:3102/api/health
curl -s http://127.0.0.1:3102/api/config
curl -s 'http://127.0.0.1:3102/api/coverage?q=cicurug'
curl -s http://127.0.0.1:3102/api/coverage/map
curl -s 'http://127.0.0.1:3102/api/coverage/check?lat=-6.84&lng=108.23'

# Leads / survey
curl -s -H 'Content-Type: application/json' \
  -d '{"name":"QA Test","phone":"081234567891","address":"Jl. QA No. 1"}' \
  http://127.0.0.1:3102/api/coverage/request
curl -s -H 'Content-Type: application/json' \
  -d '{"name":"QA Test","phone":"081234567891","message":"Pesan uji QA"}' \
  http://127.0.0.1:3102/api/leads

# Login & sesi
curl -s -i -H 'Content-Type: application/json' -d '{"phone":"081234567890"}' \
  http://127.0.0.1:3102/api/auth/login
curl -s -i http://127.0.0.1:3102/api/me

# Path traversal (path dinormalisasi; tidak ada kebocoran)
curl -s -o /dev/null -w '%{http_code}\n' --path-as-is 'http://127.0.0.1:3102/../etc/passwd'
curl -s -o /dev/null -w '%{http_code}\n' --path-as-is 'http://127.0.0.1:3102/assets/../../server.js'

# Origin check
curl -s -i -H 'Origin: https://evil.example' -H 'Content-Type: application/json' \
  -d '{"phone":"081234567890"}' http://127.0.0.1:3102/api/auth/login

# Uji sesi (tanpa mencetak token)
cd /root/alinea && bun -e 'import {seal,open} from "./lib/session.js"; const t=seal({t:"x",p:"y"},3600); console.log(Boolean(open(t)), open("rusak")===null);'
```
