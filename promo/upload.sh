#!/usr/bin/env bash
# Upload hasil promo ke NAS \\10.0.40.10\Alinea\Brosur\2026
set -euo pipefail
cd /root/alinea/promo

CRED='healm4n%V0rtP@ss'
SHARE='//10.0.40.10/Alinea'
BASE='Brosur/2026'

echo "Menyiapkan folder di NAS..."
smbclient "$SHARE" -U "$CRED" -m SMB3 -t 60 -c "
  cd Brosur;
  mkdir 2026;
  cd 2026;
  mkdir Brosur-A4;
  mkdir Status-WhatsApp;
  mkdir Video;
  mkdir Logo-SMU;
  mkdir Source;
" >/dev/null 2>&1 || true

echo "Upload brosur A4..."
smbclient "$SHARE" -U "$CRED" -m SMB3 -t 90 -c "
  cd $BASE/Brosur-A4;
  lcd out/brosur/A4;
  prompt OFF;
  mput *.pdf;
  mput *.png;
  lcd ..;
  put out/README.txt README.txt;
" >/dev/null

echo "Upload status WhatsApp..."
smbclient "$SHARE" -U "$CRED" -m SMB3 -t 90 -c "
  cd $BASE/Status-WhatsApp;
  lcd out/brosur/Status-WA;
  prompt OFF;
  mput *.png;
" >/dev/null

echo "Upload logo SMU..."
smbclient "$SHARE" -U "$CRED" -m SMB3 -t 90 -c "
  cd $BASE/Logo-SMU;
  lcd out/Logo-SMU;
  prompt OFF;
  mput *;
" >/dev/null

echo "Upload source..."
smbclient "$SHARE" -U "$CRED" -m SMB3 -t 120 -c "
  cd $BASE/Source;
  lcd out/source;
  prompt OFF;
  put alinea-promo-source.tar.gz;
" >/dev/null

echo "Upload video..."
smbclient "$SHARE" -U "$CRED" -m SMB3 -t 300 -c "
  cd $BASE/Video;
  lcd out/video;
  prompt OFF;
  mput *.mp4;
" >/dev/null

echo "Selesai. Isi folder:"
smbclient "$SHARE" -U "$CRED" -m SMB3 -t 60 -c "
  cd $BASE;
  ls;
  cd Brosur-A4; ls;
  cd ../Status-WhatsApp; ls;
  cd ../Video; ls;
  cd ../Logo-SMU; ls;
"
