/* Alinea Network — frontend interaktif (ES2024, tanpa framework) */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const rupiah = (n) =>
  new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(n) || 0);

const angka = (n) => new Intl.NumberFormat('id-ID').format(Number(n) || 0);

const angkaAtauNull = (value) => {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
};

const tanggal = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
};

async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || data?.ok === false) {
    const err = new Error(data?.message || `Permintaan gagal (${res.status}).`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data ?? {};
}

function toast(message, type = 'success', ms = 4200) {
  const wrap = $('#toast-wrap');
  if (!wrap) return;
  const el = document.createElement('div');
  el.className = `toast${type === 'error' ? ' is-error' : type === 'info' ? ' is-info' : ''}`;
  el.textContent = message;
  wrap.append(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'opacity .25s, transform .25s';
    setTimeout(() => el.remove(), 280);
  }, ms);
}

function setBusy(button, busy, label = 'Memproses…') {
  if (!button) return;
  if (busy) {
    button.dataset.prev = button.textContent;
    button.textContent = label;
    button.disabled = true;
  } else {
    button.textContent = button.dataset.prev || button.textContent;
    button.disabled = false;
  }
}

/* ------------------------------------------------------------------ */
/* Modal                                                              */
/* ------------------------------------------------------------------ */
const modalEl = $('#modal');
let modalOnClose = null;

function closeModal() {
  if (modalEl?.open) modalEl.close();
}

function openModal({ title, body, actions = [], onOpen, onClose }) {
  if (!modalEl) return;
  if (modalEl.open) modalEl.close();
  $('#modal-title').textContent = title || 'Detail';
  $('#modal-body').innerHTML = body || '';
  const actionsEl = $('#modal-actions');
  actionsEl.innerHTML = '';
  for (const action of actions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn ${action.class || 'btn-ghost'}`;
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      if (action.onClick) action.onClick();
      if (action.close !== false) closeModal();
    });
    actionsEl.append(btn);
  }
  modalOnClose = onClose || null;
  modalEl.showModal();
  onOpen?.(document.body);
}

$('#modal-close')?.addEventListener('click', closeModal);
modalEl?.addEventListener('click', (event) => {
  if (event.target === modalEl) closeModal();
});
modalEl?.addEventListener('close', () => {
  modalOnClose?.();
  modalOnClose = null;
});

/* ------------------------------------------------------------------ */
/* Navigasi & reveal                                                  */
/* ------------------------------------------------------------------ */
const header = $('.site-header');
const navToggle = $('#nav-toggle');
const navMenu = $('#nav-menu');

const closeNav = () => {
  navMenu?.classList.remove('is-open');
  navToggle?.setAttribute('aria-expanded', 'false');
  navToggle?.setAttribute('aria-label', 'Buka menu');
};

navToggle?.addEventListener('click', () => {
  const open = navMenu.classList.toggle('is-open');
  navToggle.setAttribute('aria-expanded', String(open));
  navToggle.setAttribute('aria-label', open ? 'Tutup menu' : 'Buka menu');
});
$$('#nav-menu a').forEach((a) => a.addEventListener('click', closeNav));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && navMenu?.classList.contains('is-open')) closeNav();
});
document.addEventListener('click', (event) => {
  if (!navMenu?.classList.contains('is-open')) return;
  if (navMenu.contains(event.target) || navToggle?.contains(event.target)) return;
  closeNav();
});

const onScroll = () => header?.classList.toggle('is-scrolled', window.scrollY > 12);
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

const revealObserver = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        revealObserver.unobserve(entry.target);
      }
    }
  },
  { threshold: 0.12, rootMargin: '0px 0px -40px 0px' },
);
$$('.reveal').forEach((el) => revealObserver.observe(el));

const counterObserver = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const el = entry.target;
      const target = Number(el.dataset.counter) || 0;
      const suffix = el.dataset.suffix || '';
      const decimals = target % 1 !== 0 ? 1 : 0;
      const start = performance.now();
      const duration = 1250;
      const tick = (now) => {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = `${(target * eased).toFixed(decimals).replace('.', ',')}${suffix}`;
        if (t < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      counterObserver.unobserve(el);
    }
  },
  { threshold: 0.4 },
);
$$('[data-counter]').forEach((el) => counterObserver.observe(el));

const yearEl = $('#year');
if (yearEl) yearEl.textContent = String(new Date().getFullYear());

function wireTabKeys(tabs) {
  tabs.forEach((tab, index) => {
    tab.tabIndex = tab.classList.contains('is-active') ? 0 : -1;
    tab.addEventListener('click', () => {
      for (const t of tabs) t.tabIndex = t === tab ? 0 : -1;
    });
    tab.addEventListener('keydown', (event) => {
      const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
      if (!keys.includes(event.key)) return;
      event.preventDefault();
      let nextIndex = index;
      if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = tabs.length - 1;
      const next = tabs[nextIndex];
      next.focus();
      next.click();
    });
  });
}

/* ------------------------------------------------------------------ */
/* Paket                                                              */
/* ------------------------------------------------------------------ */
const PACKAGES = {
  home: [
    {
      name: 'Home Eco',
      speed: 10,
      price: 125000,
      desc: 'Pilihan hemat untuk 1–3 perangkat. Browsing, media sosial, dan streaming ringan.',
      features: ['Unlimited tanpa FUP', 'Upload simetris', 'ONU WiFi standar', 'Support lokal'],
    },
    {
      name: 'Home Silver',
      speed: 20,
      price: 165000,
      popular: true,
      desc: 'Paling pas untuk keluarga kecil dan WFH. Multi perangkat tetap lancar.',
      features: ['Unlimited tanpa FUP', 'Upload simetris', 'ONU WiFi standar', 'Support lokal'],
    },
    {
      name: 'Home Gold',
      speed: 30,
      price: 220000,
      desc: 'Untuk keluarga aktif: streaming 4K, gaming, dan CCTV cloud sekaligus.',
      features: ['Unlimited tanpa FUP', 'Upload simetris', 'ONU WiFi dual band', 'IP dinamis publik'],
    },
    {
      name: 'Home Lite',
      speed: 50,
      price: 240000,
      desc: 'Koneksi kencang untuk kreator, gamer, dan rumah dengan banyak perangkat.',
      features: ['Unlimited tanpa FUP', 'Upload simetris', 'ONU WiFi dual band', 'Support lokal'],
    },
  ],
  bisnis: [
    {
      name: 'Biz Gold',
      speed: 30,
      price: 425000,
      desc: 'Untuk UMKM, kafe, dan toko yang butuh koneksi stabil untuk operasional.',
      features: ['Unlimited tanpa FUP', 'IP dinamis', 'SLA 99,5%', 'ONU WiFi dual band', 'Support prioritas'],
    },
    {
      name: 'Biz Lite',
      speed: 50,
      price: 775000,
      popular: true,
      desc: 'Kantor kecil dan sekolah. Mendukung banyak pengguna dan cloud aplikasi.',
      features: ['Unlimited tanpa FUP', 'IP publik statis (opsional)', 'SLA 99,5%', 'ONU WiFi dual band', 'Monitoring perangkat', 'Support prioritas'],
    },
    {
      name: 'Biz Pro',
      speed: 100,
      price: 1100000,
      desc: 'Untuk bisnis dengan kebutuhan bandwidth tinggi dan operasional 24 jam.',
      features: ['Unlimited tanpa FUP', 'IP publik statis', 'SLA 99,7%', 'ONU WiFi dual band', 'Support prioritas'],
    },
    {
      name: 'Biz Dedicated',
      speed: null,
      price: null,
      desc: 'Bandwidth 1:1, SLA khusus, dan desain jaringan sesuai kebutuhan bisnis Anda.',
      features: ['Simetris 1:1', 'SLA custom', 'Redundansi uplink', 'Account manager', 'Support prioritas'],
    },
  ],
  enterprise: [
    {
      name: 'Dedicated Internet',
      speed: 100,
      price: null,
      desc: 'Akses internet dedicated untuk kantor pusat, pabrik, dan instansi.',
      features: ['1:1 simetris', 'SLA 99,9%', 'BGP / IP publik', 'Monitoring 24/7'],
    },
    {
      name: 'Metro Ethernet',
      speed: null,
      price: null,
      desc: 'Interkoneksi antar kantor di jaringan fiber Alinea dengan latensi rendah.',
      features: ['Point-to-point', 'Point-to-multipoint', 'Skalabel', 'Survey desain'],
    },
    {
      name: 'Managed WiFi',
      speed: null,
      price: null,
      desc: 'WiFi terkelola untuk kafe, hotel, sekolah, dan ruang publik.',
      features: ['Captive portal', 'Voucher & billing', 'Manajemen terpusat', 'Analitik pengunjung'],
    },
    {
      name: 'Wholesale & Partner',
      speed: null,
      price: null,
      desc: 'Kapasitas wholesale, colocation ringan, dan kemitraan jaringan lokal.',
      features: ['Kapasitas fleksibel', 'NOC bersama', 'SLA kontrak', 'Dukungan teknis'],
    },
  ],
};

const packageGrid = $('#package-grid');

function renderPackages(category = 'home') {
  const list = PACKAGES[category] || PACKAGES.home;
  packageGrid.innerHTML = list
    .map(
      (p) => `
      <article class="pkg-card${p.popular ? ' is-popular' : ''}">
        <p class="pkg-name">${esc(p.name)}</p>
        <div class="pkg-speed">
          ${p.speed ? `<strong>${p.speed}</strong><span>Mbps</span>` : '<strong>Custom</strong><span>kapasitas</span>'}
        </div>
        <p class="pkg-desc">${esc(p.desc)}</p>
        <ul class="pkg-features">${p.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
        <div class="pkg-price">
          ${p.price ? `<strong>${rupiah(p.price)}</strong><span>/bulan</span>` : '<strong>Hubungi kami</strong><span>penawaran khusus</span>'}
        </div>
        <button class="btn ${p.popular ? 'btn-primary' : 'btn-soft'} pkg-choose" type="button"
          data-package="${esc(p.name)}" data-price="${p.price || ''}" data-speed="${p.speed || ''}">
          ${p.price ? 'Pilih paket' : 'Konsultasi'}
        </button>
      </article>`,
    )
    .join('');
}

$$('.pkg-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    $$('.pkg-tab').forEach((t) => {
      t.classList.toggle('is-active', t === tab);
      t.setAttribute('aria-selected', String(t === tab));
    });
    renderPackages(tab.dataset.cat);
  });
});
renderPackages('home');
wireTabKeys($$('.pkg-tab'));

packageGrid?.addEventListener('click', (event) => {
  const btn = event.target.closest('.pkg-choose');
  if (!btn) return;
  const note = $('#survey-note');
  const area = $('#survey-area');
  if (note && !note.value.trim()) {
    const price = btn.dataset.price ? ` (${rupiah(btn.dataset.price)})` : '';
    note.value = `Tertarik paket ${btn.dataset.package}${price}${btn.dataset.speed ? ` ${btn.dataset.speed} Mbps` : ''}.`;
  }
  if (area && !area.value) area.value = '';
  document.getElementById('coverage')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  setTimeout(() => {
    toggleSurvey(true);
    $('#survey-name')?.focus({ preventScroll: true });
  }, 480);
});

/* ------------------------------------------------------------------ */
/* Coverage                                                           */
/* ------------------------------------------------------------------ */
const coverageState = {
  map: null,
  areaMarkers: new Map(),
  userMarker: null,
  areas: [],
  pops: [],
  loaded: false,
  abort: null,
};

function initCoverageMap() {
  if (!window.L || coverageState.map) return;
  const map = L.map('map', {
    center: [-6.86, 108.255],
    zoom: 10,
    minZoom: 8,
    maxZoom: 18,
    scrollWheelZoom: false,
    zoomControl: true,
  });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
  }).addTo(map);
  coverageState.map = map;
  setTimeout(() => map.invalidateSize(), 300);
}

function markerIcon(status, extra = '') {
  return L.divIcon({
    className: '',
    html: `<span class="map-marker ${extra}${status === 'survey' ? ' is-survey' : status === 'planned' ? ' is-planned' : ''}"></span>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
    popupAnchor: [0, -10],
  });
}

