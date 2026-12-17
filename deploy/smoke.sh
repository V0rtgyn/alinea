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

code=$(curl -sS -o /tmp/alinea-logo-anim.svg -w '%{http_code}' "$BASE/assets/alinea-logo-square-dark-tight-animated.svg")
check "GET /assets/logo animasi" 200 "$code"
grep -q 'animate\|@keyframes' /tmp/alinea-logo-anim.svg && echo "  ok   logo animasi punya keyframes" || { echo "  FAIL logo animasi tanpa keyframes"; fail=$((fail+1)); }
grep -q 'alinea-logo-square-dark-tight-animated.svg' /tmp/alinea-home.html && echo "  ok   logo animasi di kartu LIVE NETWORK" || { echo "  FAIL logo animasi tidak di kartu"; fail=$((fail+1)); }

code=$(curl -sS -o /tmp/alinea-leaflet.js -w '%{http_code}' "$BASE/vendor/leaflet/leaflet.js")
check "GET /vendor/leaflet/leaflet.js" 200 "$code"

code=$(curl -sS -o /tmp/alinea-qr.js -w '%{http_code}' "$BASE/vendor/qrcode.min.js")
check "GET /vendor/qrcode.min.js" 200 "$code"

code=$(curl -sS -o /tmp/alinea-cov.json -w '%{http_code}' "$BASE/api/coverage?q=cicurug")
check "GET /api/coverage?q=cicurug" 200 "$code"
grep -q '"areas"' /tmp/alinea-cov.json && echo "  ok   coverage payload" || { echo "  FAIL coverage payload"; fail=$((fail+1)); }

code=$(curl -sS -o /tmp/alinea-map.json -w '%{http_code}' "$BASE/api/coverage/map")
check "GET /api/coverage/map" 200 "$code"
if python3 - <<'PY'
import json
d = json.load(open('/tmp/alinea-map.json'))
areas = {a['name']: a for a in d['areas']}
ok = len(areas) == 89 and len(d['pops']) == 10
ok = ok and all(-7.15 <= a['lat'] <= -6.5 and 108.0 <= a['lng'] <= 108.45 for a in d['areas'])
# Titik desa yang sebelumnya jauh dari posisi sebenarnya.
ok = ok and 108.32 <= areas['Leuwimunding']['lng'] <= 108.37
ok = ok and 108.34 <= areas['Cikijing']['lng'] <= 108.39
ok = ok and -6.81 <= areas['Rajagaluh']['lat'] <= -6.76
ok = ok and -6.86 <= areas['Babakan Jawa']['lat'] <= -6.83
ok = ok and 108.27 <= areas['Cengal']['lng'] <= 108.31
ok = ok and -6.72 <= areas['Salawana']['lat'] <= -6.68
raise SystemExit(0 if ok else 1)
PY
then echo "  ok   titik coverage terkoreksi"; pass=$((pass+1)); else echo "  FAIL titik coverage terkoreksi"; fail=$((fail+1)); fi

code=$(curl -sS -o /tmp/alinea-check.json -w '%{http_code}' "$BASE/api/coverage/check?lat=-6.7407&lng=108.3459")
check "GET /api/coverage/check" 200 "$code"
grep -q '"status":"available"' /tmp/alinea-check.json && echo "  ok   cek titik Leuwimunding" || { echo "  FAIL cek titik Leuwimunding"; fail=$((fail+1)); }

code=$(curl -sS -o /tmp/alinea-lg.json -w '%{http_code}' "$BASE/api/looking-glass")
check "GET /api/looking-glass" 200 "$code"
grep -q '"available"' /tmp/alinea-lg.json && echo "  ok   looking glass payload" || { echo "  FAIL looking glass payload"; fail=$((fail+1)); }
if python3 - <<'PY'
import json
d = json.load(open('/tmp/alinea-lg.json'))
names = {x.get('name') for x in d.get('internet', [])}
wanted = {'Google', 'YouTube', 'WhatsApp', 'Instagram', 'TikTok', 'Shopee', 'Tokopedia', 'Netflix', 'Discord', 'Mobile Legends'}
ok = len(names) >= 11 and wanted <= names
ok = ok and all(isinstance(x.get('latencyMs'), (int, float)) or x.get('latencyMs') is None for x in d.get('internet', []))
ok = ok and all(isinstance(x.get('history'), list) for x in d.get('internet', []))
raise SystemExit(0 if ok else 1)
PY
then echo "  ok   uplink layanan populer"; pass=$((pass+1)); else echo "  FAIL uplink layanan populer"; fail=$((fail+1)); fi
grep -Eq '"(10|192\.168)\.[0-9]+\.[0-9]+\.' /tmp/alinea-lg.json && { echo "  FAIL IP internal bocor"; fail=$((fail+1)); } || echo "  ok   tanpa IP internal"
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
