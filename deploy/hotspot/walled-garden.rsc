# ============================================================
# Alinea Hotspot - walled garden untuk portal voucher
# RouterOS v6 / v7
# ============================================================
# Tujuan:
#   Pengguna yang BELUM login tetap bisa membuka halaman login hotspot
#   dan memanggil API https://alineanetwork.id/api/hotspot/*.
#
# Cara pakai:
#   1. Sesuaikan domain bila portal dipasang di domain lain.
#   2. Upload berkas ini ke router (Files), lalu jalankan:
#        /import file-name=walled-garden.rsc
#   3. Pastikan hotspot server aktif:
#        /ip hotspot print
#      Walled garden berlaku untuk semua hotspot server di router ini,
#      jadi nama server tidak perlu diubah. Bila router memiliki beberapa
#      profil hotspot, entry ini tetap berlaku global.
#
# Catatan idempotensi:
#   RouterOS tidak melakukan deduplikasi otomatis. Hapus entry lama
#   (opsional) sebelum impor ulang:
#        /ip hotspot walled-garden remove [find where comment~"alinea-hotspot"]
#
# DNS static TIDAK diperlukan. Walled garden sudah cukup: router
# mengizinkan resolusi DNS dan koneksi ke host yang terdaftar.
# ============================================================

/ip hotspot walled-garden

# --- Portal dan API Alinea (wajib) ---
add dst-host=alineanetwork.id action=allow comment="alinea-hotspot-portal"
add dst-host=www.alineanetwork.id action=allow comment="alinea-hotspot-portal"

# Subdomain lain (opsional). Aktifkan bila memakai CDN/subdomain aset.
# add dst-host="*.alineanetwork.id" action=allow comment="alinea-hotspot-portal-wildcard"

# --- TristanPay (opsional) ---
# Kode QR dirender di perangkat dari payload QRIS, dan status pembayaran
# diambil lewat server Alinea. Entry ini hanya diperlukan bila pengguna
# membuka halaman checkout TristanPay (pay_url) langsung dari browser.
add dst-host=pay.tristan.center action=allow comment="alinea-hotspot-payment"

# --- Diagnostik (opsional) ---
# Bila pengguna masih tidak bisa membuka halaman, cek dari router:
#   /tool fetch url="https://alineanetwork.id/api/hotspot/health" mode=https
# dan cek status hotspot:
#   /ip hotspot active print
#   /ip hotspot host print