function statusLabel(status) {
  if (status === 'available') return 'Tersedia';
  if (status === 'survey') return 'Perlu survey';
  if (status === 'planned') return 'Perencanaan';
  return 'Belum terjangkau';
}

function statusBadge(status) {
  return `<span class="badge badge-${status === 'available' ? 'available' : status === 'survey' ? 'survey' : 'planned'}">${statusLabel(status)}</span>`;
}

function renderCoverageMeta(meta = {}) {
  const el = $('#coverage-meta');
  const countEl = $('#map-area-count');
  if (el) {
    const updated = meta.updatedAt ? ` · data ${tanggal(meta.updatedAt)}` : '';
    el.textContent = `${angka(meta.availableAreas || 0)} dari ${angka(meta.totalAreas || 0)} area tersedia${updated}`;
  }
  if (countEl) countEl.textContent = angka(meta.totalAreas || coverageState.areas.length);
}

function addCoverageLayers() {
  const map = coverageState.map;
  if (!map) return;
  const layerAreas = L.layerGroup().addTo(map);
  for (const pop of coverageState.pops) {
    if (Number(pop.radiusKm) > 0) {
      L.circle([pop.lat, pop.lng], {
        radius: Number(pop.radiusKm) * 1000,
        color: '#22d3ee',
        weight: 1,
        opacity: 0.24,
        fillColor: '#22d3ee',
        fillOpacity: 0.04,
        interactive: false,
      }).addTo(map);
    }
    const marker = L.marker([pop.lat, pop.lng], { icon: markerIcon('available', 'is-pop') })
      .addTo(map)
      .bindPopup(
        `<strong>${esc(pop.name)}</strong><span>${esc(pop.role || 'POP')} · uplink ${esc(pop.uplink || '—')}</span><br><span>Radius indikatif ${esc(pop.radiusKm)} km · hingga ${esc(pop.maxMbps)} Mbps</span><br><span>${esc(pop.address || '')}</span>`,
      );
    marker.bindTooltip(pop.name, { direction: 'top', offset: [0, -12] });
  }
  for (const area of coverageState.areas) {
    const marker = L.marker([area.lat, area.lng], { icon: markerIcon(area.status) })
      .addTo(layerAreas)
      .bindPopup(
        `<strong>${esc(area.name)}</strong><span>Kec. ${esc(area.kecamatan)} · ${statusLabel(area.status)}</span><br>` +
          `<span>${area.maxMbps ? `Hingga ${area.maxMbps} Mbps` : area.eta ? `Target ${esc(area.eta)}` : 'Menunggu perencanaan'}</span><br>` +
          `<button class="btn btn-outline btn-sm" style="margin-top:8px" data-pick-area="${esc(area.name)}" data-lat="${area.lat}" data-lng="${area.lng}" data-status="${esc(area.status)}">Ajukan survey di sini</button>`,
      )
      .bindTooltip(`${area.name} · ${statusLabel(area.status)}`, { direction: 'top', offset: [0, -10] });
    coverageState.areaMarkers.set(area.name, marker);
  }
  // layerAreas marker tetap harus bisa diklik popup
  layerAreas.eachLayer(() => {});
}

