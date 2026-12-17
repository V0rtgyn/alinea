#!/usr/bin/env bash
# Render 5 video secara paralel (5 worker terpisah).
set -euo pipefail
cd /root/alinea/promo
mkdir -p out/video
rm -f out/video/*.mp4
printf '%s\n' 1 2 3 4 5 | xargs -P5 -I{} bash -c '
  v={}
  echo "[worker $v] mulai $(date +%H:%M:%S)"
  node render-video.mjs "$v" > "out/video/render-$v.log" 2>&1
  echo "[worker $v] selesai $(date +%H:%M:%S)"
'
echo "SEMUA VIDEO SELESAI $(date +%H:%M:%S)"
ls -lh out/video/*.mp4
