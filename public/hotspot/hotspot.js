/* =========================================================
   Alinea Network — Hotspot portal
   Vanilla ES2022, tanpa dependensi.
   ========================================================= */
(() => {
  'use strict';

  /* ---------------- util ---------------- */
  const qs = (selector, root = document) => root.querySelector(selector);
  const qsa = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const clean = (value) => String(value == null ? '' : value).trim();
  const pick = (first, second) => clean(first) || clean(second);

  const esc = (value) =>
    String(value == null ? '' : value)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');

  const rupiah = (value) =>
    new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(Number(value) || 0);

  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const DEFAULT_WA = 'https://wa.me/6282249337310';
  const PREVIEW_MESSAGE =
    'Halaman ini sedang dalam mode pratinjau. Buka lewat jaringan hotspot untuk terhubung.';

  function waHref(value) {
    const raw = clean(value);
    if (!raw) return DEFAULT_WA;
    if (/^https?:\/\//i.test(raw)) return raw;
    const digits = raw.replace(/[^\d]/g, '');
    return digits.length >= 8 ? 'https://wa.me/' + digits : DEFAULT_WA;
  }

  function safeUrl(value) {
    const raw = clean(value);
    if (!raw) return '';
    try {
      const url = new URL(raw, window.location.href);
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
    } catch (err) {
      return '';
    }
    return '';
  }

  function readableRouterError(raw) {
    const text = clean(raw);
    if (!text) return '';
    const lower = text.toLowerCase();
    if (/invalid (username|password|user)|wrong (username|password)|login failed/.test(lower)) {
      return 'Kode voucher atau password salah. Periksa kembali lalu coba lagi.';
    }
    if (/expired|kadaluarsa|kedaluwarsa/.test(lower)) {
      return 'Voucher sudah kedaluwarsa. Silakan beli voucher baru.';
    }
    if (/already|sudah dipakai|sudah digunakan|used/.test(lower)) {
      return 'Voucher ini sudah pernah dipakai. Minta bantuan admin bila ini keliru.';
    }
    if (/not found|unknown|tidak ditemukan|tidak terdaftar/.test(lower)) {
      return 'Kode voucher tidak dikenali. Periksa penulisan kode atau hubungi admin.';
    }
    if (/limit|quota|kuota|device|perangkat/.test(lower)) {
      return 'Voucher tidak dapat dipakai saat ini karena batas penggunaan. Hubungi admin untuk bantuan.';
    }
    return text;
  }

  /* ---------------- MD5 (public-domain style, no dependency) ---------------- */
  const MD5_SHIFTS = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];

  const MD5_CONSTANTS = (() => {
    const table = new Array(64);
    for (let i = 0; i < 64; i += 1) {
      table[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
    }
    return table;
  })();

  function rotateLeft(value, shift) {
    return ((value << shift) | (value >>> (32 - shift))) | 0;
  }

  function wordToHexLE(word) {
    let out = '';
    for (let i = 0; i < 4; i += 1) {
      out += ((word >>> (i * 8)) & 0xff).toString(16).padStart(2, '0');
    }
    return out;
  }

  function md5Hex(input) {
    const bytes = new TextEncoder().encode(String(input));
    const length = bytes.length;
    const words = [];

    for (let i = 0; i < length; i += 1) {
      words[i >> 2] = (words[i >> 2] || 0) | (bytes[i] << ((i % 4) * 8));
    }
    words[length >> 2] = (words[length >> 2] || 0) | (0x80 << ((length % 4) * 8));

    const bitLength = length * 8;
    const totalWords = (((length + 8) >> 6) + 1) * 16;
    while (words.length < totalWords) words.push(0);
    words[totalWords - 2] = bitLength >>> 0;
    words[totalWords - 1] = Math.floor(bitLength / 4294967296) >>> 0;

    let a = 0x67452301;
    let b = 0xefcdab89;
    let c = 0x98badcfe;
    let d = 0x10325476;

    for (let offset = 0; offset < words.length; offset += 16) {
      const block = words.slice(offset, offset + 16);
      let aa = a;
      let bb = b;
      let cc = c;
      let dd = d;

      for (let i = 0; i < 64; i += 1) {
        let f;
        let g;
        if (i < 16) {
          f = (bb & cc) | (~bb & dd);
          g = i;
        } else if (i < 32) {
          f = (dd & bb) | (~dd & cc);
          g = (5 * i + 1) % 16;
        } else if (i < 48) {
          f = bb ^ cc ^ dd;
          g = (3 * i + 5) % 16;
        } else {
          f = cc ^ (bb | ~dd);
          g = (7 * i) % 16;
        }
        f = (f + aa + MD5_CONSTANTS[i] + block[g]) | 0;
        aa = dd;
        dd = cc;
        cc = bb;
        bb = (bb + rotateLeft(f, MD5_SHIFTS[i])) | 0;
      }

      a = (a + aa) | 0;
      b = (b + bb) | 0;
      c = (c + cc) | 0;
      d = (d + dd) | 0;
    }

    return wordToHexLE(a) + wordToHexLE(b) + wordToHexLE(c) + wordToHexLE(d);
  }

  /* ---------------- hotspot params ---------------- */
  const params = new URLSearchParams(window.location.search);
  const injected =
    window.__HOTSPOT_MIKROTIK__ && typeof window.__HOTSPOT_MIKROTIK__ === 'object'
      ? window.__HOTSPOT_MIKROTIK__
      : {};

  const hotspot = {
    linkLoginOnly: pick(injected.linkLoginOnly, params.get('link-login-only')),
    linkOrig: pick(injected.linkOrig, params.get('link-orig')),
    mac: pick(injected.mac, params.get('mac')),
    ip: pick(injected.ip, params.get('ip')),
    chapId: pick(injected.chapId, params.get('chap-id')),
    chapChallenge: pick(injected.chapChallenge, params.get('chap-challenge')),
    error: pick(injected.error, params.get('error')),
  };

  /* ---------------- elements ---------------- */
  const ui = {
    year: qs('#year'),
    preview: qs('#preview-note'),

    form: qs('#login-form'),
    code: qs('#voucher-code'),
    password: qs('#voucher-password'),
    passwordHidden: qs('#f-password'),
    dst: qs('#f-dst'),
    popup: qs('#f-popup'),
    pwField: qs('#pw-field'),
    pwToggle: qs('#pw-toggle'),
    pwToggleLabel: qs('#pw-toggle-label'),
    pwEye: qs('#pw-eye'),
    loginAlert: qs('#login-alert'),
    loginBtn: qs('#login-submit'),
    buyBtn: qs('#btn-buy'),

    grid: qs('#package-grid'),
    configError: qs('#packages-error'),
    configErrorText: qs('#packages-error-text'),
    retryConfig: qs('#btn-retry-config'),

    dialog: qs('#order-dialog'),
    dialogTitle: qs('#order-dialog-title'),
    dialogKicker: qs('#dialog-kicker'),
    views: qsa('.order-view'),

    coName: qs('#co-name'),
    coMeta: qs('#co-meta'),
    coAmount: qs('#co-amount'),
    buyerName: qs('#buyer-name'),
    buyerPhone: qs('#buyer-phone'),
    checkoutAlert: qs('#checkout-alert'),
    payBtn: qs('#btn-pay'),

    payStatus: qs('#pay-status'),
    qrFrame: qs('#pay-qr-frame'),
    qrImg: qs('#pay-qr-img'),
    qrLoading: qs('#pay-qr-loading'),
    qrFallback: qs('#pay-qr-fallback'),
    payNote: qs('#pay-note'),
    payLink: qs('#pay-link'),
    downloadQr: qs('#btn-download-qr'),
    payId: qs('#pay-id'),
    payPackage: qs('#pay-package'),
    payAmount: qs('#pay-amount'),
    payCountdown: qs('#pay-countdown'),
    payHint: qs('#pay-hint'),
    payNet: qs('#pay-net'),
    changePackage: qs('#btn-change-package'),

    sucTitle: qs('#suc-title'),
    sucSub: qs('#suc-sub'),
    sucCodeWrap: qs('#suc-code-wrap'),
    sucCode: qs('#suc-code'),
    sucCodeLabel: qs('#suc-code-label'),
    sucCodeList: qs('#suc-code-list'),
    sucStock: qs('#suc-stock'),
    sucSummary: qs('#suc-summary'),
    sucNote: qs('#suc-note'),
    copyInline: qs('#btn-copy-inline'),
    copyCode: qs('#btn-copy-code'),
    loginNow: qs('#btn-login-now'),

    failTitle: qs('#fail-title'),
    failText: qs('#fail-text'),
    retry: qs('#btn-retry'),

    resume: qs('#btn-resume-order'),
    resumeNote: qs('#resume-note'),

    toastWrap: qs('#toast-wrap'),
  };

  const state = {
    config: null,
    packages: [],
    selected: null,
    order: null,
    lastFocus: null,
    pollActive: false,
    pollBusy: false,
    pollTimer: null,
    pollDelay: 4000,
    countdownTimer: null,
    eyeOn: false,
    submitting: false,
  };

  const RESUME_KEY = 'alinea_hotspot_order_v1';

  function saveOrderRef(order) {
    try {
      if (!order || !order.id) return;
      window.localStorage.setItem(RESUME_KEY, JSON.stringify({ id: String(order.id), at: Date.now() }));
    } catch (error) {
      /* penyimpanan tidak tersedia */
    }
  }

  function readOrderRef() {
    try {
      const raw = window.localStorage.getItem(RESUME_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || !/^HS-[A-Za-z0-9-]{4,64}$/.test(String(data.id || ''))) return null;
      if (Date.now() - Number(data.at || 0) > 3 * 60 * 60 * 1000) {
        clearOrderRef();
        return null;
      }
      return data;
    } catch (error) {
      return null;
    }
  }

  function clearOrderRef() {
    try {
      window.localStorage.removeItem(RESUME_KEY);
    } catch (error) {
      /* abaikan */
    }
  }

  const VIEW_META = {
    checkout: { kicker: 'Checkout', title: 'Konfirmasi pesanan' },
    payment: { kicker: 'Pembayaran', title: 'Selesaikan pembayaran' },
    success: { kicker: 'Selesai', title: 'Voucher Anda' },
    failed: { kicker: 'Tidak selesai', title: 'Pembayaran tidak selesai' },
  };

  const SKELETON_MARKUP = [
    '<article class="pkg-card is-skeleton" aria-hidden="true"><span class="sk sk-sm"></span><span class="sk sk-lg"></span><span class="sk sk-line"></span><span class="sk sk-line"></span><span class="sk sk-btn"></span></article>',
    '<article class="pkg-card is-skeleton" aria-hidden="true"><span class="sk sk-sm"></span><span class="sk sk-lg"></span><span class="sk sk-line"></span><span class="sk sk-line"></span><span class="sk sk-btn"></span></article>',
    '<article class="pkg-card is-skeleton" aria-hidden="true"><span class="sk sk-sm"></span><span class="sk sk-lg"></span><span class="sk sk-line"></span><span class="sk sk-line"></span><span class="sk sk-btn"></span></article>',
  ].join('');

  /* ---------------- small UI helpers ---------------- */
  function toast(message, type, duration) {
    if (!ui.toastWrap) return;
    const node = document.createElement('div');
    node.className = 'toast' + (type === 'error' ? ' is-error' : type === 'info' ? ' is-info' : '');
    node.textContent = message;
    ui.toastWrap.append(node);
    window.setTimeout(() => {
      node.classList.add('is-leaving');
      window.setTimeout(() => node.remove(), 280);
    }, duration || 4200);
  }

  function setButtonBusy(button, busy, label) {
    if (!button) return;
    if (busy) {
      button.dataset.originalHtml = button.innerHTML;
      button.disabled = true;
      button.textContent = label || 'Memproses…';
    } else if (button.dataset.originalHtml) {
      button.innerHTML = button.dataset.originalHtml;
      delete button.dataset.originalHtml;
      button.disabled = false;
    }
  }

  function showAlert(node, message, variant) {
    if (!node) return;
    node.textContent = message;
    node.className = 'form-alert' + (variant ? ' ' + variant : '');
    node.hidden = false;
  }

  function hideAlert(node) {
    if (!node) return;
    node.hidden = true;
    node.textContent = '';
  }

  function applyWhatsapp(value) {
    const href = waHref(value);
    qsa('[data-wa]').forEach((link) => {
      link.setAttribute('href', href);
    });
  }

  function scrollToPackages() {
    const section = qs('#paket');
    if (!section) return;
    section.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    window.setTimeout(() => {
      const first = qs('.pkg-card [data-buy]:not(:disabled)');
      if (first) first.focus({ preventScroll: true });
    }, reducedMotion() ? 0 : 620);
  }

  /* ---------------- hotspot form ---------------- */
  function setPasswordVisible(show) {
    if (!ui.pwField) return;
    ui.pwField.hidden = !show;
    ui.pwToggle?.setAttribute('aria-expanded', String(show));
    if (ui.pwToggleLabel) {
      ui.pwToggleLabel.textContent = show ? 'Pakai kode sebagai password' : 'Pakai password berbeda';
    }
    if (show) {
      window.setTimeout(() => ui.password?.focus(), 30);
    } else if (ui.password) {
      ui.password.value = '';
      setEye(false);
    }
  }

  function setEye(on) {
    state.eyeOn = Boolean(on);
    if (!ui.password || !ui.pwEye) return;
    ui.password.type = state.eyeOn ? 'text' : 'password';
    ui.pwEye.setAttribute('aria-pressed', String(state.eyeOn));
    ui.pwEye.setAttribute('aria-label', state.eyeOn ? 'Sembunyikan password' : 'Tampilkan password');
    ui.pwEye.innerHTML =
      '<svg aria-hidden="true"><use href="#' + (state.eyeOn ? 'i-eye-off' : 'i-eye') + '"></use></svg>';
  }

  function wireLoginForm() {
    if (!ui.form) return;

    if (ui.dst) ui.dst.value = hotspot.linkOrig;
    if (hotspot.linkLoginOnly) ui.form.setAttribute('action', hotspot.linkLoginOnly);

    if (!hotspot.linkLoginOnly && ui.preview) ui.preview.hidden = false;

    if (hotspot.error) {
      showLoginAlert(readableRouterError(hotspot.error), '');
    }

    ui.pwToggle?.addEventListener('click', () => {
      setPasswordVisible(ui.pwField.hidden);
    });

    ui.pwEye?.addEventListener('click', () => setEye(!state.eyeOn));

    ui.code?.addEventListener('input', () => {
      if (ui.loginAlert && !ui.loginAlert.hidden && ui.loginAlert.classList.contains('is-info')) {
        hideAlert(ui.loginAlert);
      }
    });

    ui.form.addEventListener('submit', (event) => {
      if (state.submitting) {
        event.preventDefault();
        return;
      }

      const code = clean(ui.code?.value).toUpperCase();
      if (!code) {
        event.preventDefault();
        showLoginAlert('Masukkan kode voucher terlebih dahulu.', '');
        ui.code?.focus();
        return;
      }

      if (!hotspot.linkLoginOnly) {
        event.preventDefault();
        showLoginAlert(PREVIEW_MESSAGE, 'is-info');
        ui.code?.focus();
        return;
      }

      if (ui.code) ui.code.value = code;

      let password = ui.pwField && !ui.pwField.hidden ? clean(ui.password?.value) : code;
      if (!password) password = code;

      if (hotspot.chapId && hotspot.chapChallenge) {
        password = md5Hex(hotspot.chapId + password + hotspot.chapChallenge);
      }

      if (ui.passwordHidden) ui.passwordHidden.value = password;
      if (ui.dst) ui.dst.value = hotspot.linkOrig;
      if (ui.popup) ui.popup.value = 'true';
      ui.form.setAttribute('action', hotspot.linkLoginOnly);
      ui.form.setAttribute('method', 'post');

      state.submitting = true;
      if (ui.loginBtn) {
        ui.loginBtn.disabled = true;
        ui.loginBtn.textContent = 'Menghubungkan…';
      }
    });
  }

  function showLoginAlert(message, variant) {
    showAlert(ui.loginAlert, message, variant);
  }

  /* ---------------- config & packages ---------------- */
  function friendlyMessage(error) {
    if (!error) return 'Terjadi kesalahan. Coba lagi.';
    const message = clean(error.message);
    if (!message || /failed to fetch|networkerror|load failed|network request/i.test(message)) {
      return 'Tidak dapat menghubungi server. Periksa koneksi internet Anda lalu coba lagi.';
    }
    return message;
  }

  async function api(path, options) {
    const opts = Object.assign({ credentials: 'same-origin', cache: 'no-store' }, options || {});
    opts.headers = Object.assign(
      { Accept: 'application/json' },
      opts.body ? { 'Content-Type': 'application/json' } : {},
      (options && options.headers) || {},
    );

    let response;
    try {
      response = await fetch(path, opts);
    } catch (error) {
      const wrapped = new Error('Tidak dapat menghubungi server. Periksa koneksi internet Anda lalu coba lagi.');
      wrapped.cause = error;
      throw wrapped;
    }

    let data = null;
    try {
      data = await response.json();
    } catch (error) {
      data = null;
    }

    if (!response.ok || (data && data.ok === false)) {
      let message = data && data.message ? String(data.message) : '';
      if (!message) {
        if (response.status === 429) {
          message = 'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.';
        } else if (response.status === 503) {
          message = 'Layanan pembayaran sedang tidak tersedia. Coba beberapa saat lagi.';
        } else if (response.status === 404) {
          message = 'Data pesanan tidak ditemukan.';
        } else {
          message = 'Permintaan gagal (' + response.status + '). Coba lagi.';
        }
      }
      const error = new Error(message);
      error.status = response.status;
      error.data = data;
      throw error;
    }

    return data || {};
  }

  function sanitizePackages(list) {
    if (!Array.isArray(list)) return [];
    return list.filter((pkg) => pkg && pkg.id !== undefined && pkg.id !== null && pkg.id !== '');
  }

  function stockInfo(pkg) {
    const raw = pkg.stock;
    if (raw === null || raw === undefined || raw === '') {
      return { label: 'Stok tersedia', variant: 'ok', soldOut: false };
    }
    if (typeof raw === 'boolean') {
      return raw
        ? { label: 'Stok tersedia', variant: 'ok', soldOut: false }
        : { label: 'Stok habis', variant: 'out', soldOut: true };
    }
    const count = Number(raw);
    if (!Number.isFinite(count)) {
      return { label: 'Stok tersedia', variant: 'ok', soldOut: false };
    }
    if (count <= 0) return { label: 'Stok habis', variant: 'out', soldOut: true };
    if (count <= 5) return { label: 'Stok terbatas ' + count, variant: 'low', soldOut: false };
    return { label: 'Stok tersedia', variant: 'ok', soldOut: false };
  }

  function renderPackages() {
    if (!ui.grid) return;
    ui.grid.innerHTML = '';

    const fragment = document.createDocumentFragment();
    for (const pkg of state.packages) {
      const stock = stockInfo(pkg);
      const name = clean(pkg.name) || 'Paket hotspot';
      const duration = clean(pkg.duration) || '—';
      const quota = clean(pkg.quota) || '—';
      const description = clean(pkg.description) || 'Akses internet hotspot Alinea Network.';
      const price = Number(pkg.price) || 0;
      const quantity = Math.max(1, Math.floor(Number(pkg.quantity) || 1));
      const unitPrice = Number(pkg.unitPrice) || Math.round(price / quantity);

      const card = document.createElement('article');
      card.className =
        'pkg-card' + (pkg.popular ? ' is-popular' : '') + (stock.soldOut ? ' is-soldout' : '');
      card.innerHTML =
        '<div class="pkg-top">' +
        '<span class="pkg-name">' + esc(name) + '</span>' +
        (pkg.popular ? '<span class="pop-badge">Populer</span>' : '') +
        '</div>' +
        '<div class="pkg-price">' + esc(rupiah(price)) + '</div>' +
        '<ul class="pkg-specs">' +
        '<li><span>Durasi</span><strong>' + esc(duration) + '</strong></li>' +
        '<li><span>Kuota</span><strong>' + esc(quota) + '</strong></li>' +
        (quantity > 1
          ? '<li><span>Isi</span><strong>' + esc(quantity + ' kode') + '</strong></li>'
          : '') +
        '</ul>' +
        (quantity > 1
          ? '<p class="pkg-unit">' + esc(rupiah(unitPrice) + ' / voucher') + '</p>'
          : '') +
        '<p class="pkg-desc">' + esc(description) + '</p>' +
        '<div class="pkg-foot">' +
        '<span class="stock stock-' + stock.variant + '"><span class="stock-dot"></span>' + esc(stock.label) + '</span>' +
        '<button class="btn btn-primary btn-sm" type="button" data-buy="' + esc(pkg.id) + '"' +
        (stock.soldOut ? ' disabled' : '') + '>' + (stock.soldOut ? 'Stok habis' : 'Pilih paket') + '</button>' +
        '</div>';
      fragment.append(card);
    }
    ui.grid.append(fragment);
    ui.grid.setAttribute('aria-busy', 'false');
  }

  function showConfigError(error) {
    if (ui.grid) {
      ui.grid.hidden = true;
      ui.grid.setAttribute('aria-busy', 'false');
    }
    if (ui.configErrorText) {
      ui.configErrorText.textContent =
        friendlyMessage(error) + ' Hubungi admin melalui WhatsApp bila masalah berlanjut.';
    }
    if (ui.configError) ui.configError.hidden = false;
  }

  async function loadConfig() {
    if (ui.grid) {
      ui.grid.hidden = false;
      ui.grid.innerHTML = SKELETON_MARKUP;
      ui.grid.setAttribute('aria-busy', 'true');
    }
    if (ui.configError) ui.configError.hidden = true;

    try {
      const data = await api('/api/hotspot/config');
      state.config = data;
      applyWhatsapp(data.brand && data.brand.whatsapp);

      const packages = sanitizePackages(data.packages);
      if (!packages.length) {
        throw new Error('Belum ada paket tersedia saat ini. Coba lagi nanti.');
      }
      state.packages = packages;
      renderPackages();
    } catch (error) {
      showConfigError(error);
    }
  }

  /* ---------------- dialog ---------------- */
  function setView(name, titleOverride) {
    const meta = VIEW_META[name] || VIEW_META.checkout;
    for (const view of ui.views) {
      view.hidden = view.id !== 'view-' + name;
    }
    if (ui.dialogKicker) ui.dialogKicker.textContent = meta.kicker;
    if (ui.dialogTitle) ui.dialogTitle.textContent = titleOverride || meta.title;
  }

  function openDialog() {
    if (!ui.dialog) return;
    state.lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.classList.add('has-dialog');
    if (typeof ui.dialog.showModal === 'function') {
      if (!ui.dialog.open) ui.dialog.showModal();
    } else {
      ui.dialog.setAttribute('open', '');
    }
    window.requestAnimationFrame(() => {
      ui.dialogTitle?.focus();
    });
  }

  function closeDialog() {
    if (!ui.dialog || !ui.dialog.open) return;
    if (typeof ui.dialog.close === 'function') ui.dialog.close();
    else ui.dialog.removeAttribute('open');
  }

  function openCheckout(pkg, trigger) {
    if (!pkg) return;
    state.selected = pkg;
    state.order = null;
    hideAlert(ui.checkoutAlert);
    setButtonBusy(ui.payBtn, false);

    if (ui.coName) ui.coName.textContent = clean(pkg.name) || 'Paket hotspot';
    if (ui.coMeta) {
      ui.coMeta.textContent =
        [clean(pkg.duration), clean(pkg.quota)].filter(Boolean).join(' · ') || 'Akses hotspot';
    }
    if (ui.coAmount) ui.coAmount.textContent = rupiah(pkg.price);

    setView('checkout');
    openDialog();
    if (trigger instanceof HTMLElement) state.lastFocus = trigger;
  }

  async function createOrder() {
    const pkg = state.selected;
    if (!pkg) return;

    hideAlert(ui.checkoutAlert);
    setButtonBusy(ui.payBtn, true, 'Membuat pesanan…');

    const payload = { packageId: pkg.id };
    const name = clean(ui.buyerName?.value);
    const phone = clean(ui.buyerPhone?.value);
    const phoneDigits = phone.replace(/\D+/g, '');
    if (!/^0?8\d{8,13}$/.test(phoneDigits.replace(/^62/, '0'))) {
      setButtonBusy(ui.payBtn, false);
      showAlert(
        ui.checkoutAlert,
        'Nomor WhatsApp wajib diisi dengan benar, misalnya 082249337310. Kode voucher dikirim ke nomor ini.',
        '',
      );
      ui.buyerPhone?.focus();
      return;
    }
    if (name) payload.name = name;
    payload.phone = phone;

    try {
      const data = await api('/api/hotspot/orders', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!data.order || !data.order.id) {
        throw new Error('Pesanan tidak valid. Silakan coba lagi.');
      }
      showPayment(data.order);
    } catch (error) {
      showAlert(ui.checkoutAlert, friendlyMessage(error), '');
    } finally {
      setButtonBusy(ui.payBtn, false);
    }
  }

  /* ---------------- payment ---------------- */
  function updatePaymentMeta() {
    const order = state.order || {};
    if (ui.payId) ui.payId.textContent = clean(order.id) || '—';
    if (ui.payPackage) {
      ui.payPackage.textContent =
        clean(order.packageName) || clean(state.selected && state.selected.name) || 'Paket hotspot';
    }
    if (ui.payAmount) ui.payAmount.textContent = rupiah(order.amount);
  }

  function showQrFallback(order) {
    if (ui.qrFrame) ui.qrFrame.hidden = true;
    if (ui.downloadQr) ui.downloadQr.hidden = true;
    if (ui.qrLoading) ui.qrLoading.hidden = true;
    if (ui.qrImg) ui.qrImg.hidden = true;

    const payUrl = safeUrl(order.payUrl);
    let note;
    if (payUrl) {
      note = 'Kode QR tidak dapat dimuat di perangkat ini. Buka halaman pembayaran untuk menyelesaikan transaksi.';
    } else if (clean(order.qrString)) {
      note =
        'Kode QR tidak dapat ditampilkan otomatis. Tunjukkan kode pembayaran dari kasir atau hubungi admin untuk menyelesaikan transaksi.';
    } else {
      note = 'Kode pembayaran belum tersedia. Tunggu sebentar atau hubungi admin.';
    }

    if (ui.payNote) ui.payNote.textContent = note;
    if (ui.payLink) {
      if (payUrl) {
        ui.payLink.setAttribute('href', payUrl);
        ui.payLink.hidden = false;
      } else {
        ui.payLink.removeAttribute('href');
        ui.payLink.hidden = true;
      }
    }
    if (ui.qrFallback) ui.qrFallback.hidden = false;
  }

  function setupQr(order) {
    const payload = clean(order.qrString);
    const imageUrl = safeUrl(order.qrImageUrl);
    if (!payload && !imageUrl) {
      showQrFallback(order);
      return;
    }

    if (ui.qrFallback) ui.qrFallback.hidden = true;
    if (ui.qrFrame) ui.qrFrame.hidden = false;
    if (ui.qrLoading) ui.qrLoading.hidden = false;
    if (!ui.qrImg) {
      showQrFallback(order);
      return;
    }

    ui.qrImg.hidden = true;
    if (ui.downloadQr) ui.downloadQr.hidden = true;
    ui.qrImg.onload = () => {
      if (ui.qrLoading) ui.qrLoading.hidden = true;
      ui.qrImg.hidden = false;
      if (ui.downloadQr) ui.downloadQr.hidden = false;
    };
    ui.qrImg.onerror = () => {
      showQrFallback(order);
    };

    // Utamakan render lokal dari payload EMVCo (qris_content). Tidak butuh
    // jaringan tambahan dan tetap tampil meski API QR tidak dapat diakses.
    if (payload && window.QRCode && typeof window.QRCode.toDataURL === 'function') {
      try {
        const result = window.QRCode.toDataURL(payload, {
          margin: 1,
          width: 480,
          errorCorrectionLevel: 'M',
        });
        Promise.resolve(result)
          .then((dataUrl) => {
            if (dataUrl) ui.qrImg.src = dataUrl;
            else showQrFallback(order);
          })
          .catch(() => showQrFallback(order));
        return;
      } catch (error) {
        /* jatuh ke gambar dari server */
      }
    }

    if (imageUrl) ui.qrImg.src = imageUrl;
    else showQrFallback(order);
  }

  function formatCountdown(expiresAt) {
    const target = new Date(expiresAt).getTime();
    if (!Number.isFinite(target)) return null;
    const remain = Math.max(0, Math.floor((target - Date.now()) / 1000));
    const minutes = String(Math.floor(remain / 60)).padStart(2, '0');
    const seconds = String(remain % 60).padStart(2, '0');
    return { remain, text: minutes + ':' + seconds };
  }

  function tickCountdown() {
    if (!ui.payCountdown) return;
    const expiresAt = state.order && state.order.expiresAt;
    const result = formatCountdown(expiresAt);
    if (!result) {
      ui.payCountdown.textContent = '--:--';
      ui.payCountdown.classList.remove('is-urgent');
      return;
    }
    ui.payCountdown.textContent = result.text;
    ui.payCountdown.classList.toggle('is-urgent', result.remain <= 60);
  }

  function startCountdown() {
    stopCountdown();
    tickCountdown();
    state.countdownTimer = window.setInterval(tickCountdown, 1000);
  }

  function stopCountdown() {
    if (state.countdownTimer) {
      window.clearInterval(state.countdownTimer);
      state.countdownTimer = null;
    }
  }

  function schedulePoll(delay) {
    window.clearTimeout(state.pollTimer);
    if (!state.pollActive) return;
    state.pollTimer = window.setTimeout(pollOrder, delay);
  }

  function startPolling() {
    stopPolling();
    if (!state.order) return;
    state.pollActive = true;
    state.pollDelay = 4000;
    schedulePoll(4000);
  }

  function stopPolling() {
    state.pollActive = false;
    window.clearTimeout(state.pollTimer);
    state.pollTimer = null;
  }

  async function pollOrder() {
    if (!state.pollActive || state.pollBusy || !state.order) return;
    state.pollBusy = true;
    const orderId = state.order.id;

    try {
      const data = await api('/api/hotspot/orders/' + encodeURIComponent(orderId));
      if (!state.pollActive || !state.order || state.order.id !== orderId) return;
      state.pollDelay = 4000;
      if (ui.payNet) ui.payNet.textContent = '';
      applyOrder(data.order);
    } catch (error) {
      if (!state.pollActive) return;
      state.pollDelay = Math.min(Math.round(state.pollDelay * 1.5), 10000);
      if (ui.payNet) {
        ui.payNet.textContent =
          error.status === 404
            ? 'Pesanan tidak ditemukan. Hubungi admin bila Anda sudah membayar.'
            : 'Koneksi terputus. Mencoba lagi…';
      }
    } finally {
      state.pollBusy = false;
      if (state.pollActive) schedulePoll(state.pollDelay);
    }
  }

  function showPayment(order) {
    state.order = Object.assign({}, order);
    saveOrderRef(state.order);
    setView('payment');
    updatePaymentMeta();
    tickCountdown();
    setupQr(state.order);
    if (ui.payNet) ui.payNet.textContent = '';
    startCountdown();
    startPolling();
  }

  function triggerDownload(href, filename) {
    const link = document.createElement('a');
    link.href = href;
    link.download = filename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  async function downloadQr() {
    const src = ui.qrImg && ui.qrImg.src;
    if (!src) {
      toast('Kode QR belum siap. Tunggu sebentar lalu coba lagi.');
      return;
    }
    const name = 'qris-' + (clean(state.order && state.order.id) || Date.now()) + '.png';
    if (src.startsWith('data:')) {
      triggerDownload(src, name);
      return;
    }
    try {
      const res = await fetch(src, { mode: 'cors', credentials: 'omit' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      triggerDownload(url, name);
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (error) {
      // Lintas-origin tanpa CORS: buka di tab baru agar bisa disimpan manual.
      triggerDownload(src, name);
    }
  }

  function refreshResume() {
    const ref = readOrderRef();
    const visible = Boolean(ref) && !(ui.dialog && ui.dialog.open);
    if (ui.resume) ui.resume.hidden = !visible;
    if (ui.resumeNote) ui.resumeNote.hidden = !visible;
  }

  async function resumeOrder() {
    const ref = readOrderRef();
    if (!ref) {
      refreshResume();
      return;
    }
    setButtonBusy(ui.resume, true, 'Memuat pesanan…');
    try {
      const data = await api('/api/hotspot/orders/' + encodeURIComponent(ref.id));
      const order = data && data.order;
      if (!order || !order.id) throw new Error('Pesanan tidak ditemukan.');
      const status = String(order.status || '').toUpperCase();

      if (status === 'PAID') {
        state.order = Object.assign({}, order);
        if (ui.resume) ui.resume.hidden = true;
        if (ui.resumeNote) ui.resumeNote.hidden = true;
        openDialog();
        renderSuccess();
        if (orderCodes(order).length) {
          stopPolling();
        } else {
          startPolling();
        }
        return;
      }

      if (status === 'PENDING') {
        if (ui.resume) ui.resume.hidden = true;
        if (ui.resumeNote) ui.resumeNote.hidden = true;
        openDialog();
        showPayment(order);
        return;
      }

      clearOrderRef();
      refreshResume();
      openDialog();
      applyOrder(order);
    } catch (error) {
      openDialog();
      if (error && error.status === 404) clearOrderRef();
      refreshResume();
      showAlert(ui.checkoutAlert, friendlyMessage(error), '');
    } finally {
      setButtonBusy(ui.resume, false);
    }
  }

  /* ---------------- success / failure ---------------- */
  function orderCodes(order) {
    const list = Array.isArray(order && order.voucherCodes)
      ? order.voucherCodes.map((code) => clean(code)).filter(Boolean)
      : [];
    if (list.length) return list;
    const single = clean(order && order.voucherCode);
    return single ? [single] : [];
  }

  function renderSuccess() {
    const order = state.order || {};
    const codes = orderCodes(order);
    const code = codes[0] || '';
    const waiting = !codes.length;

    setView('success');
    if (ui.sucTitle) ui.sucTitle.textContent = 'Pembayaran diterima';
    if (ui.sucSub) {
      ui.sucSub.textContent = waiting
        ? 'Pembayaran diterima. Voucher sedang disiapkan admin.'
        : 'Voucher Anda sudah aktif. Simpan kode di bawah ini.';
    }
    if (ui.sucCodeWrap) ui.sucCodeWrap.hidden = waiting;
    if (ui.sucCode) ui.sucCode.textContent = code || '—';
    if (ui.sucCodeLabel) {
      ui.sucCodeLabel.textContent = codes.length > 1 ? `Kode voucher (${codes.length})` : 'Kode voucher';
    }
    if (ui.sucCodeList) {
      ui.sucCodeList.innerHTML = codes
        .map(
          (item, index) =>
            '<li><span>' + esc(String(index + 1) + '.') + '</span> ' + esc(item) + '</li>',
        )
        .join('');
      ui.sucCodeList.hidden = codes.length < 2;
    }
    if (ui.sucStock) ui.sucStock.hidden = !waiting;
    if (ui.loginNow) ui.loginNow.disabled = waiting;
    if (ui.copyCode) ui.copyCode.disabled = waiting;
    if (ui.copyInline) ui.copyInline.disabled = waiting;

    const pkg = state.selected;
    const duration = clean(pkg && pkg.duration) || '—';
    const rows = [
      ['Paket', clean(order.packageName) || clean(pkg && pkg.name) || 'Paket hotspot'],
      ['Durasi', duration],
      ['Nominal', rupiah(order.amount)],
      ['Order ID', clean(order.id) || '—'],
    ];
    if (ui.sucSummary) {
      ui.sucSummary.innerHTML = rows
        .map(
          (row) =>
            '<div class="summary-row"><span>' + esc(row[0]) + '</span><strong>' + esc(row[1]) + '</strong></div>',
        )
        .join('');
    }
    if (ui.sucNote) {
      ui.sucNote.textContent = waiting
        ? 'Halaman ini otomatis diperbarui setelah admin menyiapkan voucher. Jangan tutup sebelum kode muncul.'
        : codes.length > 1
          ? 'Simpan semua kode. Setiap kode untuk satu perangkat/sesi dan masa aktif dihitung sejak login pertama.'
          : 'Simpan kode ini. Masa aktif mengikuti paket yang dipilih dan dihitung sejak login pertama.';
    }
  }

  function renderFailed(kind, message) {
    setView('failed');
    const expired = kind === 'expired';
    if (ui.failTitle) ui.failTitle.textContent = expired ? 'Pembayaran kedaluwarsa' : 'Pembayaran gagal';
    if (ui.failText) {
      ui.failText.textContent =
        clean(message) ||
        (expired
          ? 'Waktu pembayaran habis. Silakan pilih paket lagi untuk membuat pesanan baru.'
          : 'Pembayaran tidak berhasil diproses. Silakan pilih paket lagi atau hubungi admin.');
    }
    stopCountdown();
    clearOrderRef();
  }

  function applyOrder(order) {
    if (!order) return;
    state.order = Object.assign({}, state.order || {}, order);

    if (state.order.status === 'PAID') {
      const hasCode = orderCodes(state.order).length > 0;
      renderSuccess();
      if (hasCode) {
        stopPolling();
      } else {
        state.pollDelay = 4000;
        if (state.pollActive) schedulePoll(4000);
      }
      return;
    }

    if (state.order.status === 'EXPIRED') {
      stopPolling();
      renderFailed('expired', state.order.message);
      return;
    }

    if (state.order.status === 'FAILED') {
      stopPolling();
      renderFailed('failed', state.order.message);
      return;
    }

    updatePaymentMeta();
  }

  function backToPackages() {
    closeDialog();
    scrollToPackages();
  }

  function copyVoucher() {
    const codes = orderCodes(state.order);
    const code = codes.join('\n');
    if (!code) {
      toast('Kode voucher belum tersedia.', 'error');
      return;
    }

    const done = () =>
      toast(codes.length > 1 ? `${codes.length} kode voucher disalin.` : 'Kode voucher disalin.');
    const failed = () => toast('Tidak dapat menyalin otomatis. Kode: ' + code, 'error', 7000);

    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(code).then(done).catch(() => {
        if (fallbackCopy(code)) done();
        else failed();
      });
      return;
    }

    if (fallbackCopy(code)) done();
    else failed();
  }

  function fallbackCopy(text) {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.className = 'clip-helper';
      area.setAttribute('readonly', '');
      document.body.append(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch (error) {
      return false;
    }
  }

  function loginWithVoucher() {
    const code = orderCodes(state.order)[0] || '';
    if (!code) return;

    if (ui.code) ui.code.value = code.toUpperCase();
    setPasswordVisible(false);
    if (ui.passwordHidden) ui.passwordHidden.value = code;
    closeDialog();

    window.setTimeout(() => {
      if (ui.loginBtn) {
        ui.loginBtn.disabled = false;
        ui.loginBtn.innerHTML = '<svg aria-hidden="true"><use href="#i-wifi"></use></svg> Hubungkan';
      }
      if (!hotspot.linkLoginOnly) {
        showLoginAlert(PREVIEW_MESSAGE, 'is-info');
        ui.code?.focus();
        ui.code?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
        return;
      }
      if (ui.form) {
        if (typeof ui.form.requestSubmit === 'function') ui.form.requestSubmit();
        else ui.form.submit();
      }
    }, 260);
  }

  /* ---------------- wiring ---------------- */
  function wireDialog() {
    if (!ui.dialog) return;

    qsa('[data-close-dialog]').forEach((button) => {
      button.addEventListener('click', closeDialog);
    });

    ui.dialog.addEventListener('click', (event) => {
      if (event.target === ui.dialog) closeDialog();
    });

    ui.dialog.addEventListener('close', () => {
      stopPolling();
      stopCountdown();
      document.body.classList.remove('has-dialog');
      refreshResume();
      if (state.lastFocus && document.contains(state.lastFocus)) {
        state.lastFocus.focus({ preventScroll: true });
      }
      state.lastFocus = null;
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && ui.dialog.open) closeDialog();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (!state.pollActive) return;
      window.clearTimeout(state.pollTimer);
      if (state.pollBusy) {
        schedulePoll(1000);
        return;
      }
      pollOrder();
    });

    window.addEventListener('pageshow', () => {
      state.submitting = false;
      if (ui.loginBtn) {
        ui.loginBtn.disabled = false;
        ui.loginBtn.innerHTML = '<svg aria-hidden="true"><use href="#i-wifi"></use></svg> Hubungkan';
      }
    });
  }

  /* ---------------- promo slider ---------------- */
  function initPromo() {
    const section = qs('[data-promo]');
    if (!section) return;
    const viewport = qs('#promo-viewport', section);
    const track = qs('#promo-track', section);
    const slides = qsa('[data-promo-slide]', section);
    if (!viewport || !track || slides.length < 2) return;

    const dots = qsa('[data-promo-goto]', section);
    const prevBtn = qs('[data-promo-prev]', section);
    const nextBtn = qs('[data-promo-next]', section);
    const AUTO_MS = 6500;
    const SWIPE_MIN = 42;

    let index = 0;
    let timer = null;
    let paused = false;
    let dragStart = null;
    let dragged = false;

    function render(animate) {
      track.style.transition = animate && !reducedMotion() ? '' : 'none';
      track.style.transform = 'translate3d(-' + index * 100 + '%, 0, 0)';
      slides.forEach((slide, i) => {
        const active = i === index;
        slide.classList.toggle('is-active', active);
        slide.toggleAttribute('inert', !active);
        if (active) slide.removeAttribute('aria-hidden');
        else slide.setAttribute('aria-hidden', 'true');
      });
      dots.forEach((dot, i) => {
        const active = i === index;
        dot.classList.toggle('is-active', active);
        if (active) dot.setAttribute('aria-current', 'true');
        else dot.removeAttribute('aria-current');
      });
    }

    function stop() {
      if (timer) {
        window.clearInterval(timer);
        timer = null;
      }
    }

    function restart() {
      stop();
      if (paused || document.hidden || reducedMotion()) return;
      timer = window.setInterval(() => {
        index = (index + 1) % slides.length;
        render(true);
      }, AUTO_MS);
    }

    function goTo(next, fromUser) {
      index = (next + slides.length) % slides.length;
      render(true);
      if (fromUser) restart();
    }

    dots.forEach((dot, i) => dot.addEventListener('click', () => goTo(i, true)));
    prevBtn?.addEventListener('click', () => goTo(index - 1, true));
    nextBtn?.addEventListener('click', () => goTo(index + 1, true));

    viewport.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        goTo(index + 1, true);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goTo(index - 1, true);
      }
    });

    section.addEventListener('pointerenter', () => {
      paused = true;
      stop();
    });
    section.addEventListener('pointerleave', () => {
      paused = false;
      restart();
    });
    section.addEventListener('focusin', () => {
      paused = true;
      stop();
    });
    section.addEventListener('focusout', (event) => {
      if (event.relatedTarget && section.contains(event.relatedTarget)) return;
      paused = false;
      restart();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stop();
      else restart();
    });

    // Geser (swipe) untuk perangkat sentuh.
    viewport.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      dragStart = { x: event.clientX, y: event.clientY };
      dragged = false;
    });
    viewport.addEventListener('pointermove', (event) => {
      if (!dragStart) return;
      const dx = event.clientX - dragStart.x;
      const dy = event.clientY - dragStart.y;
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) dragged = true;
    });
    viewport.addEventListener('pointerup', (event) => {
      if (!dragStart) return;
      const dx = event.clientX - dragStart.x;
      const dy = event.clientY - dragStart.y;
      dragStart = null;
      if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < Math.abs(dy)) return;
      goTo(index + (dx < 0 ? 1 : -1), true);
    });
    viewport.addEventListener('pointercancel', () => {
      dragStart = null;
    });
    viewport.addEventListener(
      'click',
      (event) => {
        if (!dragged) return;
        dragged = false;
        event.preventDefault();
        event.stopPropagation();
      },
      true,
    );

    render(false);
    restart();
  }

  function wireActions() {
    ui.buyBtn?.addEventListener('click', scrollToPackages);
    ui.retryConfig?.addEventListener('click', loadConfig);
    ui.payBtn?.addEventListener('click', createOrder);
    ui.changePackage?.addEventListener('click', backToPackages);
    ui.retry?.addEventListener('click', backToPackages);
    ui.copyCode?.addEventListener('click', copyVoucher);
    ui.copyInline?.addEventListener('click', copyVoucher);
    ui.loginNow?.addEventListener('click', loginWithVoucher);
    ui.downloadQr?.addEventListener('click', downloadQr);
    ui.resume?.addEventListener('click', resumeOrder);

    ui.grid?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-buy]');
      if (!button || button.disabled) return;
      const id = button.getAttribute('data-buy');
      const pkg = state.packages.find((item) => String(item.id) === id);
      if (pkg) openCheckout(pkg, button);
    });
  }

  function init() {
    if (ui.year) ui.year.textContent = String(new Date().getFullYear());
    applyWhatsapp();

    initPromo();
    wireLoginForm();
    wireDialog();
    wireActions();
    refreshResume();
    loadConfig();
  }

  init();
})();