async function loadCoverageMap() {
  initCoverageMap();
  try {
    const data = await api('/api/coverage/map');
    coverageState.areas = Array.isArray(data.areas) ? data.areas : [];
    coverageState.pops = Array.isArray(data.pops) ? data.pops : [];
    coverageState.loaded = true;
    addCoverageLayers();
    renderCoverageMeta(data?.coverage || { totalAreas: coverageState.areas.length, availableAreas: coverageState.areas.filter((a) => a.status === 'available').length, updatedAt: data.updatedAt });
    renderFeaturedAreas();
    const countEl = $('#map-area-count');
    if (countEl) countEl.textContent = angka(coverageState.areas.length);
  } catch (error) {
    const meta = $('#coverage-meta');
    if (meta) meta.textContent = 'Data coverage tidak dapat dimuat. Coba muat ulang.';
    toast(error.message, 'error');
  }
}

function renderFeaturedAreas() {
  const featured = coverageState.areas
    .filter((a) => a.status === 'available')
    .sort((a, b) => (b.popular ? 1 : 0) - (a.popular ? 1 : 0) || a.name.localeCompare(b.name, 'id'))
    .slice(0, 8);
  renderAreaResults(featured, 'Area populer');
}

function renderAreaResults(areas, caption = '') {
  const box = $('#coverage-results');
  if (!box) return;
  if (!areas.length) {
    box.innerHTML = `<div class="empty">Area tidak ditemukan. Ajukan survey lokasi agar tim kami memeriksa ketersediaan ODP di lokasi Anda.</div>`;
    return;
  }
  box.innerHTML =
    (caption ? `<p class="cov-meta" style="padding:2px 2px 4px">${esc(caption)}</p>` : '') +
    areas
      .map(
        (a) => `
        <button class="area-item is-${esc(a.status)}" type="button" data-focus-area="${esc(a.name)}" data-lat="${a.lat}" data-lng="${a.lng}" data-status="${esc(a.status)}">
          <span class="area-ico">${esc(a.name.slice(0, 2).toUpperCase())}</span>
          <span class="area-txt">
            <strong>${esc(a.name)}</strong>
            <span>Kec. ${esc(a.kecamatan)}${a.maxMbps ? ` · hingga ${esc(a.maxMbps)} Mbps` : a.eta ? ` · target ${esc(a.eta)}` : ''}</span>
          </span>
          ${statusBadge(a.status)}
        </button>`,
      )
      .join('');
}

async function searchCoverage(query) {
  const q = String(query || '').trim();
  if (q.length < 2) {
    renderFeaturedAreas();
    return;
  }
  coverageState.abort?.abort();
  coverageState.abort = new AbortController();
  const meta = $('#coverage-meta');
  if (meta) meta.textContent = 'Mencari area…';
  try {
    const data = await api(`/api/coverage?q=${encodeURIComponent(q)}`, { signal: coverageState.abort.signal });
    renderAreaResults(data.areas || [], `Hasil untuk “${q}”`);
    renderCoverageMeta(data.meta || {});
  } catch (error) {
    if (error.name === 'AbortError') return;
    toast(error.message, 'error');
  }
}

function focusArea(name, lat, lng, status) {
  const map = coverageState.map;
  if (map && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) {
    map.flyTo([Number(lat), Number(lng)], 13, { duration: 0.8 });
    const marker = coverageState.areaMarkers.get(name);
    if (marker) setTimeout(() => marker.openPopup(), 450);
  }
  if (status) {
    const label = statusLabel(status);
    const statusBox = $('#coverage-status');
    if (statusBox) {
      statusBox.classList.add('is-shown');
      statusBox.innerHTML = `<div class="status-card is-${status === 'available' ? 'available' : status === 'survey' ? 'survey' : 'out'}">
        <h4>${esc(name)}</h4>
        <p>Status indikatif: <strong>${label}</strong>. Tim Alinea akan memverifikasi ketersediaan ODP di lokasi.</p>
      </div>`;
    }
  }
  const areaField = $('#survey-area');
  if (areaField) areaField.value = name;
  const latField = $('#survey-lat');
  const lngField = $('#survey-lng');
  const latValue = lat === '' || lat === null || lat === undefined ? null : Number(lat);
  const lngValue = lng === '' || lng === null || lng === undefined ? null : Number(lng);
  if (latField) latField.value = Number.isFinite(latValue) ? String(latValue) : '';
  if (lngField) lngField.value = Number.isFinite(lngValue) ? String(lngValue) : '';
}

function renderCoverageCheck(result) {
  const box = $('#coverage-status');
  if (!box) return;
  const cls = result.status === 'available' ? 'available' : result.status === 'survey' ? 'survey' : 'out';
  const nearby = (result.nearbyAreas || [])
    .slice(0, 4)
    .map(
      (a) => `<button class="area-item is-${esc(a.status)}" type="button" data-focus-area="${esc(a.name)}" data-lat="${a.lat}" data-lng="${a.lng}" data-status="${esc(a.status)}">
        <span class="area-ico">${esc(a.name.slice(0, 2).toUpperCase())}</span>
        <span class="area-txt"><strong>${esc(a.name)}</strong><span>${esc(a.kecamatan)} · ${esc(a.distanceKm)} km</span></span>
        ${statusBadge(a.status)}
      </button>`,
    )
    .join('');
  box.classList.add('is-shown');
  const nearestAreaLine = result.nearestArea
    ? `${esc(result.nearestArea.name)} · ${esc(result.nearestArea.distanceKm)} km (${esc(statusLabel(result.nearestArea.status))})`
    : '—';
  const nearestPopLine = result.nearestPop
    ? `${esc(result.nearestPop.name)} · ${esc(result.nearestPop.distanceKm)} km`
    : '—';
  box.innerHTML = `
    <div class="status-card is-${cls}">
      <h4>${esc(result.label)}</h4>
      <p>${result.status === 'available' ? 'Lokasi Anda berada dekat area layanan yang sudah tersedia. Ajukan survey untuk konfirmasi titik ODP.' : result.status === 'survey' ? 'Lokasi Anda berada di area transisi. Perlu survey singkat untuk memastikan ketersediaan ODP.' : 'Lokasi Anda belum masuk jangkauan area layanan. Kirim permintaan agar kami pertimbangkan ekspansi jaringan.'}</p>
      <div class="status-line"><span>Area terdekat</span><strong>${nearestAreaLine}</strong></div>
      <div class="status-line"><span>POP terdekat</span><strong>${nearestPopLine}</strong></div>
      <div class="status-line"><span>Estimasi kecepatan</span><strong>${result.speedMbps ? `hingga ${esc(result.speedMbps)} Mbps` : '—'}</strong></div>
      ${nearby ? `<div style="margin-top:10px;display:grid;gap:8px"><span class="cov-meta">Area di sekitar lokasi</span>${nearby}</div>` : ''}
    </div>`;
  if (result.nearestPop) {
    const area = $('#survey-area');
    if (area) area.value = result.nearestArea?.name || result.nearbyAreas?.[0]?.name || result.nearestPop.name;
    const lat = $('#survey-lat');
    const lng = $('#survey-lng');
    if (lat) lat.value = '';
    if (lng) lng.value = '';
  }
}

