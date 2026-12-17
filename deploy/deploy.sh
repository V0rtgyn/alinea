#!/usr/bin/env bash
# Deploy Alinea Network ke CT 165 di Proxmox.
# Pemakaian:
#   ./deploy/deploy.sh                 # paket kode, restart service
#   ./deploy/deploy.sh --env .env      # sekaligus unggah .env (600)
#   ./deploy/deploy.sh --restart-only
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PVE_HOST="${PVE_HOST:-root@10.0.32.36}"
PVE_KEY="${PVE_KEY:-/root/.ssh/id_ed25519_pve}"
CTID="${CTID:-165}"
REMOTE_DIR="${REMOTE_DIR:-/opt/alinea}"
SERVICE="${SERVICE:-alinea-web}"
ENV_FILE=""
RESTART_ONLY=0
CF_ZONE_ID="${CF_ZONE_ID:-d51afea7a2cceaafea93d23dae8c4a37}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env) ENV_FILE="${2:?path .env wajib}"; shift 2 ;;
    --restart-only) RESTART_ONLY=1; shift ;;
    -h|--help) sed -n '1,12p' "$0"; exit 0 ;;
    *) echo "Argumen tidak dikenal: $1" >&2; exit 2 ;;
  esac
done

SSH=(ssh -i "$PVE_KEY" -o BatchMode=yes -o StrictHostKeyChecking=accept-new "$PVE_HOST")

if [[ "$RESTART_ONLY" -eq 1 ]]; then
  "${SSH[@]}" "pct exec $CTID -- systemctl restart $SERVICE && pct exec $CTID -- systemctl status $SERVICE --no-pager -l | head -20"
  exit 0
fi

ARCHIVE="/tmp/alinea-deploy-$$.tar.gz"
trap 'rm -f "$ARCHIVE"' EXIT

echo "[1/5] membuat arsip"
tar -czf "$ARCHIVE" -C "$PROJECT_DIR" \
  --exclude=node_modules --exclude=.git --exclude=data/leads.jsonl \
  --exclude='*.log' --exclude=.env \
  server.js lib public data package.json README.md

echo "[2/5] mengunggah ke host Proxmox"
scp -i "$PVE_KEY" -o BatchMode=yes -o StrictHostKeyChecking=accept-new "$ARCHIVE" "$PVE_HOST:/tmp/alinea-deploy.tar.gz"

echo "[3/5] menyalin ke CT $CTID"
"${SSH[@]}" "pct push $CTID /tmp/alinea-deploy.tar.gz /tmp/alinea-deploy.tar.gz && rm -f /tmp/alinea-deploy.tar.gz"

echo "[4/5] mengekstrak ke $REMOTE_DIR"
"${SSH[@]}" "pct exec $CTID -- bash -lc 'set -e; mkdir -p $REMOTE_DIR; tar -xzf /tmp/alinea-deploy.tar.gz -C $REMOTE_DIR; mkdir -p $REMOTE_DIR/data; chown -R alinea:alinea $REMOTE_DIR; chmod 750 $REMOTE_DIR/data; rm -f /tmp/alinea-deploy.tar.gz'"

if [[ -n "$ENV_FILE" ]]; then
  echo "[5/5] mengunggah .env"
  scp -i "$PVE_KEY" -o BatchMode=yes -o StrictHostKeyChecking=accept-new "$ENV_FILE" "$PVE_HOST:/tmp/alinea.env"
  "${SSH[@]}" "pct push $CTID /tmp/alinea.env $REMOTE_DIR/.env && rm -f /tmp/alinea.env && pct exec $CTID -- bash -lc 'chown alinea:alinea $REMOTE_DIR/.env; chmod 600 $REMOTE_DIR/.env'"
else
  echo "[5/5] .env tidak diunggah (gunakan --env bila perlu)"
fi

echo "[6/6] restart service"
"${SSH[@]}" "pct exec $CTID -- systemctl daemon-reload; pct exec $CTID -- systemctl enable --now $SERVICE; sleep 1; pct exec $CTID -- systemctl restart $SERVICE; sleep 1; pct exec $CTID -- systemctl is-active $SERVICE"

# Purge cache Cloudflare agar aset terbaru langsung aktif (opsional).
CF_TOKEN="${CLOUDFLARE_API_TOKEN:-}"
if [[ -z "$CF_TOKEN" && -r /root/tristanhosting/.env.local ]]; then
  CF_TOKEN="$(grep -m1 '^CLOUDFLARE_API_TOKEN=' /root/tristanhosting/.env.local | cut -d= -f2-)"
fi
if [[ -n "$CF_TOKEN" ]]; then
  echo "[7/7] purge cache Cloudflare"
  curl -s -X POST "https://api.cloudflare.com/client/v4/zones/$CF_ZONE_ID/purge_cache" \
    -H "Authorization: Bearer $CF_TOKEN" -H 'Content-Type: application/json' \
    -d '{"files":["https://alineanetwork.id/","https://alineanetwork.id/index.html","https://alineanetwork.id/assets/app.js","https://alineanetwork.id/assets/styles.css"]}' \
    | grep -q '"success":true' && echo "  cache dipurge" || echo "  purge cache dilewati/gagal"
else
  echo "[7/7] purge cache Cloudflare dilewati (token tidak tersedia)"
fi

echo "Selesai. Uji: pct exec $CTID -- curl -s http://127.0.0.1:3000/api/health"
