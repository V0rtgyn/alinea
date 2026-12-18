# ============================================================
# Alinea Hotspot - walled garden portal + jendela bayar 5 menit
# Dibangun oleh scripts/build-walled-garden.js dari deploy/hotspot/payment-domains.json
# JANGAN edit berkas ini manual: ubah katalog lalu build ulang.
#
# Kebutuhan: RouterOS 7.x (src-address-list pada walled-garden ip).
#
# Cara pakai:
#   1. Upload berkas ini ke router (Files).
#   2. /import file-name=walled-garden.rsc
#   3. Cek: /ip hotspot walled-garden ip print where comment~"alinea-hg"
#           /ip firewall address-list print where list="hg-window"
#
# Idempotensi: impor ulang akan menghapus entry Alinea yang lama lebih
# dulu, jadi aman dijalankan berkali-kali.
# ============================================================

# --- 0. Bersihkan konfigurasi Alinea sebelumnya ---
/ip hotspot walled-garden
remove [find where comment~"alinea-hg"]
remove [find where comment~"alinea-hotspot"]

/ip hotspot walled-garden ip
remove [find where comment~"alinea-hg"]
remove [find where comment~"alinea-hotspot"]

/system scheduler remove [find where name="alinea-hg-window"]
/system script remove [find where name="alinea-hg-window"]

# --- 1. Portal Alinea: selalu terbuka, tanpa batas waktu ---
# Diperlukan agar halaman login, status pesanan, dan panduan tetap bisa
# dibuka setelah jendela 5 menit habis.
/ip hotspot walled-garden ip
add action=accept dst-host=alineanetwork.id comment="alinea-hg-portal"
add action=accept dst-host="*.alineanetwork.id" comment="alinea-hg-portal"
add action=accept dst-host=pay.tristan.center comment="alinea-hg-portal"
add action=accept dst-host="*.pay.tristan.center" comment="alinea-hg-portal"

# --- 2. Jendela 5 menit untuk host hotspot baru ---
# Scheduler memindai /ip hotspot host. Host yang belum pernah melihat
# jendela dimasukkan ke "hg-window" (timeout 5m) dan ditandai di
# "hg-seen" (timeout 2h) agar reconnect tidak memberi waktu tambahan.
/system script
add name=alinea-hg-window policy=read,write,policy,test source={
  :local win "hg-window"
  :local seen "hg-seen"
  :local done "hg-done"
  :foreach h in=[/ip hotspot host find] do={
    :local a [:tostr [/ip hotspot host get $h address]]
    :if ([:len $a] > 0) do={
      :local auth [/ip hotspot host get $h authorized]
      # Hanya host baru (uptime < 60 detik) yang boleh membuka jendela.
      :local up [/ip hotspot host get $h uptime]
      :local fresh true
      :foreach c in={"m";"h";"d";"w"} do={
        :if ([:typeof [:find $up $c]] != "nil") do={ :set fresh false }
      }
      :if ($auth = false) do={
        :if ($fresh = true) do={
          :if ([:len [/ip firewall address-list find where list=$seen address=$a]] = 0) do={
            /ip firewall address-list add list=$win address=$a timeout=5m comment="alinea-hg-window"
            /ip firewall address-list add list=$seen address=$a timeout=2h comment="alinea-hg-seen"
          }
        }
      }
    }
  }
  # Setelah jendela habis, putuskan conntrack lama agar koneksi WhatsApp
  # yang sudah established tidak bertahan tanpa batas.
  :foreach s in=[/ip firewall address-list find where list=$seen] do={
    :local sa [:tostr [/ip firewall address-list get $s address]]
    :if ([:len [/ip firewall address-list find where list=$win address=$sa]] = 0) do={
      :if ([:len [/ip firewall address-list find where list=$done address=$sa]] = 0) do={
        :if ([:len [/ip hotspot active find where address=$sa]] = 0) do={
          :local cs [/ip firewall connection find where src-address~("^" . $sa . ":")]
          :if ([:len $cs] > 0) do={ /ip firewall connection remove $cs }
          /ip firewall address-list add list=$done address=$sa timeout=2h comment="alinea-hg-done"
        }
      }
    }
  }
}