async function useGeolocation(button) {
  if (!navigator.geolocation) {
    toast('Perangkat/browser tidak mendukung geolocation.', 'error');
    return;
  }
  setBusy(button, true, 'Mendeteksi lokasi…');
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      try {
        const { latitude, longitude } = pos.coords;
        const data = await api(`/api/coverage/check?lat=${encodeURIComponent(latitude)}&lng=${encodeURIComponent(longitude)}`);
        renderCoverageCheck(data.result);
        const surveyLat = $('#survey-lat');
        const surveyLng = $('#survey-lng');
        if (surveyLat) surveyLat.value = String(latitude);
        if (surveyLng) surveyLng.value = String(longitude);
        if (coverageState.map) {
          if (coverageState.userMarker) coverageState.userMarker.remove();
          coverageState.userMarker = L.marker([latitude, longitude], { icon: markerIcon('user', 'is-user') })
            .addTo(coverageState.map)
            .bindPopup('<strong>Lokasi Anda</strong><span>Titik perkiraan dari GPS perangkat.</span>')
            .openPopup();
          coverageState.map.flyTo([latitude, longitude], resultZoom(data.result), { duration: 1 });
        }
        $('#coverage-status')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch (error) {
        toast(error.message, 'error');
      } finally {
        setBusy(button, false);
      }
    },
    (error) => {
      setBusy(button, false);
      const message =
        error.code === error.PERMISSION_DENIED
          ? 'Izin lokasi ditolak. Anda tetap bisa mencari nama desa secara manual.'
          : 'Lokasi tidak dapat dideteksi. Coba lagi atau cari nama area.';
      toast(message, 'error');
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
  );
}

function resultZoom(result) {
  if (!result?.nearestPop) return 11;
  if (result.status === 'available') return 13;
  if (result.status === 'survey') return 11;
  return 10;
}

function toggleSurvey(open) {
  const form = $('#survey-form');
  const button = $('#btn-open-survey');
  if (!form) return;
  const show = typeof open === 'boolean' ? open : form.classList.contains('is-hidden');
  form.classList.toggle('is-hidden', !show);
  if (button) button.classList.toggle('is-hidden', show);
  if (show) form.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

$('#coverage-form')?.addEventListener('submit', (event) => {
  event.preventDefault();
  searchCoverage($('#coverage-input')?.value || '');
});

let searchTimer = null;
$('#coverage-input')?.addEventListener('input', (event) => {
  clearTimeout(searchTimer);
  const q = event.target.value.trim();
  searchTimer = setTimeout(() => searchCoverage(q), 320);
});

$('#btn-geo')?.addEventListener('click', (event) => useGeolocation(event.currentTarget));
$('#btn-open-survey')?.addEventListener('click', () => toggleSurvey(true));
$('#btn-close-survey')?.addEventListener('click', () => toggleSurvey(false));

document.addEventListener('click', (event) => {
  const pick = event.target.closest('[data-pick-area]');
  if (pick) {
    focusArea(pick.dataset.pickArea, pick.dataset.lat, pick.dataset.lng, pick.dataset.status);
    toggleSurvey(true);
    coverageState.map?.closePopup();
    return;
  }
  const focus = event.target.closest('[data-focus-area]');
  if (focus) {
    focusArea(focus.dataset.focusArea, focus.dataset.lat, focus.dataset.lng, focus.dataset.status);
  }
});

$('#survey-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const btn = form.querySelector('button[type="submit"]');
  const msg = $('#survey-msg');
  const payload = {
    name: $('#survey-name')?.value.trim(),
    phone: $('#survey-phone')?.value.trim(),
    address: $('#survey-address')?.value.trim(),
    area: $('#survey-area')?.value.trim(),
    note: $('#survey-note')?.value.trim(),
  };
  const latValue = angkaAtauNull($('#survey-lat')?.value);
  const lngValue = angkaAtauNull($('#survey-lng')?.value);
  if (latValue !== null) payload.lat = latValue;
  if (lngValue !== null) payload.lng = lngValue;
  setBusy(btn, true, 'Mengirim…');
  if (msg) {
    msg.textContent = '';
    msg.classList.remove('is-error');
  }
  try {
    const data = await api('/api/coverage/request', { method: 'POST', body: JSON.stringify(payload) });
    toast(data.message || 'Permintaan survey terkirim.');
    if (msg) {
      msg.textContent = data.message || 'Permintaan survey terkirim.';
      msg.classList.remove('is-error');
    }
    form.reset();
    const area = $('#survey-area');
    if (area) area.value = '';
    setTimeout(() => toggleSurvey(false), 1200);
  } catch (error) {
    if (msg) {
      msg.textContent = error.message;
      msg.classList.add('is-error');
    }
    toast(error.message, 'error');
  } finally {
    setBusy(btn, false);
  }
});

/* ------------------------------------------------------------------ */
/* Status jaringan                                                    */
/* ------------------------------------------------------------------ */
async function checkNetworkStatus() {
  const pill = $('#net-pill');
  const text = $('#net-text');
  try {
    const data = await api('/api/health');
    if (text) text.textContent = 'Jaringan normal';
    pill?.classList.remove('is-warn');
    if (data.coverage) renderCoverageMeta(data.coverage);
  } catch {
    if (text) text.textContent = 'Status tidak tersedia';
    pill?.classList.add('is-warn');
  }
}

/* ------------------------------------------------------------------ */
/* Area pelanggan                                                     */
/* ------------------------------------------------------------------ */
const customerLogin = $('#customer-login');
const customerDash = $('#customer-dashboard');
const loginForm = $('#login-form');
const loginError = $('#login-error');
let dashboardData = null;
let wifiLoaded = false;
let ticketCache = [];

function showLogin() {
  customerLogin?.classList.remove('is-hidden');
  customerDash?.classList.add('is-hidden');
  if (loginForm) loginForm.reset();
  if (loginError) {
    loginError.textContent = '';
    loginError.classList.remove('is-error');
  }
}

function showDashboard() {
  customerLogin?.classList.add('is-hidden');
  customerDash?.classList.remove('is-hidden');
}

function setDashError(message) {
  const box = $('#dash-error');
  if (!box) return;
  box.textContent = message || '';
  box.classList.toggle('is-error', Boolean(message));
}

async function loadDashboard({ silent = false } = {}) {
  const loading = $('#dash-loading');
  if (!silent) {
    loading?.removeAttribute('hidden');
    setDashError('');
  }
  try {
    const data = await api('/api/me');
    dashboardData = data.dashboard;
    renderDashboard(dashboardData);
    showDashboard();
    setDashError('');
    await Promise.all([loadTickets(), wifiLoaded ? loadWifi() : Promise.resolve()]);
    return true;
  } catch (error) {
    if (error.status === 401) {
      dashboardData = null;
      showLogin();
      if (!silent) toast('Sesi berakhir. Silakan login kembali.', 'info');
      return false;
    }
    setDashError(error.message);
    showDashboard();
    if (!silent) toast(error.message, 'error');
    return false;
  } finally {
    loading?.setAttribute('hidden', '');
  }
}

function statusPill(online) {
  return `<span class="status-pill ${online ? 'status-online' : 'status-offline'}"><span class="dot" style="width:5px;height:5px"></span>${online ? 'Online' : 'Offline'}</span>`;
}

