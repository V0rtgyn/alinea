(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const loginView = $('login');
  const appView = $('app');
  const toastEl = $('toast');
  let toastTimer = 0;

  const state = {
    authenticated: false,
    profiles: [],
    filters: { q: '', status: '', profile: '' },
    orderFilters: { q: '', status: '' },
    vouchers: [],
    voucherCounts: { total: 0, available: 0, sold: 0 },
    voucherLimit: 200,
    voucherOffset: 0,
    orders: [],
    overview: null,
  };

  const fmtRupiah = (value) => {
    const n = Number(value) || 0;
    return 'Rp ' + n.toLocaleString('id-ID');
  };

  const fmtDate = (value) => {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  };

  function toast(message, isError = false) {
    toastEl.textContent = message;
    toastEl.classList.toggle('error', isError);
    toastEl.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 4200);
  }

  async function api(path, options = {}) {
    const opts = { credentials: 'same-origin', ...options };
    if (opts.body !== undefined && typeof opts.body !== 'string') {
      opts.headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
      opts.body = JSON.stringify(opts.body);
    }
    const res = await fetch(path, opts);
    let data = {};
    try {
      data = await res.json();
    } catch {
      data = { ok: false, message: 'Respons server tidak valid.' };
    }
    if (res.status === 401 && path !== '/api/hotspot/admin/login') {
      showLogin('Sesi berakhir. Masuk kembali.');
      throw new Error(data.message || 'Sesi berakhir.');
    }
    if (!res.ok || data.ok === false) {
      throw new Error(data.message || `Permintaan gagal (${res.status}).`);
    }
    return data;
  }

  function showLogin(message = '') {
    state.authenticated = false;
    appView.hidden = true;
    loginView.hidden = false;
    const err = $('login-error');
    if (message) {
      err.textContent = message;
      err.hidden = false;
    } else {
      err.hidden = true;
    }
    const pass = $('login-pass');
    const user = $('login-user');
    if (!pass || !user) {
      // HTML lama dari cache browser: muat ulang sekali agar form terbaru dipakai.
      window.location.reload();
      return;
    }
    pass.value = '';
    if (!user.value) user.value = 'admin';
    user.focus();
  }

  function showApp() {
    state.authenticated = true;
    loginView.hidden = true;
    appView.hidden = false;
  }

  function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function statusBadge(status) {
    const key = String(status || '').toLowerCase() || 'unknown';
    const label = key === 'awaiting_stock' ? 'MENUNGGU STOK' : key.toUpperCase();
    return make('span', `badge badge-${key}`, label);
  }

  function emptyRow(tbody, cols, message) {
    const tr = make('tr');
    const td = make('td', 'empty', message);
    td.colSpan = cols;
    tr.appendChild(td);
    tbody.appendChild(tr);
  }

  // ---------------- Session ----------------

  async function checkSession() {
    try {
      const data = await api('/api/hotspot/admin/session');
      if (data.authenticated) {
        showApp();
        await loadAll();
      } else {
        showLogin();
      }
    } catch {
      showLogin();
    }
  }

  $('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('login-submit');
    const err = $('login-error');
    const userInput = $('login-user');
    const passInput = $('login-pass');
    if (!button || !err || !userInput || !passInput) {
      window.location.reload();
      return;
    }
    err.hidden = true;
    button.disabled = true;
    button.textContent = 'Memeriksa…';
    try {
      await api('/api/hotspot/admin/login', {
        method: 'POST',
        body: {
          username: userInput.value.trim(),
          password: passInput.value,
        },
      });
      showApp();
      await loadAll();
    } catch (error) {
      err.textContent = error.message;
      err.hidden = false;
    } finally {
      button.disabled = false;
      button.textContent = 'Masuk';
    }
  });

  $('btn-logout').addEventListener('click', async () => {
    try {
      await api('/api/hotspot/admin/logout', { method: 'POST' });
    } catch { /* abaikan */ }
    showLogin('Anda sudah keluar.');
  });

  // ---------------- Data ----------------

  async function loadAll() {
    const button = $('btn-refresh');
    button.disabled = true;
    try {
      const [overview, vouchers, orders] = await Promise.all([
        api('/api/hotspot/admin/overview'),
        api(`/api/hotspot/admin/vouchers?${voucherQuery(true)}`),
        api(`/api/hotspot/admin/orders?${orderQuery()}`),
      ]);
      state.overview = overview;
      state.vouchers = vouchers.vouchers || [];
      state.voucherCounts = vouchers.counts || { total: 0, available: 0, sold: 0 };
      state.voucherOffset = state.vouchers.length;
      state.orders = orders.orders || [];
      state.profiles = mergeProfiles(overview, vouchers);
      render();
    } catch (error) {
      if (state.authenticated) toast(error.message, true);
    } finally {
      button.disabled = false;
    }
  }

  function mergeProfiles(overview, vouchers) {
    const set = new Set();
    for (const pkg of overview?.packages || []) {
      if (pkg.profile) set.add(String(pkg.profile).toUpperCase());
    }
    for (const profile of vouchers?.profiles || []) set.add(String(profile).toUpperCase());
    return [...set].sort();
  }

  function voucherQuery(reset = false) {
    if (reset) state.voucherOffset = 0;
    const params = new URLSearchParams();
    if (state.filters.q) params.set('q', state.filters.q);
    if (state.filters.status) params.set('status', state.filters.status);
    if (state.filters.profile) params.set('profile', state.filters.profile);
    params.set('limit', String(state.voucherLimit));
    params.set('offset', String(state.voucherOffset));
    return params.toString();
  }

  function orderQuery() {
    const params = new URLSearchParams();
    if (state.orderFilters.q) params.set('q', state.orderFilters.q);
    if (state.orderFilters.status) params.set('status', state.orderFilters.status);
    params.set('limit', '100');
    return params.toString();
  }

  // ---------------- Render ----------------

  function render() {
    const overview = state.overview || {};
    $('server-time').textContent = overview.serverTime ? `Data per ${fmtDate(overview.serverTime)}` : '—';
    renderPills(overview);
    renderStats(overview);
    renderPackages(overview);
    renderProfiles();
    renderVouchers();
    renderOrders();
    updateExportLink();
  }

  function renderPills(overview) {
    const box = $('pills');
    box.textContent = '';
    const payment = overview.payment || {};
    const mode = String(payment.mode || 'unknown').toUpperCase();
    const modePill = make('span', `pill ${mode === 'LIVE' ? 'pill-ok' : 'pill-warn'}`, mode);
    modePill.prepend(make('i'));
    box.appendChild(modePill);

    const configured = Boolean(payment.configured && payment.webhookConfigured);
    const gateway = make('span', `pill ${configured ? 'pill-ok' : 'pill-bad'}`, configured ? 'Gateway siap' : 'Gateway belum siap');
    gateway.prepend(make('i'));
    box.appendChild(gateway);

    if (overview.enabled === false) {
      const off = make('span', 'pill pill-bad', 'Portal nonaktif');
      off.prepend(make('i'));
      box.appendChild(off);
    }
  }

  function renderStats(overview) {
    const box = $('stats');
    box.textContent = '';
    const stock = overview.stock || {};
    const orders = overview.orders || {};
    const cards = [
      { label: 'Voucher tersedia', value: stock.available ?? 0, note: 'siap dijual', accent: true },
      { label: 'Voucher terjual', value: stock.sold ?? 0, note: 'dari total ' + (stock.total ?? 0) },
      { label: 'Order pending', value: orders.PENDING ?? 0, note: 'menunggu pembayaran', warn: true },
      { label: 'Menunggu stok', value: orders.awaiting ?? 0, note: 'sudah dibayar, belum dapat kode', warn: true },
    ];
    for (const card of cards) {
      const el = make('div', `stat${card.accent ? ' stat-accent' : ''}${card.warn ? ' stat-warn' : ''}`);
      el.appendChild(make('span', '', card.label));
      el.appendChild(make('strong', '', String(card.value)));
      el.appendChild(make('small', '', card.note));
      box.appendChild(el);
    }
  }

  function renderPackages(overview) {
    const tbody = $('packages-table').querySelector('tbody');
    tbody.textContent = '';
    const packages = overview.packages || [];
    if (!packages.length) {
      emptyRow(tbody, 6, 'Belum ada paket hotspot.');
      return;
    }
    for (const pkg of packages) {
      const tr = make('tr');
      tr.appendChild(make('td', '', pkg.name || pkg.id || '—'));
      tr.appendChild(make('td', 'mono', pkg.profile || '—'));
      const price = make('td', 'num');
      price.appendChild(make('div', '', fmtRupiah(pkg.price)));
      price.appendChild(make('small', 'muted', `${fmtRupiah(pkg.unitPrice)} × ${pkg.quantity}`));
      tr.appendChild(price);
      tr.appendChild(make('td', 'num', String(pkg.quantity || 1)));
      const sets = make('td', 'num');
      sets.appendChild(make('strong', pkg.sets > 0 ? '' : 'muted', String(pkg.sets ?? 0)));
      sets.appendChild(make('small', 'muted', ` ${pkg.vouchers ?? 0} voucher`));
      tr.appendChild(sets);
      const status = make('td');
      status.appendChild(make('span', `badge ${pkg.active ? 'badge-available' : 'badge-sold'}`, pkg.active ? 'AKTIF' : 'NONAKTIF'));
      tr.appendChild(status);
      tbody.appendChild(tr);
    }
  }

  function renderProfiles() {
    const selects = [$('f-profile'), $('import-profile'), $('add-profile')];
    for (const select of selects) {
      const current = select.value;
      select.textContent = '';
      if (select === $('f-profile')) {
        select.appendChild(new Option('Semua profil', ''));
      }
      for (const profile of state.profiles) select.appendChild(new Option(profile, profile));
      if (current && state.profiles.includes(current)) select.value = current;
    }
  }

  function renderVouchers() {
    const tbody = $('vouchers-table').querySelector('tbody');
    tbody.textContent = '';
    const list = state.vouchers;
    if (!list.length) {
      emptyRow(tbody, 7, 'Tidak ada voucher yang cocok.');
    } else {
      for (const voucher of list) {
        const tr = make('tr');
        tr.appendChild(make('td', 'mono', voucher.code || '—'));
        tr.appendChild(make('td', 'mono', voucher.profile || '—'));
        const status = make('td');
        status.appendChild(statusBadge(voucher.status));
        tr.appendChild(status);
        tr.appendChild(make('td', 'muted', voucher.batch || '—'));
        tr.appendChild(make('td', 'mono', voucher.orderId || '—'));
        tr.appendChild(make('td', 'num muted', fmtDate(voucher.importedAt)));

        const actions = make('td');
        const wrap = make('div', 'row-actions');
        const copy = make('button', 'btn btn-soft', 'Salin');
        copy.type = 'button';
        copy.addEventListener('click', () => copyCode(voucher.code));
        wrap.appendChild(copy);
        if (voucher.status !== 'sold') {
          const del = make('button', 'btn btn-danger', 'Hapus');
          del.type = 'button';
          del.addEventListener('click', () => removeVoucher(voucher));
          wrap.appendChild(del);
        }
        actions.appendChild(wrap);
        tr.appendChild(actions);
        tbody.appendChild(tr);
      }
    }
    $('voucher-count').textContent =
      `${list.length} ditampilkan · ${state.voucherCounts.total ?? 0} cocok · ` +
      `${state.voucherCounts.available ?? 0} tersedia · ${state.voucherCounts.sold ?? 0} terjual`;
    $('btn-more').hidden = list.length >= (state.voucherCounts.total ?? 0);
  }

  function renderOrders() {
    const tbody = $('orders-table').querySelector('tbody');
    tbody.textContent = '';
    const list = state.orders;
    if (!list.length) {
      emptyRow(tbody, 8, 'Belum ada pesanan.');
      return;
    }
    for (const order of list) {
      const tr = make('tr');
      tr.appendChild(make('td', 'mono', order.id || '—'));
      const status = make('td');
      status.appendChild(statusBadge(order.status));
      if (order.fulfillment) {
        const note = order.fulfillment === 'awaiting_stock' ? 'menunggu stok' : order.fulfillment;
        status.appendChild(make('small', 'muted', ' ' + note));
      }
      tr.appendChild(status);
      const pkg = make('td');
      pkg.appendChild(make('div', '', order.packageName || order.packageId || '—'));
      if (order.quantity > 1) pkg.appendChild(make('small', 'muted', `${order.quantity} kode`));
      tr.appendChild(pkg);
      tr.appendChild(make('td', 'num', fmtRupiah(order.amount)));
      const buyer = make('td');
      buyer.appendChild(make('div', '', order.customerName || 'Pelanggan Hotspot'));
      if (order.customerPhone) buyer.appendChild(make('small', 'mono muted', order.customerPhone));
      tr.appendChild(buyer);

      const codes = make('td', 'mono');
      const list_ = order.voucherCodes || [];
      if (list_.length) {
        list_.slice(0, 3).forEach((code) => codes.appendChild(make('div', '', code)));
        if (list_.length > 3) codes.appendChild(make('small', 'muted', `+${list_.length - 3} kode`));
      } else {
        codes.textContent = '—';
      }
      tr.appendChild(codes);
      tr.appendChild(make('td', 'num muted', fmtDate(order.createdAt)));

      const actions = make('td');
      const wrap = make('div', 'row-actions');
      if (order.status === 'PAID' && list_.length < (order.quantity || 1)) {
        const assign = make('button', 'btn btn-soft', 'Penuhi');
        assign.type = 'button';
        assign.addEventListener('click', () => assignOrder(order.id, assign));
        wrap.appendChild(assign);
      }
      if (list_.length) {
        const copy = make('button', 'btn btn-ghost', 'Salin');
        copy.type = 'button';
        copy.addEventListener('click', () => copyCode(list_.join('\n')));
        wrap.appendChild(copy);
      }
      actions.appendChild(wrap);
      tr.appendChild(actions);
      tbody.appendChild(tr);
    }
  }

  function updateExportLink() {
    $('btn-export').href = '/api/hotspot/admin/export' + (state.filters.status ? `?status=${encodeURIComponent(state.filters.status)}` : '');
  }

  // ---------------- Actions ----------------

  async function copyCode(code) {
    const text = String(code || '');
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast('Kode disalin.');
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand('copy');
        toast('Kode disalin.');
      } catch {
        toast('Gagal menyalin. Salin manual: ' + text, true);
      }
      area.remove();
    }
  }

  async function removeVoucher(voucher) {
    if (!window.confirm(`Hapus voucher ${voucher.code}? Tindakan ini tidak bisa dibatalkan.`)) return;
    try {
      await api(`/api/hotspot/admin/vouchers/${encodeURIComponent(voucher.code)}`, { method: 'DELETE' });
      toast(`Voucher ${voucher.code} dihapus.`);
      await loadAll();
    } catch (error) {
      toast(error.message, true);
    }
  }

  async function assignOrder(id, button) {
    button.disabled = true;
    try {
      const data = await api(`/api/hotspot/admin/orders/${encodeURIComponent(id)}/assign`, { method: 'POST' });
      const codes = data.order?.voucherCodes || [];
      toast(codes.length ? `Order dipenuhi: ${codes.join(', ')}` : 'Order masih menunggu stok.');
      await loadAll();
    } catch (error) {
      toast(error.message, true);
    } finally {
      button.disabled = false;
    }
  }

  $('btn-refresh').addEventListener('click', () => {
    loadAll().then(() => toast('Data diperbarui.'));
  });

  $('btn-filter').addEventListener('click', () => {
    state.filters = {
      q: $('f-q').value.trim(),
      status: $('f-status').value,
      profile: $('f-profile').value,
    };
    loadVouchers().catch((error) => toast(error.message, true));
  });

  $('f-q').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') $('btn-filter').click();
  });

  async function loadVouchers() {
    const data = await api(`/api/hotspot/admin/vouchers?${voucherQuery(true)}`);
    state.vouchers = data.vouchers || [];
    state.voucherCounts = data.counts || state.voucherCounts;
    state.voucherOffset = state.vouchers.length;
    renderVouchers();
    updateExportLink();
  }

  $('btn-more').addEventListener('click', async () => {
    try {
      const data = await api(`/api/hotspot/admin/vouchers?${voucherQuery(false)}`);
      state.vouchers = state.vouchers.concat(data.vouchers || []);
      state.voucherCounts = data.counts || state.voucherCounts;
      state.voucherOffset = state.vouchers.length;
      renderVouchers();
    } catch (error) {
      toast(error.message, true);
    }
  });

  $('btn-import-toggle').addEventListener('click', () => {
    $('import-form').hidden = !$('import-form').hidden;
  });

  const importText = $('import-text');
  const importFileName = $('import-file-name');

  function describeJsonKeys(text) {
    try {
      const parsed = JSON.parse(String(text || '').replace(/^\uFEFF/, ''));
      if (Array.isArray(parsed)) {
        const first = parsed.find((item) => item && typeof item === 'object');
        const keys = first ? Object.keys(first).slice(0, 8) : [];
        return keys.length ? ` Struktur array, kunci baris: ${keys.join(', ')}.` : '';
      }
      if (parsed && typeof parsed === 'object') {
        const keys = Object.keys(parsed).slice(0, 8);
        return keys.length ? ` Kunci terdeteksi: ${keys.join(', ')}.` : '';
      }
    } catch (error) {
      return ' Isi file bukan JSON yang valid.';
    }
    return '';
  }

  function detectProfileFromName(name) {
    const upper = String(name || '').toUpperCase();
    const select = $('import-profile');
    if (!select) return null;
    for (const option of select.options) {
      const value = String(option.value || '');
      if (value && upper.includes(value.toUpperCase())) return value;
    }
    return null;
  }

  async function loadImportFile(file) {
    if (!file) return;
    const resultEl = $('import-result');
    try {
      const text = await file.text();
      importText.value = text;
      const detected = detectProfileFromName(file.name);
      const profileUsed = detected || $('import-profile').value;
      if (detected) $('import-profile').value = detected;
      if (!$('import-batch').value.trim()) {
        $('import-batch').value = file.name.replace(/\.(json|txt|csv)$/i, '').slice(0, 60);
      }
      const sizeKb = Math.max(1, Math.round(file.size / 1024));
      importFileName.textContent = `${file.name} · ${sizeKb} KB`;
      const rows = parseImport(text, profileUsed);
      resultEl.hidden = false;
      resultEl.classList.remove('error');
      if (!rows.length) {
        resultEl.textContent =
          `File ${file.name} terbaca, tetapi tidak ada kode voucher yang dikenali.` +
          describeJsonKeys(text);
        resultEl.classList.add('error');
      } else if (rows.length > 2000) {
        resultEl.textContent = `File ${file.name} berisi ${rows.length} voucher, melebihi batas 2000 per impor.`;
        resultEl.classList.add('error');
      } else {
        resultEl.textContent =
          `File ${file.name}: terbaca ${rows.length} voucher` +
          ` (profil ${profileUsed || '-'}). Periksa profil default lalu klik Impor ke pool.`;
      }
    } catch (error) {
      resultEl.textContent = `Gagal membaca file: ${error.message}`;
      resultEl.classList.add('error');
      resultEl.hidden = false;
    }
  }

  $('import-file').addEventListener('change', async (event) => {
    const input = event.target;
    await loadImportFile(input.files && input.files[0]);
    input.value = '';
  });

  importText.addEventListener('dragover', (event) => {
    if (!event.dataTransfer) return;
    event.preventDefault();
    importText.classList.add('dragging');
  });
  importText.addEventListener('dragleave', () => importText.classList.remove('dragging'));
  importText.addEventListener('drop', async (event) => {
    importText.classList.remove('dragging');
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    if (!file) return;
    event.preventDefault();
    await loadImportFile(file);
  });

  $('import-text').addEventListener('input', () => {
    if (!$('import-text').value.trim()) importFileName.textContent = 'Belum ada file dipilih';
  });

  $('import-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const resultEl = $('import-result');
    const button = $('import-submit');
    const defaultProfile = $('import-profile').value;
    const rows = parseImport($('import-text').value, defaultProfile);
    resultEl.hidden = true;
    if (!rows.length) {
      const looksJson = /^[[{]/.test($('import-text').value.trim());
      resultEl.textContent = looksJson
        ? 'JSON tidak valid atau tidak berisi kode voucher yang dikenali.'
        : 'Tidak ada baris voucher yang bisa dibaca.';
      resultEl.classList.add('error');
      resultEl.hidden = false;
      return;
    }
    if (rows.length > 2000) {
      resultEl.textContent = 'Maksimal 2000 voucher per impor.';
      resultEl.classList.add('error');
      resultEl.hidden = false;
      return;
    }
    button.disabled = true;
    try {
      const data = await api('/api/hotspot/admin/import', {
        method: 'POST',
        body: { batch: $('import-batch').value.trim() || undefined, vouchers: rows },
      });
      resultEl.classList.remove('error');
      resultEl.textContent =
        `Diimpor ${data.imported}, dilewati ${data.skipped}` +
        (data.fulfilled ? `, ${data.fulfilled} order menunggu stok terpenuhi` : '') + '.';
      resultEl.hidden = false;
      $('import-text').value = '';
      importFileName.textContent = 'Belum ada file dipilih';
      await loadAll();
    } catch (error) {
      resultEl.textContent = error.message;
      resultEl.classList.add('error');
      resultEl.hidden = false;
    } finally {
      button.disabled = false;
    }
  });

  const CODE_RE = /^[A-Za-z0-9_-]{3,64}$/;
  const CODE_FIELDS = ['code', 'kode', 'username', 'user', 'voucher', 'kodepelanggan', 'login', 'kodevoucher'];
  const PROFILE_FIELDS = ['profile', 'profil', 'namaprofile', 'paket', 'profile_name', 'hotspotprofile', 'profname'];
  const PRICE_FIELDS = ['price', 'harga', 'hargajual', 'jual'];
  const META_KEYS = new Set([
    'status', 'success', 'message', 'pesan', 'data', 'result', 'results', 'total', 'count',
    'meta', 'error', 'errors', 'rows', 'users', 'items', 'vouchers', 'list', 'page', 'pages',
    'limit', 'offset', 'profile', 'profil', 'price', 'harga', 'info',
  ]);

  function looksLikePhone(value) {
    return /^(?:\+?62|0)8\d{7,12}$/.test(String(value || '').replace(/[\s-]/g, ''));
  }

  function pushRow(rows, rawCode, rawProfile, rawPrice, defaultProfile) {
    const code = String(rawCode == null ? '' : rawCode).trim();
    if (!code || !CODE_RE.test(code)) return;
    if (looksLikePhone(code)) return;
    if (/^(code|kode|username|user)$/i.test(code)) return;
    const profile = String(rawProfile == null ? '' : rawProfile).trim() || defaultProfile;
    if (!profile) return;
    const row = { code: code.toUpperCase(), profile };
    const price = Number(rawPrice);
    if (Number.isFinite(price) && price > 0) row.price = price;
    rows.push(row);
  }

  function firstField(obj, keys) {
    for (const key of keys) {
      for (const name of Object.keys(obj)) {
        if (name.toLowerCase() === key) return obj[name];
      }
    }
    return undefined;
  }

  /** Baris posisional seperti ekspor RLRadius: [[id, kode, password, ..., hpp, komisi, harga, tanggal, 0], ...] */
  function parsePositionalRow(row, rows, defaultProfile) {
    const cells = row.map((value) => (value == null ? '' : String(value).trim()));
    const candidates = cells.filter((cell) =>
      CODE_RE.test(cell) &&
      !looksLikePhone(cell) &&
      !/^\d{4}-\d{2}-\d{2}/.test(cell) &&
      !/^\d{10,}$/.test(cell));
    const freq = new Map();
    for (const cell of candidates) freq.set(cell, (freq.get(cell) || 0) + 1);

    let code = null;
    for (const [cell, count] of freq) {
      if (count > 1) { code = cell; break; }
    }
    if (!code) code = candidates.find((cell) => cell.length >= 6 && /\d/.test(cell)) || candidates[0] || null;
    if (!code) return;

    let price;
    cells.forEach((cell, index) => {
      if (index === 0 || cell === code || !/^\d+$/.test(cell)) return;
      const value = Number(cell);
      if (value > 0 && value < 1_000_000 && (price == null || value > price)) price = value;
    });

    pushRow(rows, code, null, price, defaultProfile);
  }

  /** Kumpulkan voucher dari struktur JSON apa pun: array, objek bersarang, atau map kode -> detail. */
  function collectVoucherRows(node, rows, defaultProfile, depth = 0) {
    if (node == null || depth > 6) return;
    if (Array.isArray(node)) {
      const nonCodeCells = node.filter((item) =>
        item == null ||
        item === '' ||
        typeof item === 'number' ||
        typeof item === 'boolean' ||
        (typeof item === 'string' && (!CODE_RE.test(item.trim()) || /^\d{4}-\d{2}-\d{2}/.test(item))));
      if (node.length >= 4 && nonCodeCells.length >= 2) {
        parsePositionalRow(node, rows, defaultProfile);
        return;
      }
      for (const item of node) {
        if (typeof item === 'string' || typeof item === 'number') {
          if (CODE_RE.test(String(item)) && !looksLikePhone(item)) pushRow(rows, item, null, null, defaultProfile);
        } else {
          collectVoucherRows(item, rows, defaultProfile, depth + 1);
        }
      }
      return;
    }
    if (typeof node !== 'object') return;

    const profile = firstField(node, PROFILE_FIELDS);
    let code = firstField(node, CODE_FIELDS);
    if (code == null && profile != null) code = firstField(node, ['name', 'nama']);

    if (code != null && code !== '') {
      pushRow(rows, code, profile, firstField(node, PRICE_FIELDS), defaultProfile);
      return;
    }

    const keys = Object.keys(node).filter((key) => !key.startsWith('_'));
    const everyValueObject = keys.length > 0 && keys.every((key) => node[key] && typeof node[key] === 'object');
    const everyKeyNumeric = keys.length > 0 && keys.every((key) => /\d/.test(key));
    const keyedByCode = keys.length > 0 &&
      keys.every((key) => CODE_RE.test(key) && !looksLikePhone(key) && !META_KEYS.has(key.toLowerCase())) &&
      (everyValueObject || everyKeyNumeric);
    if (keyedByCode) {
      for (const key of keys) {
        const value = node[key];
        if (value && typeof value === 'object') {
          pushRow(rows, key, firstField(value, PROFILE_FIELDS) || profile,
            firstField(value, PRICE_FIELDS), defaultProfile);
        } else {
          pushRow(rows, key, profile, null, defaultProfile);
        }
      }
      return;
    }

    for (const value of Object.values(node)) {
      collectVoucherRows(value, rows, defaultProfile, depth + 1);
    }
  }

  function parseJsonImport(text, defaultProfile) {
    let parsed;
    try {
      parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch (error) {
      return null;
    }
    const rows = [];
    collectVoucherRows(parsed, rows, defaultProfile);
    return rows;
  }

  function parseImport(text, defaultProfile) {
    const source = String(text || '').replace(/^\uFEFF/, '').trim();
    if (!source) return [];

    if (source.startsWith('{') || source.startsWith('[')) {
      const jsonRows = parseJsonImport(source, defaultProfile);
      if (jsonRows) return jsonRows;
    }

    const rows = [];
    for (const raw of source.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const parts = line.split(/[,;\t]/).map((s) => s.trim());
      pushRow(rows, parts[0], parts[1], parts[2], defaultProfile);
    }
    return rows;
  }

  $('btn-orders').addEventListener('click', async () => {
    state.orderFilters = { q: $('o-q').value.trim(), status: $('o-status').value };
    try {
      const data = await api(`/api/hotspot/admin/orders?${orderQuery()}`);
      state.orders = data.orders || [];
      renderOrders();
    } catch (error) {
      toast(error.message, true);
    }
  });

  $('o-q').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') $('btn-orders').click();
  });

  // ---------------- Dialog tambah voucher ----------------
  const dialog = $('add-dialog');
  $('btn-add-one').addEventListener('click', () => showAddDialog());

  function showAddDialog() {
    renderProfiles();
    $('add-code').value = '';
    $('add-price').value = '';
    dialog.showModal();
    $('add-code').focus();
  }

  $('add-cancel').addEventListener('click', () => dialog.close());

  $('add-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('add-submit');
    button.disabled = true;
    try {
      const priceValue = Number($('add-price').value);
      const body = {
        code: $('add-code').value.trim(),
        profile: $('add-profile').value,
      };
      if (Number.isFinite(priceValue) && priceValue > 0) body.price = priceValue;
      await api('/api/hotspot/admin/vouchers', { method: 'POST', body });
      dialog.close();
      toast('Voucher ditambahkan.');
      await loadAll();
    } catch (error) {
      toast(error.message, true);
    } finally {
      button.disabled = false;
    }
  });

  // ---------------- Mulai ----------------
  checkSession();
})();