/system scheduler
add name=alinea-hg-window interval=10s on-event="/system script run alinea-hg-window" policy=read,write,policy,test comment="alinea-hg-window"

# --- 3. Domain pembayaran: hanya untuk src-address-list=hg-window ---
# Total 108 root domain; setiap root menghasilkan entry apex + wildcard.
# Katalog: deploy/hotspot/payment-domains.json
/ip hotspot walled-garden ip

# WhatsApp (5 domain)
add action=accept src-address-list=hg-window dst-host=whatsapp.net comment="alinea-hg-whatsapp"
add action=accept src-address-list=hg-window dst-host="*.whatsapp.net" comment="alinea-hg-whatsapp"
add action=accept src-address-list=hg-window dst-host=whatsapp.com comment="alinea-hg-whatsapp"
add action=accept src-address-list=hg-window dst-host="*.whatsapp.com" comment="alinea-hg-whatsapp"
add action=accept src-address-list=hg-window dst-host=wa.me comment="alinea-hg-whatsapp"
add action=accept src-address-list=hg-window dst-host="*.wa.me" comment="alinea-hg-whatsapp"
add action=accept src-address-list=hg-window dst-host=fbcdn.net comment="alinea-hg-whatsapp"
add action=accept src-address-list=hg-window dst-host="*.fbcdn.net" comment="alinea-hg-whatsapp"
add action=accept src-address-list=hg-window dst-host=fbsbx.com comment="alinea-hg-whatsapp"
add action=accept src-address-list=hg-window dst-host="*.fbsbx.com" comment="alinea-hg-whatsapp"

# E-wallet & fintech (38 domain)
add action=accept src-address-list=hg-window dst-host=gojek.com comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.gojek.com" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=gojekapi.com comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.gojekapi.com" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=gojek.co.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.gojek.co.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=gopay.co.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.gopay.co.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=gojekcdn.com comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.gojekcdn.com" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=ovo.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.ovo.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=dana.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.dana.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=shopeepay.co.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.shopeepay.co.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=shopee.co.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.shopee.co.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=shopee.com comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.shopee.com" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=shopeemobile.com comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.shopeemobile.com" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=linkaja.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.linkaja.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=astrapay.com comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.astrapay.com" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=sakuku.co.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.sakuku.co.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=isaku.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.isaku.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=payfazz.com comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.payfazz.com" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=flip.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.flip.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=krom.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.krom.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=jenius.com comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.jenius.com" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=btpn.com comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.btpn.com" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=btpnsyariah.com comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.btpnsyariah.com" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=blu.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.blu.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=blubybcadigital.co.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.blubybcadigital.co.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=seabank.co.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.seabank.co.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=jago.com comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.jago.com" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=bankjago.co.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.bankjago.co.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=bankneocommerce.co.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.bankneocommerce.co.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=superbank.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.superbank.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=saqu.co.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.saqu.co.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=banksaqu.co.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.banksaqu.co.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=allo.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.allo.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=allobank.com comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.allobank.com" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=linebank.co.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.linebank.co.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=hibank.co.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.hibank.co.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=aladinbank.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.aladinbank.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=amarbank.co.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.amarbank.co.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=bankraya.co.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.bankraya.co.id" comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host=motionbank.co.id comment="alinea-hg-ewallet"
add action=accept src-address-list=hg-window dst-host="*.motionbank.co.id" comment="alinea-hg-ewallet"