function renderDashboard(d) {
  const p = d.pelanggan || {};
  const services = Array.isArray(d.layanans) ? d.layanans : [];
  const mainService = services[0];
  const nameEl = $('#dash-name');
  if (nameEl) nameEl.textContent = p.nama || 'Pelanggan Alinea';
  const idEl = $('#dash-id');
  if (idEl) idEl.textContent = `ID ${p.id || '—'} · ${p.phone || ''}`;
  const initial = (p.nama || 'A').trim().charAt(0).toUpperCase();
  const initialEl = $('#dash-initial');
  if (initialEl) initialEl.textContent = initial || 'A';

  const onlineCount = services.filter((s) => s.online).length;
  const stats = $('#dash-stats');
  if (stats) {
    stats.innerHTML = `
      <div class="dstat"><span>Paket utama</span><strong>${esc(mainService?.paket || '—')}</strong></div>
      <div class="dstat"><span>Tagihan</span><strong>${rupiah(d.tagihan?.total)}</strong></div>
      <div class="dstat"><span>Tiket terbuka</span><strong>${angka(d.tiket?.terbuka || 0)}</strong></div>
      <div class="dstat"><span>Status</span><strong class="${onlineCount ? 'neon' : ''}">${services.length ? `${onlineCount}/${services.length} online` : '—'}</strong></div>`;
  }

  const miniServices = $('#dash-services');
  if (miniServices) {
    miniServices.innerHTML = services.length
      ? services
          .slice(0, 3)
          .map(
            (s) => `<div class="mini-row"><span>${esc(s.paket)}<br><small>${esc(s.nolayanan)}</small></span><strong>${statusPill(s.online)}</strong></div>`,
          )
          .join('')
      : '<div class="empty">Belum ada layanan aktif.</div>';
  }

  const miniInvoices = $('#dash-invoices');
  if (miniInvoices) {
    miniInvoices.innerHTML = d.tagihan?.items?.length
      ? d.tagihan.items
          .slice(0, 3)
          .map(
            (i) => `<div class="mini-row"><span>${esc(i.invoice)}<br><small>jatuh tempo ${tanggal(i.tgltempo)}</small></span><strong>${rupiah(i.total)}</strong></div>`,
          )
          .join('')
      : '<div class="empty">Tidak ada tagihan belum lunas.</div>';
  }

  const info = $('#dash-info');
  if (info) {
    info.innerHTML = `<strong>Info jaringan:</strong> ${esc(d.informasi || 'Jaringan Alinea beroperasi normal. Jika koneksi terasa lambat, restart ONU selama 30 detik lalu hubungi support bila masih berlanjut.')}`;
  }

  renderInvoices(d.tagihan?.items || []);
  renderServices(services);

  const ticketService = $('#ticket-service');
  if (ticketService) {
    ticketService.innerHTML =
      `<option value="NONE">Tidak terkait layanan</option>` +
      services.map((s) => `<option value="${esc(s.nolayanan)}">${esc(s.nolayanan)} — ${esc(s.paket)}</option>`).join('');
  }
}

function renderInvoices(invoices) {
  const box = $('#invoice-list');
  const total = $('#invoice-total');
  if (total) total.textContent = rupiah(dashboardData?.tagihan?.total || 0);
  if (!box) return;
  box.innerHTML = invoices.length
    ? invoices
        .map(
          (i) => `<div class="invoice-item">
            <div>
              <h5>Invoice ${esc(i.invoice)}</h5>
              <p>Layanan ${esc(i.nolayanan)} · terbit ${tanggal(i.tglterbit)} · jatuh tempo ${tanggal(i.tgltempo)}</p>
            </div>
            <div class="item-actions">
              <div class="invoice-amount"><strong>${rupiah(i.total)}</strong><span>belum lunas</span></div>
              <button class="btn btn-primary btn-sm" type="button" data-pay="${esc(i.invoice)}" data-amount="${i.total}">Bayar QRIS</button>
            </div>
          </div>`,
        )
        .join('')
    : '<div class="empty">Tidak ada tagihan belum lunas. Terima kasih sudah membayar tepat waktu.</div>';
}

function renderServices(services) {
  const box = $('#service-list');
  if (!box) return;
  box.innerHTML = services.length
    ? services
        .map(
          (s) => `<div class="service-item">
            <div>
              <h5>${esc(s.paket)}</h5>
              <p>No. layanan ${esc(s.nolayanan)} · ${esc(s.alamat || 'Alamat belum diisi')}</p>
              <p>Isolir berikutnya ${s.tglisolir ? tanggal(s.tglisolir) : '—'}</p>
            </div>
            <div class="item-actions" style="align-items:center">
              <span class="svc-speed">${s.harga ? rupiah(s.harga) + '/bln' : ''}</span>
              ${statusPill(s.online)}
            </div>
          </div>`,
        )
        .join('')
    : '<div class="empty">Belum ada layanan aktif pada akun ini.</div>';
}

async function loadTickets() {
  const box = $('#ticket-list');
  try {
    const data = await api('/api/me/tickets');
    ticketCache = Array.isArray(data.tickets) ? data.tickets : [];
    renderTickets(ticketCache);
  } catch (error) {
    if (error.status === 401) return showLogin();
    if (box) box.innerHTML = `<div class="empty">Gagal memuat tiket: ${esc(error.message)}</div>`;
  }
}

const TICKET_STATUS = { 1: 'Baru', 2: 'Terbuka', 3: 'Dikerjakan', 4: 'Pending', 5: 'Selesai' };
const TICKET_PRIORITY = { 1: 'Rendah', 2: 'Sedang', 3: 'Tinggi', 4: 'Kritis' };

function ticketStatusClass(status) {
  if (Number(status) === 5) return 'status-online';
  if (Number(status) === 4) return 'status-neutral';
  return 'status-online';
}

function renderTickets(tickets) {
  const box = $('#ticket-list');
  if (!box) return;
  box.innerHTML = tickets.length
    ? tickets
        .map(
          (t) => `<button class="ticket-item" type="button" data-ticket="${esc(t.id)}">
            <div>
              <h5>${esc(t.judul)}</h5>
              <p>${esc(t.notiket || '')} · ${tanggal(t.tgldibuat)} · prioritas ${esc(TICKET_PRIORITY[t.prioritas] || t.prioritas || '—')}</p>
            </div>
            <span class="status-pill ${ticketStatusClass(t.status)}">${esc(TICKET_STATUS[t.status] || 'Status ' + t.status)}</span>
          </button>`,
        )
        .join('')
    : '<div class="empty">Belum ada tiket. Klik “Buat tiket” bila ada kendala.</div>';
}

