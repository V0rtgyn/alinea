# Deploy Proxmox — Alinea Network (CT 165)

Tanggal: 2026-12-17
Host Proxmox: **vps4-sma** (10.0.32.36), PVE `9.2.28` / kernel `7.0.14-26-pve`

## Ringkasan Container

| Item | Nilai |
|---|---|
| VMID | **165** |
| Hostname | **alinea-web** |
| Status | **running** |
| Tipe | LXC, **unprivileged**, `features: nesting=1` |
| OS / Template | Debian 13 (trixie) — `local:vztmpl/debian-13-standard_13.6-1_amd64.tar.zst` |
| IP | **172.72.4.222/24** |
| Gateway | 172.72.4.1 |
| Bridge | Intranet (`eth0`, hwaddr `BC:24:11:23:89:98`) |
| vCPU | **2** |
| RAM | **2048 MB** |
| Swap | **512 MB** |
| Disk (rootfs) | **8 GB** pada `local-lvm` (`vm-165-disk-0`) |
| onboot | **1** (start saat host boot) |
| Timezone | **Asia/Jakarta** (WIB, +0700) — terverifikasi via `timedatectl` |

## Software

- Paket dasar: `curl`, `ca-certificates`, `unzip`, `jq`, `tzdata` — terpasang.
- **Bun 1.4.5** untuk root, binary di `/usr/local/bin/bun` (0755).
  - Sumber instalasi: `curl -fsSL https://bun.sh/install | bash` (ke `/root/.bun/bin/bun`), lalu disalin ke `/usr/local/bin/bun`.
- `cloudflared`: **belum diinstal** (menunggu token tunnel).

## Aplikasi

- Direktori kerja: `/opt/alinea` — owner `alinea:alinea`, mode 0755 (masih kosong, kode belum di-deploy).
- System user: `alinea` (uid 999, gid 991, system account, shell `/usr/sbin/nologin`, home `/opt/alinea`).
- Unit systemd: `/etc/systemd/system/alinea-web.service` (mode 644, sudah `daemon-reload`):
  - `WorkingDirectory=/opt/alinea`
  - `EnvironmentFile=-/opt/alinea/.env`
  - `ExecStart=/usr/local/bin/bun server.js`
  - `User=alinea` / `Group=alinea`
  - `Restart=always`, `RestartSec=3`
  - `NoNewPrivileges=true`, `PrivateTmp=true`
  - `After/Wants=network-online.target`, `WantedBy=multi-user.target`
- Status service: **disabled / inactive** — sengaja belum di-start dan belum di-enable karena `server.js` belum ada.

## Tes Konektivitas (dari dalam CT)

| Target | HTTP code | Hasil |
|---|---|---|
| `https://alineanetwork.rlradius.app` | **403** | OK — di belakang Cloudflare, DNS resolve (IPv4/IPv6) |
| `https://bun.sh` | **200** | OK — akses internet keluar berjalan |

## Verifikasi Pra-Deploy

- VMID 165 sebelumnya bebas (`pct list` max CT 164; tidak ada di `qm list`).
- IP 172.72.4.222 tidak merespons ping dan tidak ada entri ARP (`ip neigh` = FAILED) sebelum pembuatan.
- `local-lvm`: ~70 GB tersedia saat pembuatan (cukup untuk 8 GB).

## Kredensial

Password root CT disimpan di mesin lokal: **`/root/alinea/.ct-credentials`** (chmod 600).
Tidak dicetak ke output dan tidak disertakan dalam laporan ini.

## Catatan / Langkah Berikutnya

1. Deploy kode aplikasi ke `/opt/alinea` (owner `alinea`), termasuk `server.js` dan `.env` (mode 600, owner `alinea`).
2. Setelah kode siap: `systemctl enable --now alinea-web` lalu cek `journalctl -u alinea-web -f`.
3. `cloudflared` belum diinstal — tunggu token tunnel, lalu install & konfigurasi service tunnel terpisah.
4. Akses SSH ke CT dari LAN: `ssh root@172.72.4.222` (password di file kredensial).
5. Peringatan thin-pool Proxmox (`activation/thin_pool_autoextend_threshold`) sudah ada sebelumnya dan tidak diubah pada pekerjaan ini.