# Bank nasional (32 domain)
add action=accept src-address-list=hg-window dst-host=bca.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.bca.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=klikbca.com comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.klikbca.com" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=bankmandiri.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.bankmandiri.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=mandiri.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.mandiri.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=bni.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.bni.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=wondr.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.wondr.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=bri.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.bri.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=brimo.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.brimo.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=bankbsi.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.bankbsi.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=byond.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.byond.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=btn.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.btn.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=cimbniaga.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.cimbniaga.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=cimb.com comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.cimb.com" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=permatabank.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.permatabank.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=permata.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.permata.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=danamon.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.danamon.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=panin.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.panin.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=bankmega.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.bankmega.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=megasyariah.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.megasyariah.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=nobubank.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.nobubank.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=banksinarmas.com comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.banksinarmas.com" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=maybank.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.maybank.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=uob.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.uob.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=ocbc.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.ocbc.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=ocbc.com comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.ocbc.com" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=dbs.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.dbs.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=dbs.com comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.dbs.com" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=citibank.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.citibank.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=hsbc.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.hsbc.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=sc.com comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.sc.com" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=bankmuamalat.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.bankmuamalat.co.id" comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host=bankmestika.co.id comment="alinea-hg-bank-nasional"
add action=accept src-address-list=hg-window dst-host="*.bankmestika.co.id" comment="alinea-hg-bank-nasional"

# Bank pembangunan daerah (26 domain)
add action=accept src-address-list=hg-window dst-host=bjb.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.bjb.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=bankjateng.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.bankjateng.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=bankjatim.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.bankjatim.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=bankdki.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.bankdki.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=banknagari.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.banknagari.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=bankaceh.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.bankaceh.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=banksumut.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.banksumut.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=banksulselbar.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.banksulselbar.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=bankkaltimtara.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.bankkaltimtara.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=bankbpdbali.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.bankbpdbali.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=bankntb.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.bankntb.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=bankntt.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.bankntt.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=banksulutgo.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.banksulutgo.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=bankmaluku.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.bankmaluku.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=bankpapua.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.bankpapua.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=bankbengkulu.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.bankbengkulu.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=banksumselbabel.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.banksumselbabel.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=bankjambi.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.bankjambi.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=bankriaukepri.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.bankriaukepri.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=banklampung.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.banklampung.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=bankkalsel.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.bankkalsel.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=bankkalteng.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.bankkalteng.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=bankkalbar.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.bankkalbar.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=banksultra.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.banksultra.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=banksulteng.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.banksulteng.co.id" comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host=bankgorontalo.co.id comment="alinea-hg-bank-daerah"
add action=accept src-address-list=hg-window dst-host="*.bankgorontalo.co.id" comment="alinea-hg-bank-daerah"

# QRIS & payment gateway (7 domain)
add action=accept src-address-list=hg-window dst-host=qris.id comment="alinea-hg-qris-gateway"
add action=accept src-address-list=hg-window dst-host="*.qris.id" comment="alinea-hg-qris-gateway"
add action=accept src-address-list=hg-window dst-host=midtrans.com comment="alinea-hg-qris-gateway"
add action=accept src-address-list=hg-window dst-host="*.midtrans.com" comment="alinea-hg-qris-gateway"
add action=accept src-address-list=hg-window dst-host=xendit.co comment="alinea-hg-qris-gateway"
add action=accept src-address-list=hg-window dst-host="*.xendit.co" comment="alinea-hg-qris-gateway"
add action=accept src-address-list=hg-window dst-host=duitku.com comment="alinea-hg-qris-gateway"
add action=accept src-address-list=hg-window dst-host="*.duitku.com" comment="alinea-hg-qris-gateway"
add action=accept src-address-list=hg-window dst-host=nicepay.co.id comment="alinea-hg-qris-gateway"
add action=accept src-address-list=hg-window dst-host="*.nicepay.co.id" comment="alinea-hg-qris-gateway"
add action=accept src-address-list=hg-window dst-host=espay.id comment="alinea-hg-qris-gateway"
add action=accept src-address-list=hg-window dst-host="*.espay.id" comment="alinea-hg-qris-gateway"
add action=accept src-address-list=hg-window dst-host=tripay.co.id comment="alinea-hg-qris-gateway"
add action=accept src-address-list=hg-window dst-host="*.tripay.co.id" comment="alinea-hg-qris-gateway"