async function openTicket(id) {
  openModal({
    title: 'Memuat tiket…',
    body: '<div class="dash-loading"><span class="spinner"></span> Mengambil detail tiket…</div>',
    actions: [{ label: 'Tutup' }],
  });
  try {
    const data = await api(`/api/me/tickets/${encodeURIComponent(id)}`);
    const t = data.ticket?.tiket || {};
    const progress = Array.isArray(data.ticket?.progress) ? data.ticket.progress : [];
    const replies = Array.isArray(data.ticket?.replys) ? data.ticket.replys : [];
    const body = `
      <div>
        <h4 style="margin-bottom:4px">${esc(t.judul)}</h4>
        <p>${esc(t.notiket || '')} · ${esc(TICKET_STATUS[t.status] || 'Status ' + t.status)} · prioritas ${esc(TICKET_PRIORITY[t.prioritas] || t.prioritas)}</p>
      </div>
      <div>
        <div class="detail-row"><span>Layanan</span><strong>${esc(t.nolayanan || '—')}</strong></div>
        <div class="detail-row"><span>Dibuat</span><strong>${esc(t.tgldibuat || '—')}</strong></div>
        <div class="detail-row"><span>Update terakhir</span><strong>${esc(t.lastupdate || '—')}</strong></div>
        <div class="detail-row"><span>Selesai</span><strong>${esc(t.tglclosed || '—')}</strong></div>
      </div>
      <div><p style="margin-bottom:6px">${esc(t.deskripsi || '')}</p></div>
      ${progress.length ? `<div><h4>Progres</h4><div class="progress-list">${progress.map((p) => `<div class="progress-item"><div>${esc(p.deskripsi)}<br><small>${esc(p.tglprog)} · ${esc(p.pelaksana || '')}</small></div></div>`).join('')}</div></div>` : ''}
      ${replies.length ? `<div><h4>Balasan</h4><div class="progress-list">${replies.map((r) => `<div class="progress-item"><div>${esc(r.deskripsi)}<br><small>${esc(r.replyer)} · ${esc(r.tglreply)}</small></div></div>`).join('')}</div></div>` : ''}
      ${Number(t.status) !== 5 ? `<form id="ticket-reply-form" style="display:grid;gap:8px;margin-top:6px">
        <label>Balas tiket<textarea id="ticket-reply-text" rows="2" maxlength="1500" placeholder="Tulis balasan…" required></textarea></label>
        <button class="btn btn-primary btn-sm" type="submit">Kirim balasan</button>
      </form>` : ''}
    `;
    const actions = [{ label: 'Tutup' }];
    if (Number(t.status) !== 5) {
      actions.unshift({
        label: 'Tutup tiket',
        class: 'btn-ghost',
        onClick: async () => {
          try {
            await api(`/api/me/tickets/${encodeURIComponent(id)}/close`, { method: 'POST' });
            toast('Tiket ditutup.');
            loadTickets();
          } catch (error) {
            toast(error.message, 'error');
          }
        },
      });
    }
    openModal({
      title: 'Detail tiket',
      body,
      actions,
      onOpen: () => {
        $('#ticket-reply-form')?.addEventListener('submit', async (event) => {
          event.preventDefault();
          const text = $('#ticket-reply-text')?.value.trim();
          if (!text) return;
          const btn = event.currentTarget.querySelector('button[type="submit"]');
          setBusy(btn, true, 'Mengirim…');
          try {
            await api(`/api/me/tickets/${encodeURIComponent(id)}/reply`, { method: 'POST', body: JSON.stringify({ deskripsi: text }) });
            toast('Balasan terkirim.');
            closeModal();
            loadTickets();
          } catch (error) {
            toast(error.message, 'error');
            setBusy(btn, false);
          }
        });
      },
    });
  } catch (error) {
    openModal({ title: 'Gagal memuat tiket', body: `<p>${esc(error.message)}</p>`, actions: [{ label: 'Tutup' }] });
  }
}

async function payInvoice(invoice, amount) {
  openModal({
    title: 'Buat pembayaran QRIS',
    body: `<p>Invoice <strong>${esc(invoice)}</strong> sebesar <strong>${rupiah(amount)}</strong> akan dibuatkan kode pembayaran QRIS melalui payment gateway Radius.</p><p class="tiny">Pastikan nominal dan nomor invoice sudah benar sebelum melanjutkan.</p>`,
    actions: [
      { label: 'Batal' },
      {
        label: 'Buat QRIS',
        class: 'btn-primary',
        close: true,
        onClick: () => requestPayment(invoice),
      },
    ],
  });
}

async function requestPayment(invoice) {
  toast('Menyiapkan pembayaran…', 'info');
  try {
    const data = await api(`/api/me/invoices/${encodeURIComponent(invoice)}/pay`, { method: 'POST', body: '{}' });
    showPayment(data.payment);
  } catch (error) {
    toast(error.message, 'error');
    openModal({ title: 'Pembayaran gagal', body: `<p>${esc(error.message)}</p>`, actions: [{ label: 'Tutup' }] });
  }
}

function showPayment(payment) {
  let pollTimer = null;
  let stopped = false;
  let qrHtml = '';
  if (payment.qrString) qrHtml = '<div class="qr-box"><div id="qr-target"></div><span class="tiny" style="color:#334155">Scan dengan aplikasi bank / e-wallet</span></div>';
  else if (payment.paymentUrl) qrHtml = `<p><a class="btn btn-primary btn-sm" href="${esc(payment.paymentUrl)}" target="_blank" rel="noopener">Buka halaman pembayaran</a></p>`;
  const body = `
    ${qrHtml}
    <div>
      <div class="detail-row"><span>Invoice</span><strong>${esc(payment.invoice)}</strong></div>
      <div class="detail-row"><span>Channel</span><strong>${esc(payment.channel || 'QRIS')}</strong></div>
      ${payment.paycode ? `<div class="detail-row"><span>Kode bayar</span><strong class="mono">${esc(payment.paycode)}</strong></div>` : ''}
      ${payment.total ? `<div class="detail-row"><span>Total</span><strong>${rupiah(payment.total)}</strong></div>` : ''}
      ${payment.fee ? `<div class="detail-row"><span>Biaya layanan</span><strong>${rupiah(payment.fee)}</strong></div>` : ''}
      ${payment.expiredAt ? `<div class="detail-row"><span>Berlaku hingga</span><strong>${esc(payment.expiredAt)}</strong></div>` : ''}
      <div class="detail-row"><span>Status</span><strong id="pay-status">Menunggu pembayaran…</strong></div>
    </div>
    <p class="tiny">Status diperbarui otomatis setiap beberapa detik. Jangan tutup halaman ini sampai pembayaran terkonfirmasi.</p>
  `;
  openModal({
    title: 'Pembayaran QRIS',
    body,
    actions: [{ label: 'Tutup' }],
    onOpen: async () => {
      if (payment.qrString && window.QRCode?.toCanvas) {
        try {
          const target = $('#qr-target');
          if (target) {
            const canvas = document.createElement('canvas');
            canvas.setAttribute('role', 'img');
            canvas.setAttribute('aria-label', 'Kode QRIS pembayaran invoice');
            await window.QRCode.toCanvas(canvas, payment.qrString, { width: 420, margin: 1, color: { dark: '#05070d', light: '#ffffff' } });
            canvas.style.width = '210px';
            canvas.style.height = '210px';
            target.append(canvas);
          }
        } catch {
          /* abaikan, kode bayar tetap tampil */
        }
      }
      const statusEl = () => $('#pay-status');
      const tick = async () => {
        if (stopped) return;
        try {
          const data = await api(`/api/me/invoices/${encodeURIComponent(payment.invoice)}/status`);
          const status = String(data.status || '').toUpperCase();
          if (statusEl()) statusEl().textContent = status === 'PAID' ? 'Lunas' : status === 'EXPIRED' ? 'Kedaluwarsa' : 'Menunggu pembayaran…';
          if (status === 'PAID') {
            stopped = true;
            toast('Pembayaran diterima. Terima kasih!');
            loadDashboard({ silent: true });
          } else if (status === 'EXPIRED') {
            stopped = true;
          }
        } catch {
          /* polling diam-diam */
        }
      };
      pollTimer = setInterval(tick, 5000);
      setTimeout(() => { stopped = true; }, 10 * 60 * 1000);
    },
    onClose: () => {
      stopped = true;
      if (pollTimer) clearInterval(pollTimer);
    },
  });
}

