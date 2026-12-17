#!/usr/bin/env bash
# Smoke test produksi Alinea Network.
# Pemakaian: ./deploy/smoke.sh [base-url]
set -euo pipefail
BASE="${1:-https://alineanetwork.id}"
pass=0; fail=0

check() {
  local name="$1" expected="$2" actual="$3"
  if [[ "$actual" == "$expected" ]]; then
    printf '  ok   %-42s %s\n' "$name" "$actual"; pass=$((pass+1))
  else
    printf '  FAIL %-42s %s (harap %s)\n' "$name" "$actual" "$expected"; fail=$((fail+1))
  fi
}

echo "== Alinea Network smoke test: $BASE =="
code=$(curl -sS -o /tmp/alinea-health.json -w '%{http_code}' "$BASE/api/health")
check "GET /api/health" 200 "$code"
grep -q '"ok":true' /tmp/alinea-health.json && echo "  ok   health payload" || { echo "  FAIL health payload"; fail=$((fail+1)); }

code=$(curl -sS -o /tmp/alinea-home.html -w '%{http_code}' "$BASE/")
check "GET /" 200 "$code"
grep -qi 'Alinea Network' /tmp/alinea-home.html && echo "  ok   title/brand ada" || { echo "  FAIL title/brand"; fail=$((fail+1)); }

code=$(curl -sS -o /tmp/alinea-assets.js -w '%{http_code}' "$BASE/assets/app.js")
check "GET /assets/app.js" 200 "$code"

code=$(curl -sS -o /tmp/alinea-leaflet.js -w '%{http_code}' "$BASE/vendor/leaflet/leaflet.js")
check "GET /vendor/leaflet/leaflet.js" 200 "$code"

code=$(curl -sS -o /tmp/alinea-qr.js -w '%{http_code}' "$BASE/vendor/qrcode.min.js")
check "GET /vendor/qrcode.min.js" 200 "$code"

code=$(curl -sS -o /tmp/alinea-cov.json -w '%{http_code}' "$BASE/api/coverage?q=cicurug")
check "GET /api/coverage?q=cicurug" 200 "$code"
grep -q '"areas"' /tmp/alinea-cov.json && echo "  ok   coverage payload" || { echo "  FAIL coverage payload"; fail=$((fail+1)); }

code=$(curl -sS -o /tmp/alinea-map.json -w '%{http_code}' "$BASE/api/coverage/map")
check "GET /api/coverage/map" 200 "$code"

code=$(curl -sS -o /tmp/alinea-lg.json -w '%{http_code}' "$BASE/api/looking-glass")
check "GET /api/looking-glass" 200 "$code"
grep -q '"available"' /tmp/alinea-lg.json && echo "  ok   looking glass payload" || { echo "  FAIL looking glass payload"; fail=$((fail+1)); }
grep -q '"sessions"\|"onu"' /tmp/alinea-lg.json && { echo "  FAIL data privat tidak boleh ada"; fail=$((fail+1)); } || echo "  ok   tanpa data privat"

for page in syarat-langganan kebijakan-privasi kebijakan-penggunaan-wajar; do
  code=$(curl -sS -o /tmp/alinea-$page.html -w '%{http_code}' "$BASE/$page")
  check "GET /$page" 200 "$code"
  grep -qi 'Alinea Network' /tmp/alinea-$page.html && echo "  ok   brand $page" || { echo "  FAIL brand $page"; fail=$((fail+1)); }
done

code=$(curl -sS -o /tmp/alinea-me.json -w '%{http_code}' "$BASE/api/me")
check "GET /api/me tanpa sesi" 401 "$code"

hdr=$(curl -sSI "$BASE/" | tr -d '\r')
echo "$hdr" | grep -qi 'content-security-policy' && echo "  ok   CSP header" || { echo "  FAIL CSP header"; fail=$((fail+1)); }
echo "$hdr" | grep -qi 'x-content-type-options' && echo "  ok   nosniff" || { echo "  FAIL nosniff"; fail=$((fail+1)); }

code=$(curl -sS -o /dev/null -w '%{http_code}' "$BASE/assets/../../server.js")
check "path traversal ditolak" 404 "$code"

echo "== hasil: $pass lulus, $fail gagal =="
[[ "$fail" -eq 0 ]]
