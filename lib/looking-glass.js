import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';

/**
 * Looking Glass publik Alinea Network.
 *
 * Sumber data: Prometheus yang menjadi backend Grafana NOC
 * (https://mrtg.alineanetwork.id). Hanya metrik yang aman untuk publik yang
 * diambil dan dikembalikan: status perangkat, latensi, ketersediaan 24 jam,
 * dan throughput uplink.
 *
 * Data internal seperti alamat IP, CPU/memori, nama interface, versi RouterOS,
 * dan identitas pelanggan tidak pernah dikembalikan ke browser.
 */

const PROMETHEUS_URL = String(process.env.PROMETHEUS_URL || 'http://172.72.4.204:9090').replace(/\/+$/, '');
const QUERY_TIMEOUT_MS = 4500;
const TCP_TIMEOUT_MS = 2200;
const HISTORY_FILE = 'looking-glass-history.json';
const HISTORY_MAX_POINTS = 720;
const HISTORY_RETURN_POINTS = 60;
const CACHE_MS = 30_000;
const STALE_MS = 5 * 60_000;

let cache = { at: 0, payload: null };
let inflight = null;

function escapeLabel(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

async function promQuery(expr) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), QUERY_TIMEOUT_MS);
  try {
    const res = await fetch(`${PROMETHEUS_URL}/api/v1/query?query=${encodeURIComponent(expr)}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`Prometheus HTTP ${res.status}`);
    const body = await res.json();
    if (body?.status !== 'success') throw new Error(body?.error || 'Kueri Prometheus gagal.');
    return Array.isArray(body?.data?.result) ? body.data.result : [];
  } finally {
    clearTimeout(timer);
  }
}

function seriesValue(result) {
  const raw = result?.[0]?.value?.[1];
  if (raw === undefined || raw === null || raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function byLabel(result, label) {
  const map = new Map();
  for (const item of result) {
    const key = item?.metric?.[label];
    if (key && !map.has(key)) map.set(key, item);
  }
  return map;
}

function round(value, digits = 1) {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * Ukur latensi koneksi TCP dari server ke sebuah host (dua percobaan paralel,
 * ambil yang tercepat agar tidak terpengaruh satu paket yang meleset).
 */
function tcpLatency(host, port) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    const started = process.hrtime.bigint();
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(TCP_TIMEOUT_MS);
    socket.once('connect', () => finish(Number(process.hrtime.bigint() - started) / 1e6));
    socket.once('timeout', () => finish(null));
    socket.once('error', () => finish(null));
    socket.connect(port, host);
  });
}

async function measureTcp(host, port) {
  // Resolusi DNS dipisah agar antrean threadpool Node tidak ikut terukur
  // sebagai latensi jaringan saat banyak titik uji berjalan bersamaan.
  let address = host;
  if (!net.isIP(host)) {
    try {
      const list = await dns.resolve4(host);
      if (list.length) address = list[0];
    } catch {
      address = host;
    }
  }
  const [first, second] = await Promise.all([tcpLatency(address, port), tcpLatency(address, port)]);
  if (first === null) return second;
  if (second === null) return first;
  return Math.min(first, second);
}

let historyCache = null;
let historyCacheFile = null;

async function loadHistory(dataDir) {
  const file = path.join(dataDir, HISTORY_FILE);
  if (historyCache && historyCacheFile === file) return historyCache;
  try {
    const raw = JSON.parse(await fs.readFile(file, 'utf8'));
    const targets = {};
    for (const [id, points] of Object.entries(raw?.targets || {})) {
      if (!Array.isArray(points)) continue;
      targets[id] = points
        .filter((point) => Array.isArray(point) && Number.isFinite(point[0]))
        .slice(-HISTORY_MAX_POINTS)
        .map((point) => [point[0], Number.isFinite(point[1]) ? point[1] : null]);
    }
    historyCache = targets;
  } catch {
    historyCache = {};
  }
  historyCacheFile = file;
  return historyCache;
}

async function saveHistory(dataDir, targets) {
  const file = path.join(dataDir, HISTORY_FILE);
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    await fs.writeFile(tmp, JSON.stringify({ updatedAt: new Date().toISOString(), targets }), 'utf8');
    await fs.rename(tmp, file);
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    console.error('[looking-glass] gagal menyimpan riwayat latensi:', error?.message || error);
  }
}

/**
 * Catat satu titik latensi per target, maksimal sekali per menit, lalu
 * kembalikan riwayat terbaru untuk ditampilkan sebagai grafik.
 */
async function recordHistory(dataDir, internet) {
  const targets = await loadHistory(dataDir);
  const now = Math.floor(Date.now() / 1000);
  for (const item of internet) {
    const points = targets[item.id] || (targets[item.id] = []);
    const last = points[points.length - 1];
    if (last && now - last[0] < 55) continue;
    const value = Number.isFinite(item.latencyMs) ? Math.round(item.latencyMs * 10) / 10 : null;
    points.push([now, value]);
    if (points.length > HISTORY_MAX_POINTS) points.splice(0, points.length - HISTORY_MAX_POINTS);
  }
  const ids = new Set(internet.map((item) => item.id));
  for (const id of Object.keys(targets)) {
    if (!ids.has(id)) delete targets[id];
  }
  await saveHistory(dataDir, targets);
  return targets;
}

function normalizeConfig(raw) {
  const nodes = (Array.isArray(raw?.nodes) ? raw.nodes : [])
    .slice(0, 12)
    .map((node) => ({
      id: String(node?.id || '').slice(0, 40),
      name: String(node?.name || '').slice(0, 80),
      role: String(node?.role || '').slice(0, 40),
      device: String(node?.device || '').slice(0, 80),
    }))
    .filter((node) => node.id && node.name && node.device);

  const internet = (Array.isArray(raw?.internet) ? raw.internet : [])
    .slice(0, 16)
    .map((target) => {
      const instance = String(target?.instance || '').slice(0, 80);
      const host = String(target?.host || instance).slice(0, 120);
      const port = Number(target?.port);
      return {
        id: String(target?.id || '').slice(0, 40),
        name: String(target?.name || '').slice(0, 60),
        role: String(target?.role || '').slice(0, 60),
        instance,
        host,
        port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 443,
        probe: target?.probe === 'tcp' ? 'tcp' : 'ping',
      };
    })
    .filter((target) => target.id && target.name && (target.host || target.instance));

  const uplinkRouter = String(raw?.uplink?.router || '').slice(0, 80);
  const uplinkInterface = String(raw?.uplink?.interface || '').slice(0, 120);

  return {
    grafanaUrl: /^https:\/\//i.test(String(raw?.grafanaUrl || ''))
      ? String(raw.grafanaUrl).slice(0, 200)
      : 'https://mrtg.alineanetwork.id',
    nodes,
    internet,
    uplink: uplinkRouter && uplinkInterface ? { router: uplinkRouter, interface: uplinkInterface } : null,
  };
}

async function loadConfig(dataDir) {
  const file = path.join(dataDir, 'looking-glass.json');
  const raw = JSON.parse(await fs.readFile(file, 'utf8'));
  return normalizeConfig(raw);
}

function unavailable(message, source) {
  return {
    ok: true,
    available: false,
    updatedAt: new Date().toISOString(),
    source,
    message,
    summary: {
      status: 'unavailable',
      nodesUp: 0,
      nodesTotal: 0,
      latencyMs: null,
      availability24h: null,
      throughput: { inMbps: null, outMbps: null },
    },
    nodes: [],
    internet: [],
  };
}

async function collect(dataDir) {
  const config = await loadConfig(dataDir);
  const source = { name: 'Grafana NOC', url: config.grafanaUrl };

  const uplinkExpr = config.uplink
    ? {
        in: `rate(mktxp_interface_rx_byte_total{routerboard_name="${escapeLabel(config.uplink.router)}", name="${escapeLabel(config.uplink.interface)}"}[5m]) * 8 / 1000000`,
        out: `rate(mktxp_interface_tx_byte_total{routerboard_name="${escapeLabel(config.uplink.router)}", name="${escapeLabel(config.uplink.interface)}"}[5m]) * 8 / 1000000`,
      }
    : null;

  const tasks = [
    promQuery('probe_success{job="ping"}'),
    promQuery('probe_icmp_duration_seconds{job="ping", phase="rtt"}'),
    promQuery('avg_over_time(probe_success{job="ping"}[24h])'),
    uplinkExpr ? promQuery(uplinkExpr.in) : Promise.resolve([]),
    uplinkExpr ? promQuery(uplinkExpr.out) : Promise.resolve([]),
  ];

  const probeTargets = config.internet.filter((target) => target.probe === 'tcp' && target.host);
  const probeTasks = probeTargets.map((target) => measureTcp(target.host, target.port));

  const settled = await Promise.allSettled([...tasks, ...probeTasks]);
  const value = (index) => (settled[index].status === 'fulfilled' ? settled[index].value : []);
  const anySuccess = settled.slice(0, tasks.length).some((item) => item.status === 'fulfilled');
  const probeValue = (target) => {
    const index = tasks.length + probeTargets.indexOf(target);
    return settled[index]?.status === 'fulfilled' ? settled[index].value : null;
  };

  const statusMap = byLabel(value(0), 'device');
  const rttMap = byLabel(value(1), 'device');
  const availabilityMap = byLabel(value(2), 'device');
  const instanceStatusMap = byLabel(value(0), 'instance');
  const instanceRttMap = byLabel(value(1), 'instance');
  const instanceAvailabilityMap = byLabel(value(2), 'instance');

  const nodes = config.nodes.map((node) => {
    const online = seriesValue([statusMap.get(node.device)]);
    const rtt = seriesValue([rttMap.get(node.device)]);
    const availability = seriesValue([availabilityMap.get(node.device)]);
    return {
      id: node.id,
      name: node.name,
      role: node.role,
      online: online === null ? null : online >= 1,
      latencyMs: round(rtt === null ? null : rtt * 1000, 1),
      availability24h: round(availability === null ? null : availability * 100, 2),
    };
  });

  const internet = config.internet.map((target) => {
    if (target.probe === 'tcp') {
      const rtt = probeValue(target);
      return {
        id: target.id,
        name: target.name,
        role: target.role || 'Layanan populer',
        online: rtt === null ? false : true,
        latencyMs: round(rtt, 1),
        availability24h: null,
      };
    }
    const online = seriesValue([instanceStatusMap.get(target.instance)]);
    const rtt = seriesValue([instanceRttMap.get(target.instance)]);
    const availability = seriesValue([instanceAvailabilityMap.get(target.instance)]);
    return {
      id: target.id,
      name: target.name,
      role: target.role || 'Titik uji publik',
      online: online === null ? null : online >= 1,
      latencyMs: round(rtt === null ? null : rtt * 1000, 1),
      availability24h: round(availability === null ? null : availability * 100, 2),
    };
  });

  if (!anySuccess) {
    return unavailable('Monitoring NOC sedang tidak dapat dihubungi.', source);
  }

  const history = await recordHistory(dataDir, internet);
  for (const item of internet) {
    item.history = (history[item.id] || []).slice(-HISTORY_RETURN_POINTS);
  }

  const nodesWithData = nodes.filter((node) => node.online !== null);
  const internetWithData = internet.filter((target) => target.online !== null);
  const nodesUp = nodesWithData.filter((node) => node.online).length;
  const allOnline = [...nodesWithData, ...internetWithData].every((item) => item.online);

  const latencies = [...nodesWithData, ...internetWithData]
    .map((item) => item.latencyMs)
    .filter((item) => Number.isFinite(item));
  const availabilities = nodesWithData
    .map((item) => item.availability24h)
    .filter((item) => Number.isFinite(item));

  const upIn = seriesValue(value(3));
  const upOut = seriesValue(value(4));

  return {
    ok: true,
    available: true,
    updatedAt: new Date().toISOString(),
    source,
    note: 'Hanya metrik publik. Latensi layanan populer diukur dengan koneksi TCP dari NOC Majalengka; data internal dan data pelanggan tidak ditampilkan.',
    summary: {
      status: allOnline ? 'normal' : 'degraded',
      nodesUp,
      nodesTotal: nodesWithData.length,
      latencyMs: latencies.length
        ? round(latencies.reduce((sum, item) => sum + item, 0) / latencies.length, 1)
        : null,
      availability24h: availabilities.length
        ? round(availabilities.reduce((sum, item) => sum + item, 0) / availabilities.length, 2)
        : null,
      throughput: {
        inMbps: round(upIn, 1),
        outMbps: round(upOut, 1),
      },
    },
    nodes,
    internet,
  };
}

let sampler = null;

function ensureSampler(dataDir) {
  if (sampler) return;
  // Sapuan mandiri tiap menit agar grafik tetap terisi walau tidak ada pengunjung.
  sampler = setInterval(() => {
    getLookingGlass(dataDir).catch(() => {});
  }, 60_000);
  sampler.unref?.();
}

export async function getLookingGlass(dataDir) {
  ensureSampler(dataDir);
  const now = Date.now();
  if (cache.payload && now - cache.at < CACHE_MS) {
    return { ...cache.payload, cached: true };
  }

  if (!inflight) {
    inflight = collect(dataDir)
      .then((payload) => {
        cache = { at: Date.now(), payload };
        return payload;
      })
      .catch((error) => {
        if (cache.payload && Date.now() - cache.at < STALE_MS) {
          return { ...cache.payload, cached: true, stale: true };
        }
        console.error('[looking-glass]', error?.message || error);
        return unavailable('Data monitoring belum tersedia. Coba beberapa saat lagi.', {
          name: 'Grafana NOC',
          url: 'https://mrtg.alineanetwork.id',
        });
      })
      .finally(() => {
        inflight = null;
      });
  }

  return inflight;
}