async function loadWifi() {
  const box = $('#wifi-list');
  if (box) box.innerHTML = '<div class="dash-loading"><span class="spinner"></span> Memuat perangkat WiFi…</div>';
  try {
    const data = await api('/api/me/wifi');
    wifiLoaded = true;
    const list = Array.isArray(data.wifi) ? data.wifi : [];
    if (!box) return;
    box.innerHTML = list.length
      ? list
          .map((w) => {
            const acs = w.acs;
            if (!acs) {
              return `<div class="wifi-item"><div><h5>${esc(w.paket || 'Layanan')}</h5><p>${esc(w.nolayanan)} · ONU belum terhubung ke ACS</p></div><span class="status-pill status-neutral">Tidak terdeteksi</span></div>`;
            }
            return `<div class="wifi-item">
              <div>
                <h5>${esc(w.paket || 'Layanan')} · ${esc(acs.onu || 'ONU')}</h5>
                <p>${esc(w.nolayanan)} · uptime ${esc(acs.uptime || '—')} · ${esc(acs.device_id || '')}</p>
                <p class="wifi-ssid">2.4G: ${esc(acs.wifi24?.ssid || '—')} ${acs.wifi24 ? `(${acs.wifi24.clients ?? 0} klien)` : ''}${acs.wifi5 ? ` · 5G: ${esc(acs.wifi5.ssid)} (${acs.wifi5.clients ?? 0} klien)` : ''}</p>
              </div>
              ${acs.online ? '<span class="status-pill status-online">Online</span>' : '<span class="status-pill status-offline">Offline</span>'}
            </div>`;
          })
          .join('')
      : '<div class="empty">Belum ada perangkat WiFi yang terhubung ke ACS.</div>';
  } catch (error) {
    if (error.status === 401) return showLogin();
    if (box) box.innerHTML = `<div class="empty">Gagal memuat WiFi: ${esc(error.message)}</div>`;
  }
}

loginForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const btn = $('#login-submit');
  if (loginError) {
    loginError.textContent = '';
    loginError.classList.remove('is-error');
  }
  const phone = $('#login-phone')?.value.trim() || '';
  const password = $('#login-password')?.value || '';
  if (!/^(\+?62|0)8\d{8,12}$/.test(phone.replace(/[\s-]/g, ''))) {
    if (loginError) {
      loginError.textContent = 'Masukkan nomor WhatsApp yang valid (contoh: 08123456789).';
      loginError.classList.add('is-error');
    }
    return;
  }
  setBusy(btn, true, 'Menghubungkan…');
  try {
    await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone, password }) });
    toast('Login berhasil. Selamat datang!');
    await loadDashboard();
  } catch (error) {
    if (loginError) {
      loginError.textContent = error.message;
      loginError.classList.add('is-error');
    }
    toast(error.message, 'error');
  } finally {
    setBusy(btn, false);
  }
});

$('#btn-logout')?.addEventListener('click', async () => {
  try {
    await api('/api/auth/logout', { method: 'POST', body: '{}' });
  } catch {
    /* tetap keluar di sisi UI */
  }
  dashboardData = null;
  wifiLoaded = false;
  ticketCache = [];
  showLogin();
  toast('Anda telah keluar.', 'info');
});

$('#btn-refresh')?.addEventListener('click', () => loadDashboard());

$$('.dash-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    const panel = tab.dataset.panel;
    $$('.dash-tab').forEach((t) => {
      t.classList.toggle('is-active', t === tab);
      t.setAttribute('aria-selected', String(t === tab));
    });
    $$('.dash-panel').forEach((p) => p.classList.toggle('is-active', p.id === `panel-${panel}`));
    if (panel === 'wifi' && !wifiLoaded) loadWifi();
  });
});
wireTabKeys($$('.dash-tab'));

document.addEventListener('click', (event) => {
  const goto = event.target.closest('[data-goto-panel]');
  if (goto) {
    const panel = goto.dataset.gotoPanel;
    const tab = $(`.dash-tab[data-panel="${panel}"]`);
    tab?.click();
    event.preventDefault();
  }
  const pay = event.target.closest('[data-pay]');
  if (pay) {
    payInvoice(pay.dataset.pay, Number(pay.dataset.amount));
    return;
  }
  const ticket = event.target.closest('[data-ticket]');
  if (ticket) openTicket(ticket.dataset.ticket);
});

$('#btn-new-ticket')?.addEventListener('click', () => {
  const form = $('#ticket-form');
  if (!form) return;
  form.classList.toggle('is-hidden');
  if (!form.classList.contains('is-hidden')) {
    const msg = $('#ticket-msg');
    if (msg) {
      msg.textContent = '';
      msg.classList.remove('is-error');
    }
    $('#ticket-title')?.focus();
    form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
});
$('#btn-cancel-ticket')?.addEventListener('click', () => $('#ticket-form')?.classList.add('is-hidden'));

$('#ticket-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const btn = form.querySelector('button[type="submit"]');
  const msg = $('#ticket-msg');
  const first = dashboardData?.layanans?.[0];
  const payload = {
    nolayanan: $('#ticket-service')?.value || 'NONE',
    prioritas: Number($('#ticket-priority')?.value || 2),
    judul: $('#ticket-title')?.value.trim(),
    deskripsi: $('#ticket-desc')?.value.trim(),
    phone: dashboardData?.pelanggan?.phone || '',
    alamat: first?.alamat || '',
  };
  setBusy(btn, true, 'Mengirim…');
  if (msg) {
    msg.textContent = '';
    msg.classList.remove('is-error');
  }
  try {
    const data = await api('/api/me/tickets', { method: 'POST', body: JSON.stringify(payload) });
    toast(data.message || 'Tiket berhasil dibuat.');
    if (msg) {
      msg.textContent = '';
      msg.classList.remove('is-error');
    }
    form.reset();
    form.classList.add('is-hidden');
    await loadTickets();
    if (data.ticket?.id) openTicket(data.ticket.id);
  } catch (error) {
    if (msg) {
      msg.textContent = error.message;
      msg.classList.add('is-error');
    }
    toast(error.message, 'error');
  } finally {
    setBusy(btn, false);
  }
});

/* ------------------------------------------------------------------ */
/* Looking Glass (data publik dari monitoring NOC / Grafana)          */
/* ------------------------------------------------------------------ */
const lgPanel = $('#lg-panel');
const lgRefresh = $('#lg-refresh');
let lgTimer = null;

function lgDecimal(value, digits = 1) {
  if (!Number.isFinite(value)) return '—';
  return value.toFixed(digits).replace('.', ',');
}

function lgMs(value) {
  if (!Number.isFinite(value)) return '—';
  if (value >= 100) return `${lgDecimal(value, 0)} ms`;
  return `${lgDecimal(value, 1)} ms`;
}

function lgPercent(value) {
  if (!Number.isFinite(value)) return '—';
  return `${lgDecimal(value, 2)}%`;
}

function lgState(online) {
  if (online === null || online === undefined) return { cls: 'neutral', label: 'Tanpa data' };
  return online ? { cls: 'online', label: 'Online' } : { cls: 'offline', label: 'Gangguan' };
}

