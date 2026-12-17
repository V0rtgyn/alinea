import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
const COVERAGE_FILE = path.join(DATA_DIR, 'coverage.json');

let cache = null;
let cacheMtime = 0;

export function loadCoverage() {
  try {
    const stat = fs.statSync(COVERAGE_FILE);
    if (cache && stat.mtimeMs === cacheMtime) return cache;
    const parsed = JSON.parse(fs.readFileSync(COVERAGE_FILE, 'utf8'));
    cache = {
      pops: Array.isArray(parsed.pops) ? parsed.pops : [],
      areas: Array.isArray(parsed.areas) ? parsed.areas : [],
      updatedAt: parsed.updatedAt || null,
    };
    cacheMtime = stat.mtimeMs;
    return cache;
  } catch (error) {
    console.error('[coverage] gagal memuat data:', error.message);
    return { pops: [], areas: [], updatedAt: null };
  }
}

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function searchAreas(query, limit = 12) {
  const { areas } = loadCoverage();
  const q = normalize(query);
  if (!q) {
    return areas
      .filter((a) => a.status === 'available')
      .sort((a, b) => (b.popular ? 1 : 0) - (a.popular ? 1 : 0) || a.name.localeCompare(b.name, 'id'))
      .slice(0, limit);
  }
  const tokens = q.split(' ').filter(Boolean);
  return areas
    .map((area) => {
      const hay = normalize(`${area.name} ${area.kecamatan} ${(area.aliases || []).join(' ')}`);
      let score = 0;
      if (hay === q) score += 100;
      if (normalize(area.name).startsWith(q)) score += 40;
      for (const t of tokens) if (hay.includes(t)) score += 10;
      if (tokens.length && tokens.every((t) => hay.includes(t))) score += 25;
      return { area, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.area.name.localeCompare(b.area.name, 'id'))
    .slice(0, limit)
    .map((x) => x.area);
}

export function haversineKm(a, b) {
  const R = 6371.0088;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function checkPoint(lat, lng) {
  const { pops, areas } = loadCoverage();
  const point = { lat, lng };
  const rankedPops = pops
    .map((pop) => ({ ...pop, distanceKm: Math.round(haversineKm(point, pop) * 10) / 10 }))
    .sort((a, b) => a.distanceKm - b.distanceKm);
  const nearest = rankedPops[0] || null;

  let status = 'out';
  let label = 'Belum terjangkau';
  let speed = null;
  if (nearest) {
    if (nearest.distanceKm <= Number(nearest.radiusKm)) {
      status = 'available';
      label = 'Area terjangkau';
      speed = nearest.maxMbps;
    } else if (nearest.distanceKm <= Number(nearest.radiusKm) * 1.8) {
      status = 'survey';
      label = 'Perlu survey lokasi';
      speed = nearest.maxMbps;
    }
  }

  const nearbyAreas = areas
    .map((area) => ({ ...area, distanceKm: Math.round(haversineKm(point, area) * 10) / 10 }))
    .filter((a) => a.distanceKm <= 15)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 6);

  return {
    status,
    label,
    speedMbps: speed,
    nearestPop: nearest,
    nearbyAreas,
    checkedAt: new Date().toISOString(),
  };
}

export function coverageMeta() {
  const { pops, areas, updatedAt } = loadCoverage();
  return {
    updatedAt,
    totalAreas: areas.length,
    availableAreas: areas.filter((a) => a.status === 'available').length,
    pops: pops.length,
    coveragePercent: areas.length ? Math.round((areas.filter((a) => a.status === 'available').length / areas.length) * 100) : 0,
  };
}
