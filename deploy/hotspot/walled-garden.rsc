# ============================================================
# Alinea Hotspot - walled garden portal + jendela bayar 5 menit
# Dibangun oleh scripts/build-walled-garden.js dari deploy/hotspot/payment-domains.json
# JANGAN edit berkas ini manual: ubah katalog lalu build ulang.
#
# Kebutuhan: RouterOS 7.x (src-address-list + dst-address-list pada
# walled-garden ip). Diuji pada 7.24.8.
#
# Cara pakai:
#   1. Upload berkas ini ke router (Files).
#   2. /import file-name=walled-garden.rsc
#   3. Cek: /ip firewall address-list print where list="hg-window"
#           /ip hotspot walled-garden print where comment~"alinea-hg"
#           /system scheduler print where name~"alinea-hg"
#
# Idempotensi: impor ulang menghapus konfigurasi Alinea yang lama lebih
# dulu, jadi aman dijalankan berkali-kali.
# ============================================================

# --- 0. Bersihkan konfigurasi Alinea sebelumnya ---
/ip hotspot walled-garden
remove [find where comment~"alinea-hg"]
remove [find where comment~"alinea-hotspot"]

/ip hotspot walled-garden ip
remove [find where comment~"alinea-hg"]
remove [find where comment~"alinea-hotspot"]

/system scheduler remove [find where name~"alinea-hg"]
/system script remove [find where name~"alinea-hg"]

/ip firewall address-list remove [find where list="hg-pay"]
/ip firewall address-list remove [find where list="hg-window"]
/ip firewall address-list remove [find where list="hg-seen"]
/ip firewall address-list remove [find where list="hg-done"]

# --- 1. Portal Alinea: selalu terbuka, tanpa batas waktu ---
# Host-form walled garden mendukung wildcard, jadi seluruh subdomain
# portal ikut terbuka. Diperlukan agar halaman login/status/kode tetap
# bisa dibuka setelah jendela 5 menit habis.
/ip hotspot walled-garden
add dst-host=alineanetwork.id action=allow comment="alinea-hg-portal"
add dst-host="*.alineanetwork.id" action=allow comment="alinea-hg-portal"
add dst-host=pay.tristan.center action=allow comment="alinea-hg-portal"
add dst-host="*.pay.tristan.center" action=allow comment="alinea-hg-portal"