function lgSparkline(item) {
  const points = (Array.isArray(item.history) ? item.history : [])
    .filter((point) => Array.isArray(point) && Number.isFinite(point[1]));
  if (points.length < 2) return '<span class="lg-spark-empty">mengumpulkan data…</span>';

  const width = 96;
  const height = 28;
  const pad = 3;
  const values = points.map((point) => point[1]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(max - min, 0.8);
  const x = (index) => pad + (index * (width - pad * 2)) / (points.length - 1);
  const y = (value) => height - pad - ((value - min) / range) * (height - pad * 2);
  const line = points
    .map((point, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)} ${y(point[1]).toFixed(1)}`)
    .join(' ');
  const area = `${line} L${(width - pad).toFixed(1)} ${height - pad} L${pad} ${height - pad} Z`;
  const last = points[points.length - 1];
  const label = `Tren latensi 1 jam: ${lgDecimal(min, 0)} sampai ${lgDecimal(max, 0)} ms`;

  return `<svg class="lg-spark" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(label)}">
    <title>${esc(label)}</title>
    <path class="lg-spark-area" d="${area}"/>
    <path class="lg-spark-line" d="${line}"/>
    <circle class="lg-spark-dot" cx="${x(points.length - 1).toFixed(1)}" cy="${y(last[1]).toFixed(1)}" r="1.9"/>
  </svg>`;
}

function lgRow(item, fallbackRole) {
  const state = lgState(item.online);
  const chart = Array.isArray(item.history)
    ? `<div class="lg-chart is-${state.cls}">${lgSparkline(item)}</div>`
    : '';
  return `<div class="lg-row${chart ? ' has-chart' : ''}">
    <div class="lg-name"><span class="lg-dot ${state.cls}"></span><div><strong>${esc(item.name)}</strong><span>${esc(item.role || fallbackRole)}</span></div></div>
    <div class="lg-metric"><span>Latensi</span><strong>${lgMs(item.latencyMs)}</strong></div>
    <div class="lg-metric"><span>24 jam</span><strong>${lgPercent(item.availability24h)}</strong></div>
    ${chart}
    <div class="lg-state ${state.cls}">${state.label}</div>
  </div>`;
}

function renderLookingGlass(data) {
  const summary = data?.summary || {};
  const nodes = Array.isArray(data?.nodes) ? data.nodes : [];
  const internet = Array.isArray(data?.internet) ? data.internet : [];
  const available = Boolean(data?.available);
  const status = available ? (summary.status === 'degraded' ? 'degraded' : 'normal') : 'unavailable';

  const statusText = $('#lg-status-text');
  const updated = $('#lg-updated');
  const dot = $('#lg-dot');
  if (statusText) {
    statusText.textContent = status === 'normal'
      ? 'Semua sistem normal'
      : status === 'degraded'
        ? 'Gangguan terdeteksi pada sebagian jaringan'
        : 'Data monitoring belum tersedia';
  }
  if (dot) {
    dot.classList.toggle('is-warn', status === 'degraded');
    dot.classList.toggle('is-off', status === 'unavailable');
  }
  if (updated) {
    const time = data?.updatedAt ? new Date(data.updatedAt) : null;
    const clock = time && !Number.isNaN(time.getTime())
      ? new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Jakarta' }).format(time)
      : null;
    updated.textContent = clock
      ? `Diperbarui ${clock} WIB${data?.stale ? ' · data terakhir' : ''}`
      : 'Data monitoring belum tersedia';
  }

  const nodesEl = $('#lg-nodes');
  if (nodesEl) {
    nodesEl.textContent = available && summary.nodesTotal
      ? `${angka(summary.nodesUp)} / ${angka(summary.nodesTotal)}`
      : '—';
  }
  const latencyEl = $('#lg-latency');
  if (latencyEl) latencyEl.textContent = lgMs(summary.latencyMs);
  const availabilityEl = $('#lg-availability');
  if (availabilityEl) availabilityEl.textContent = lgPercent(summary.availability24h);
  const throughputEl = $('#lg-throughput');
  if (throughputEl) {
    const throughput = summary.throughput || {};
    throughputEl.textContent = Number.isFinite(throughput.inMbps) && Number.isFinite(throughput.outMbps)
      ? `${angka(Math.round(throughput.inMbps))} / ${angka(Math.round(throughput.outMbps))}`
      : '—';
  }
  const throughputNote = $('#lg-throughput-note');
  if (throughputNote) {
    throughputNote.textContent = Number.isFinite(summary?.throughput?.inMbps)
      ? 'Mbps unduh / unggah'
      : 'unduh / unggah';
  }

  const nodesList = $('#lg-nodes-list');
  if (nodesList) {
    nodesList.innerHTML = nodes.length
      ? nodes.map((node) => lgRow(node, 'Perangkat jaringan')).join('')
      : `<div class="lg-row is-loading"><span class="lg-name">${esc(data?.message || 'Data perangkat belum tersedia.')}</span></div>`;
  }
  const internetList = $('#lg-internet-list');
  if (internetList) {
    internetList.innerHTML = internet.length
      ? internet.map((target) => lgRow(target, 'Titik uji publik')).join('')
      : `<div class="lg-row is-loading"><span class="lg-name">Data titik uji belum tersedia.</span></div>`;
  }

  const grafana = $('#lg-grafana');
  if (grafana && /^https:\/\//i.test(String(data?.source?.url || ''))) {
    grafana.href = data.source.url;
  }

  lgPanel?.setAttribute('aria-busy', 'false');
}

async function loadLookingGlass() {
  if (!lgPanel) return;
  lgPanel.setAttribute('aria-busy', 'true');
  if (lgRefresh) lgRefresh.disabled = true;
  try {
    const data = await api('/api/looking-glass');
    renderLookingGlass(data);
  } catch (error) {
    renderLookingGlass({ available: false, message: error.message });
  } finally {
    if (lgRefresh) lgRefresh.disabled = false;
  }
}

lgRefresh?.addEventListener('click', () => {
  loadLookingGlass();
  if (lgTimer) clearInterval(lgTimer);
  lgTimer = setInterval(() => {
    if (!document.hidden) loadLookingGlass();
  }, 60_000);
});

/* ------------------------------------------------------------------ */
/* Kontak                                                             */
/* ------------------------------------------------------------------ */
async function loadPublicConfig() {
  try {
    const data = await api('/api/config');
    const wa = $('#contact-wa');
    if (wa && data.adminWhatsapp) {
      const text = encodeURIComponent('Halo Alinea Network, saya ingin bertanya tentang layanan internet.');
      wa.href = `https://wa.me/${data.adminWhatsapp}?text=${text}`;
      wa.textContent = `Chat admin · +${data.adminWhatsapp}`;
    }
  } catch {
    /* biarkan tautan default */
  }
}

$('#contact-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const btn = form.querySelector('button[type="submit"]');
  const msg = $('#contact-msg');
  const payload = {
    name: $('#contact-name')?.value.trim(),
    phone: $('#contact-phone')?.value.trim(),
    topic: $('#contact-topic')?.value,
    message: $('#contact-message')?.value.trim(),
  };
  setBusy(btn, true, 'Mengirim…');
  if (msg) {
    msg.textContent = '';
    msg.classList.remove('is-error');
  }
  try {
    const data = await api('/api/leads', { method: 'POST', body: JSON.stringify(payload) });
    toast(data.message || 'Pesan terkirim.');
    if (msg) {
      msg.textContent = data.message || 'Pesan terkirim.';
      msg.classList.remove('is-error');
    }
    form.reset();
  } catch (error) {
    if (msg) {
      msg.textContent = error.message;
      msg.classList.add('is-error');
    }
    toast(error.message, 'error');
  } finally {
    setBusy(btn, false);
  }
});

/* ------------------------------------------------------------------ */
/* Boot                                                               */
/* ------------------------------------------------------------------ */
(async function boot() {
  checkNetworkStatus();
  loadCoverageMap();
  loadPublicConfig();
  loadLookingGlass();
  lgTimer = setInterval(() => {
    if (!document.hidden) loadLookingGlass();
  }, 60_000);
  const hasSession = await loadDashboard({ silent: true }).catch(() => false);
  if (!hasSession) showLogin();
})();
