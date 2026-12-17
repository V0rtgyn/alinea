# Deploy Cloudflare Tunnel — alineanetwork.id

Tanggal: 2026-12-17
Status keseluruhan: **tunnel + ingress + DNS selesai**; origin belum hidup (cloudflared belum dijalankan di CT 165).

## Ringkasan

| Item | Nilai |
|---|---|
| Domain | alineanetwork.id (zone `d51afea7a2cceaafea93d23dae8c4a37`) |
| Account ID | `465a9e70aa6593d997f11716dec75bee` |
| Tunnel name | `alinea-network` |
| Tunnel ID | `fafa950d-2590-4207-a138-89bc2de3edb6` |
| config_src | `cloudflare` (remote config) |
| Target | CT 165 / 172.72.4.222, Bun app di `127.0.0.1:3000` |
| Token tunnel | berhasil didapat (tidak ditulis di laporan ini) |

## Ingress (remote config, version 1)

```json
{"config":{"ingress":[
  {"hostname":"alineanetwork.id","service":"http://127.0.0.1:3000"},
  {"hostname":"www.alineanetwork.id","service":"http://127.0.0.1:3000"},
  {"service":"http_status:404"}
]}}
```

## Perubahan DNS

Hanya record apex yang menyentuh origin lama yang diubah. MX, TXT (SPF/DKIM/DMARC), `mail2`, `webmail`, `mta-sts`-terkait, dan subdomain lain tidak disentuh.

| Name | Sebelum | Sesudah | Record ID baru |
|---|---|---|---|
| `alineanetwork.id` | A `163.128.183.199`, proxied=true, ttl=auto (id `413ce8e95f31496546219760f989d186`, dihapus) | CNAME `fafa950d-2590-4207-a138-89bc2de3edb6.cfargotunnel.com`, proxied=true, ttl=auto | `f7e47f49ee0649da9bf6132e001c482e` |
| `www.alineanetwork.id` | tidak ada record | CNAME `fafa950d-2590-4207-a138-89bc2de3edb6.cfargotunnel.com`, proxied=true, ttl=auto | `2991a9444007375ea50b0a128e933084` |

Record lain yang tetap utuh: MX route1/2/3.mx.cloudflare.net, TXT SPF, TXT DKIM (`mail`, `cf2024-1`, `hostingermail-a/b/c`), `_dmarc`, `cgk` A, `crm` A, `hotspot` / `mail2` / `webmail` / `mrtg` CNAME (tunnel lain).

## Verifikasi

- `POST /user/tokens/verify` → **active**.
- Zone alineanetwork.id → **active** (NS alfred/lauryn.ns.cloudflare.com).
- Tunnel → dibuat baru, `config_src=cloudflare`, `remote_config=true`, status `inactive` (belum ada konektor).
- `GET .../cfd_tunnel/{id}/token` → HTTP **200**, token valid.
- `dig +short alineanetwork.id @1.1.1.1` → `104.21.55.229`, `172.67.174.37`
- `dig +short www.alineanetwork.id @1.1.1.1` → `104.21.55.229`, `172.67.174.37`
- `curl https://alineanetwork.id/` → **530**, `error code: 1033` (Argo Tunnel error). Ini wajar karena cloudflared belum berjalan di CT 165.
- `curl https://www.alineanetwork.id/` → **530** (sama).

## Langkah berikutnya (di CT 165)

1. Install cloudflared di CT 165.
2. Jalankan dengan token dari `/root/alinea/alinea-tunnel.json`:
   `cloudflared tunnel run --token <tunnel_token>` (atau `cloudflared service install <token>`).
3. Pastikan app Bun listen di `127.0.0.1:3000`.
4. Setelah konektor connect (status tunnel menjadi `healthy`), error 1033 hilang.

## Metadata

`/root/alinea/alinea-tunnel.json` (mode 600, berisi token — jangan di-commit).
