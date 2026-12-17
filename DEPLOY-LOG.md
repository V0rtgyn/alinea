# Deploy Log — Alinea Network

Tanggal: **17 Desember 2026**
Domain: **https://alineanetwork.id** (+ `www`)
Repo: **https://github.com/V0rtgyn/alinea** (private)

---

## 1. Hasil akhir

| Komponen | Status |
|---|---|
| Container LXC 165 `alinea-web` (`172.72.4.222`) | **running**, onboot |
| Bun 1.4.5 + `alinea-web.service` | **active**, enabled |
| Cloudflare Tunnel `alinea-network` | **healthy** (4 koneksi, sin07/sin09/sin20) |
| `cloudflared` service di CT | **active**, enabled |
| DNS `@` + `www` | CNAME `fafa950d-2590-4207-a138-89bc2de3edb6.cfargotunnel.com`, proxied |
| HTTPS publik | **200** halaman & API |
| Login RLRadius | **terhubung** (nomor dummy → 401 ramah, signature valid) |
| Smoke test | **9/9 lulus** |

## 2. Timeline

1. Dataset coverage (10 POP, 89 area) + backend Bun + frontend neon dibuat.
2. CT 165 dibuat di Proxmox `vps4-sma` (Debian 13, 2 vCPU, 2 GB, 8 GB, nesting=1).
3. Tunnel `alinea-network` dibuat, ingress apex/www → `http://127.0.0.1:3000`, token dipasang, `cloudflared` dijalankan di CT.
4. DNS apex lama (A `163.128.183.199`) diganti CNAME tunnel; `www` ditambahkan. MX/TXT/DKIM/SPF/DMARC tidak disentuh.
5. Deploy kode ke `/opt/alinea` + `.env` mode 600, service dinyalakan.
6. QA API menemukan 4 isu → diperbaiki (SESSION_SECRET wajib, rate limit berlapis, pemetaan 401/503, body streaming + HSTS).
7. QA frontend (headless Chrome desktop + mobile) menemukan 10 isu → diperbaiki (spinner `[hidden]`, lat/lng 0,0, scroll survey, aksesibilitas tab/menu, QR aria, manifest/OG).
8. Redeploy + **purge cache Cloudflare** (aset `app.js` sempat tersaji versi lama dari edge cache).
9. URL aset sekarang diberi `?v=<mtime>` otomatis oleh server agar perubahan JS/CSS tidak tertahan cache edge.
10. Update paket Home (Eco 125k / Silver 165k / Gold 220k / Lite 240k) + optimasi SEO (JSON-LD, canonical, OG/Twitter, sitemap, noscript).

## 3. Verifikasi publik

```
GET  /                       200  (HTML, title "Alinea Network — Internet Fiber Majalengka")
GET  /api/health             200  {"ok":true,"rlradius":"configured","coverage":{...68/89 area}}
GET  /api/coverage?q=cicurug 200
GET  /api/coverage/map       200  (10 POP, 89 area)
GET  /api/coverage/check    200  status "available", POP Majalengka Kota, 100 Mbps
POST /api/coverage/request   200  (valid) / 400 (invalid, pesan ramah)
POST /api/auth/login         401  "Nomor tidak ditemukan…" (bukan error signature)
GET  /api/me (tanpa sesi)    401
GET  /assets/app.js          200  sha256 sama dengan versi di CT
CSP + nosniff + HSTS         ada
Path traversal              404
```

Data lead uji dihapus setelah verifikasi (`/opt/alinea/data/leads.jsonl`).

## 4. Operasional

```bash
# status & log
pct exec 165 -- systemctl status alinea-web cloudflared --no-pager
pct exec 165 -- journalctl -u alinea-web -n 100 --no-pager

# deploy ulang dari workstation (purge cache otomatis)
cd /root/alinea && ./deploy/deploy.sh
./deploy/smoke.sh https://alineanetwork.id
```

Backup data: `pct exec 165 -- tar -czf - -C /opt/alinea data | cat > alinea-data-$(date +%F).tar.gz`

## 5. Catatan

- Rahasia ada di `/opt/alinea/.env` (600) dan metadata tunnel `/root/alinea/alinea-tunnel.json` (600, tidak di-commit).
- Login/dashboard pelanggan belum diuji dengan akun RLRadius nyata; mapping mengikuti dokumentasi REST API tenant.
- Aset statis di-cache 1 jam; `deploy.sh` mempurge `app.js`/`styles.css`/HTML setiap deploy.
- Leaflet disajikan unminified (147 KB); dapat diminifikasi bila perlu.