# --- 2. Jendela 5 menit untuk host hotspot baru ---
# Scheduler memindai /ip hotspot host. Host baru yang belum terautentikasi
# dimasukkan ke "hg-window" (timeout 5m) dan ditandai di
# "hg-seen" (timeout 2h) agar reconnect tidak memberi jendela baru.
# Saat jendela habis, conntrack host tsb diputus sekali (ditandai
# "hg-done") supaya koneksi WhatsApp yang sudah established tidak
# bertahan tanpa batas.
/system script
add name=alinea-hg-window policy=read,write,policy,test source={
  :local win "hg-window"
  :local seen "hg-seen"
  :local done "hg-done"
  :foreach h in=[/ip hotspot host find] do={
    :local a [:tostr [/ip hotspot host get $h address]]
    :if ([:len $a] > 0) do={
      :local auth [/ip hotspot host get $h authorized]
      # Hanya host yang baru terlihat (uptime < 1 menit) yang dibuka
      # jendelanya; host lama tidak boleh dapat jendela baru.
      :local up [/ip hotspot host get $h uptime]
      :if ($auth = false and $up < 1m) do={
        :if ([:len [/ip firewall address-list find where list=$seen address=$a]] = 0) do={
          /ip firewall address-list add list=$win address=$a timeout=5m comment="alinea-hg-window"
          /ip firewall address-list add list=$seen address=$a timeout=2h comment="alinea-hg-seen"
        }
      }
    }
  }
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

# --- 3. Isi "hg-pay" dari cache DNS router ---
# Semua nama yang berakhiran salah satu dari 108 root domain katalog
# (termasuk subdomain dan CDN-nya) dimasukkan ke address-list hg-pay.
# Ini pengganti wildcard, karena walled-garden ip tidak mendukungnya.
/system script
add name=alinea-hg-pay policy=read,write,policy,test source={
  :local re "(^|\\.)(whatsapp\\.net|whatsapp\\.com|wa\\.me|fbcdn\\.net|fbsbx\\.com|gojek\\.com|gojekapi\\.com|gojek\\.co\\.id|gopay\\.co\\.id|gojekcdn\\.com|ovo\\.id|dana\\.id|shopeepay\\.co\\.id|shopee\\.co\\.id|shopee\\.com|shopeemobile\\.com|linkaja\\.id|astrapay\\.com|sakuku\\.co\\.id|isaku\\.id|payfazz\\.com|flip\\.id|krom\\.id|jenius\\.com|btpn\\.com|btpnsyariah\\.com|blu\\.id|blubybcadigital\\.co\\.id|seabank\\.co\\.id|jago\\.com|bankjago\\.co\\.id|bankneocommerce\\.co\\.id|superbank\\.id|saqu\\.co\\.id|banksaqu\\.co\\.id|allo\\.id|allobank\\.com|linebank\\.co\\.id|hibank\\.co\\.id|aladinbank\\.id|amarbank\\.co\\.id|bankraya\\.co\\.id|motionbank\\.co\\.id|bca\\.co\\.id|klikbca\\.com|bankmandiri\\.co\\.id|mandiri\\.co\\.id|bni\\.co\\.id|wondr\\.co\\.id|bri\\.co\\.id|brimo\\.co\\.id|bankbsi\\.co\\.id|byond\\.co\\.id|btn\\.co\\.id|cimbniaga\\.co\\.id|cimb\\.com|permatabank\\.co\\.id|permata\\.co\\.id|danamon\\.co\\.id|panin\\.co\\.id|bankmega\\.co\\.id|megasyariah\\.co\\.id|nobubank\\.co\\.id|banksinarmas\\.com|maybank\\.co\\.id|uob\\.co\\.id|ocbc\\.id|ocbc\\.com|dbs\\.id|dbs\\.com|citibank\\.co\\.id|hsbc\\.co\\.id|sc\\.com|bankmuamalat\\.co\\.id|bankmestika\\.co\\.id|bjb\\.co\\.id|bankjateng\\.co\\.id|bankjatim\\.co\\.id|bankdki\\.co\\.id|banknagari\\.co\\.id|bankaceh\\.co\\.id|banksumut\\.co\\.id|banksulselbar\\.co\\.id|bankkaltimtara\\.co\\.id|bankbpdbali\\.co\\.id|bankntb\\.co\\.id|bankntt\\.co\\.id|banksulutgo\\.co\\.id|bankmaluku\\.co\\.id|bankpapua\\.co\\.id|bankbengkulu\\.co\\.id|banksumselbabel\\.co\\.id|bankjambi\\.co\\.id|bankriaukepri\\.co\\.id|banklampung\\.co\\.id|bankkalsel\\.co\\.id|bankkalteng\\.co\\.id|bankkalbar\\.co\\.id|banksultra\\.co\\.id|banksulteng\\.co\\.id|bankgorontalo\\.co\\.id|qris\\.id|midtrans\\.com|xendit\\.co|duitku\\.com|nicepay\\.co\\.id|espay\\.id|tripay\\.co\\.id)\\$"
  :local pay "hg-pay"
  :local max 2000
  :if ([/ip firewall address-list print count-only where list=$pay] > $max) do={
    :log warning "alinea-hg-pay: address-list penuh, pemindaian dilewati"
    :return
  }
  :local n 0
  :foreach e in=[/ip dns cache find] do={
    :local nm [:tostr [/ip dns cache get $e name]]
    :if ($nm ~ $re) do={
      :local t [:tostr [/ip dns cache get $e type]]
      :local ip ""
      :if ($t = "A") do={
        :set ip [:tostr [/ip dns cache get $e data]]
      }
      :if ($t = "CNAME") do={
        # Subdomain bank sering CNAME ke CDN: resolve targetnya.
        :local tg [:tostr [/ip dns cache get $e data]]
        :if ([:pick $tg ([:len $tg] - 1)] = ".") do={ :set tg [:pick $tg 0 ([:len $tg] - 1)] }
        :do { :set ip [:resolve $tg] } on-error={ :set ip "" }
      }
      :if ([:len $ip] > 0) do={
        :if ([:len [/ip firewall address-list find where list=$pay address=$ip]] = 0) do={
          /ip firewall address-list add list=$pay address=$ip timeout=20m comment="alinea-hg-pay"
          :set n ($n + 1)
        }
      }
    }
  }
  :if ($n > 0) do={ :log info ("alinea-hg-pay: " . $n . " alamat baru") }
}

/system scheduler
add name=alinea-hg-pay interval=5s on-event="/system script run alinea-hg-pay" policy=read,write,policy,test comment="alinea-hg-pay"

# --- 4. Aturan walled garden: hg-pay hanya untuk hg-window ---
# Satu aturan untuk 108 root domain (via address-list). Client di luar
# "hg-window" tidak bisa membuka WhatsApp/e-wallet/m-banking sebelum login.
/ip hotspot walled-garden ip
add action=accept dst-address-list=hg-pay src-address-list=hg-window comment="alinea-hg-pay-window"

# --- 5. Resolusi awal (apex + www) supaya aplikasi langsung bisa konek ---
# Entry ini hanya berlaku untuk client di "hg-window"; setelah 20m
# scheduler di atas yang memperbarui daftar dari cache DNS.
/ip firewall address-list
:foreach d in={"whatsapp.net";"www.whatsapp.net";"whatsapp.com";"www.whatsapp.com";"wa.me";"www.wa.me";"fbcdn.net";"www.fbcdn.net";"fbsbx.com";"www.fbsbx.com";"gojek.com";"www.gojek.com"} do={
  :do {
    :local ip [:resolve $d]
    :if ([:len [/ip firewall address-list find where list="hg-pay" address=$ip]] = 0) do={
      /ip firewall address-list add list="hg-pay" address=$ip timeout=1h comment="alinea-hg-pay"
    }
  } on-error={}
}
:foreach d in={"gojekapi.com";"www.gojekapi.com";"gojek.co.id";"www.gojek.co.id";"gopay.co.id";"www.gopay.co.id";"gojekcdn.com";"www.gojekcdn.com";"ovo.id";"www.ovo.id";"dana.id";"www.dana.id"} do={
  :do {
    :local ip [:resolve $d]
    :if ([:len [/ip firewall address-list find where list="hg-pay" address=$ip]] = 0) do={
      /ip firewall address-list add list="hg-pay" address=$ip timeout=1h comment="alinea-hg-pay"
    }
  } on-error={}
}
:foreach d in={"shopeepay.co.id";"www.shopeepay.co.id";"shopee.co.id";"www.shopee.co.id";"shopee.com";"www.shopee.com";"shopeemobile.com";"www.shopeemobile.com";"linkaja.id";"www.linkaja.id";"astrapay.com";"www.astrapay.com"} do={
  :do {
    :local ip [:resolve $d]
    :if ([:len [/ip firewall address-list find where list="hg-pay" address=$ip]] = 0) do={
      /ip firewall address-list add list="hg-pay" address=$ip timeout=1h comment="alinea-hg-pay"
    }
  } on-error={}
}
:foreach d in={"sakuku.co.id";"www.sakuku.co.id";"isaku.id";"www.isaku.id";"payfazz.com";"www.payfazz.com";"flip.id";"www.flip.id";"krom.id";"www.krom.id";"jenius.com";"www.jenius.com"} do={
  :do {
    :local ip [:resolve $d]
    :if ([:len [/ip firewall address-list find where list="hg-pay" address=$ip]] = 0) do={
      /ip firewall address-list add list="hg-pay" address=$ip timeout=1h comment="alinea-hg-pay"
    }
  } on-error={}
}
:foreach d in={"btpn.com";"www.btpn.com";"btpnsyariah.com";"www.btpnsyariah.com";"blu.id";"www.blu.id";"blubybcadigital.co.id";"www.blubybcadigital.co.id";"seabank.co.id";"www.seabank.co.id";"jago.com";"www.jago.com"} do={
  :do {
    :local ip [:resolve $d]
    :if ([:len [/ip firewall address-list find where list="hg-pay" address=$ip]] = 0) do={
      /ip firewall address-list add list="hg-pay" address=$ip timeout=1h comment="alinea-hg-pay"
    }
  } on-error={}
}
:foreach d in={"bankjago.co.id";"www.bankjago.co.id";"bankneocommerce.co.id";"www.bankneocommerce.co.id";"superbank.id";"www.superbank.id";"saqu.co.id";"www.saqu.co.id";"banksaqu.co.id";"www.banksaqu.co.id";"allo.id";"www.allo.id"} do={
  :do {
    :local ip [:resolve $d]
    :if ([:len [/ip firewall address-list find where list="hg-pay" address=$ip]] = 0) do={
      /ip firewall address-list add list="hg-pay" address=$ip timeout=1h comment="alinea-hg-pay"
    }
  } on-error={}
}
:foreach d in={"allobank.com";"www.allobank.com";"linebank.co.id";"www.linebank.co.id";"hibank.co.id";"www.hibank.co.id";"aladinbank.id";"www.aladinbank.id";"amarbank.co.id";"www.amarbank.co.id";"bankraya.co.id";"www.bankraya.co.id"} do={
  :do {
    :local ip [:resolve $d]
    :if ([:len [/ip firewall address-list find where list="hg-pay" address=$ip]] = 0) do={
      /ip firewall address-list add list="hg-pay" address=$ip timeout=1h comment="alinea-hg-pay"
    }
  } on-error={}
}
:foreach d in={"motionbank.co.id";"www.motionbank.co.id";"bca.co.id";"www.bca.co.id";"klikbca.com";"www.klikbca.com";"bankmandiri.co.id";"www.bankmandiri.co.id";"mandiri.co.id";"www.mandiri.co.id";"bni.co.id";"www.bni.co.id"} do={
  :do {
    :local ip [:resolve $d]
    :if ([:len [/ip firewall address-list find where list="hg-pay" address=$ip]] = 0) do={
      /ip firewall address-list add list="hg-pay" address=$ip timeout=1h comment="alinea-hg-pay"
    }
  } on-error={}
}
:foreach d in={"wondr.co.id";"www.wondr.co.id";"bri.co.id";"www.bri.co.id";"brimo.co.id";"www.brimo.co.id";"bankbsi.co.id";"www.bankbsi.co.id";"byond.co.id";"www.byond.co.id";"btn.co.id";"www.btn.co.id"} do={
  :do {
    :local ip [:resolve $d]
    :if ([:len [/ip firewall address-list find where list="hg-pay" address=$ip]] = 0) do={
      /ip firewall address-list add list="hg-pay" address=$ip timeout=1h comment="alinea-hg-pay"
    }
  } on-error={}
}
:foreach d in={"cimbniaga.co.id";"www.cimbniaga.co.id";"cimb.com";"www.cimb.com";"permatabank.co.id";"www.permatabank.co.id";"permata.co.id";"www.permata.co.id";"danamon.co.id";"www.danamon.co.id";"panin.co.id";"www.panin.co.id"} do={
  :do {
    :local ip [:resolve $d]
    :if ([:len [/ip firewall address-list find where list="hg-pay" address=$ip]] = 0) do={
      /ip firewall address-list add list="hg-pay" address=$ip timeout=1h comment="alinea-hg-pay"
    }
  } on-error={}
}
:foreach d in={"bankmega.co.id";"www.bankmega.co.id";"megasyariah.co.id";"www.megasyariah.co.id";"nobubank.co.id";"www.nobubank.co.id";"banksinarmas.com";"www.banksinarmas.com";"maybank.co.id";"www.maybank.co.id";"uob.co.id";"www.uob.co.id"} do={
  :do {
    :local ip [:resolve $d]
    :if ([:len [/ip firewall address-list find where list="hg-pay" address=$ip]] = 0) do={
      /ip firewall address-list add list="hg-pay" address=$ip timeout=1h comment="alinea-hg-pay"
    }
  } on-error={}
}
:foreach d in={"ocbc.id";"www.ocbc.id";"ocbc.com";"www.ocbc.com";"dbs.id";"www.dbs.id";"dbs.com";"www.dbs.com";"citibank.co.id";"www.citibank.co.id";"hsbc.co.id";"www.hsbc.co.id"} do={
  :do {
    :local ip [:resolve $d]
    :if ([:len [/ip firewall address-list find where list="hg-pay" address=$ip]] = 0) do={
      /ip firewall address-list add list="hg-pay" address=$ip timeout=1h comment="alinea-hg-pay"
    }
  } on-error={}
}
:foreach d in={"sc.com";"www.sc.com";"bankmuamalat.co.id";"www.bankmuamalat.co.id";"bankmestika.co.id";"www.bankmestika.co.id";"bjb.co.id";"www.bjb.co.id";"bankjateng.co.id";"www.bankjateng.co.id";"bankjatim.co.id";"www.bankjatim.co.id"} do={
  :do {
    :local ip [:resolve $d]
    :if ([:len [/ip firewall address-list find where list="hg-pay" address=$ip]] = 0) do={
      /ip firewall address-list add list="hg-pay" address=$ip timeout=1h comment="alinea-hg-pay"
    }
  } on-error={}
}
:foreach d in={"bankdki.co.id";"www.bankdki.co.id";"banknagari.co.id";"www.banknagari.co.id";"bankaceh.co.id";"www.bankaceh.co.id";"banksumut.co.id";"www.banksumut.co.id";"banksulselbar.co.id";"www.banksulselbar.co.id";"bankkaltimtara.co.id";"www.bankkaltimtara.co.id"} do={
  :do {
    :local ip [:resolve $d]
    :if ([:len [/ip firewall address-list find where list="hg-pay" address=$ip]] = 0) do={
      /ip firewall address-list add list="hg-pay" address=$ip timeout=1h comment="alinea-hg-pay"
    }
  } on-error={}
}
:foreach d in={"bankbpdbali.co.id";"www.bankbpdbali.co.id";"bankntb.co.id";"www.bankntb.co.id";"bankntt.co.id";"www.bankntt.co.id";"banksulutgo.co.id";"www.banksulutgo.co.id";"bankmaluku.co.id";"www.bankmaluku.co.id";"bankpapua.co.id";"www.bankpapua.co.id"} do={
  :do {
    :local ip [:resolve $d]
    :if ([:len [/ip firewall address-list find where list="hg-pay" address=$ip]] = 0) do={
      /ip firewall address-list add list="hg-pay" address=$ip timeout=1h comment="alinea-hg-pay"
    }
  } on-error={}
}
:foreach d in={"bankbengkulu.co.id";"www.bankbengkulu.co.id";"banksumselbabel.co.id";"www.banksumselbabel.co.id";"bankjambi.co.id";"www.bankjambi.co.id";"bankriaukepri.co.id";"www.bankriaukepri.co.id";"banklampung.co.id";"www.banklampung.co.id";"bankkalsel.co.id";"www.bankkalsel.co.id"} do={
  :do {
    :local ip [:resolve $d]
    :if ([:len [/ip firewall address-list find where list="hg-pay" address=$ip]] = 0) do={
      /ip firewall address-list add list="hg-pay" address=$ip timeout=1h comment="alinea-hg-pay"
    }
  } on-error={}
}
:foreach d in={"bankkalteng.co.id";"www.bankkalteng.co.id";"bankkalbar.co.id";"www.bankkalbar.co.id";"banksultra.co.id";"www.banksultra.co.id";"banksulteng.co.id";"www.banksulteng.co.id";"bankgorontalo.co.id";"www.bankgorontalo.co.id";"qris.id";"www.qris.id"} do={
  :do {
    :local ip [:resolve $d]
    :if ([:len [/ip firewall address-list find where list="hg-pay" address=$ip]] = 0) do={
      /ip firewall address-list add list="hg-pay" address=$ip timeout=1h comment="alinea-hg-pay"
    }
  } on-error={}
}
:foreach d in={"midtrans.com";"www.midtrans.com";"xendit.co";"www.xendit.co";"duitku.com";"www.duitku.com";"nicepay.co.id";"www.nicepay.co.id";"espay.id";"www.espay.id";"tripay.co.id";"www.tripay.co.id"} do={
  :do {
    :local ip [:resolve $d]
    :if ([:len [/ip firewall address-list find where list="hg-pay" address=$ip]] = 0) do={
      /ip firewall address-list add list="hg-pay" address=$ip timeout=1h comment="alinea-hg-pay"
    }
  } on-error={}
}
:foreach d in={"web.whatsapp.com";"g.whatsapp.net";"v.whatsapp.net";"api.whatsapp.com"} do={
  :do {
    :local ip [:resolve $d]
    :if ([:len [/ip firewall address-list find where list="hg-pay" address=$ip]] = 0) do={
      /ip firewall address-list add list="hg-pay" address=$ip timeout=1h comment="alinea-hg-pay"
    }
  } on-error={}
}
