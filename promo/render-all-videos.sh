#!/usr/bin/env bash
set -e
cd /root/alinea/promo
for v in 1 2 3 4 5; do
  echo "=== VIDEO $v ==="
  node render-video.mjs "$v"
done
echo "ALL VIDEOS DONE"
