import puppeteer from 'puppeteer-core';
import fs from 'fs';
import path from 'path';

const CHROME = '/bin/google-chrome';
const ROOT = path.resolve('/root/alinea/promo');
const OUT = path.join(ROOT, 'out');
const which = process.argv[2] || 'all';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function overflowInfo(page, sel) {
  return page.evaluate((sel) => {
    const p = document.querySelector(sel);
    const f = p.querySelector('footer');
    const pr = p.getBoundingClientRect();
    const fr = f.getBoundingClientRect();
    const kids = [...p.querySelectorAll('main *')].map(e => e.getBoundingClientRect());
    const maxBottom = Math.max(...kids.map(r => r.bottom));
    return { pageH: Math.round(pr.height), footerTop: Math.round(fr.top - pr.top), maxMainBottom: Math.round(maxBottom - pr.top), overlap: maxBottom > fr.top + 1 };
  }, sel);
}

async function renderBrochure(browser, v) {
  const page = await browser.newPage();
  await page.setViewport({ width: 794, height: 1123, deviceScaleFactor: 3.125 });
  await page.goto(`file://${ROOT}/brochure.html?v=${v}`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => document.fonts.ready);
  await sleep(300);
  const ov = await overflowInfo(page, '#page');
  console.log(`brosur v${v}`, JSON.stringify(ov));
  const el = await page.$('#page');
  const dir = path.join(OUT, 'brosur', 'A4');
  fs.mkdirSync(dir, { recursive: true });
  await el.screenshot({ path: path.join(dir, `Alinea-Promo-AkhirTahun-2026-Brosur-0${v}.png`) });
  await page.pdf({ path: path.join(dir, `Alinea-Promo-AkhirTahun-2026-Brosur-0${v}.pdf`), printBackground: true, preferCSSPageSize: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  await page.close();
}

async function renderStatus(browser, v) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
  await page.goto(`file://${ROOT}/status.html?v=${v}`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => document.fonts.ready);
  await sleep(300);
  const ov = await overflowInfo(page, '#page');
  console.log(`status v${v}`, JSON.stringify(ov));
  const el = await page.$('#page');
  const dir = path.join(OUT, 'brosur', 'Status-WA');
  fs.mkdirSync(dir, { recursive: true });
  await el.screenshot({ path: path.join(dir, `Alinea-Promo-AkhirTahun-2026-StatusWA-0${v}.png`) });
  await page.close();
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--force-color-profile=srgb', '--font-render-hinting=none', '--allow-file-access-from-files'],
});
try {
  for (let v = 1; v <= 5; v++) {
    if (which === 'all' || which === 'brosur') await renderBrochure(browser, v);
    if (which === 'all' || which === 'status') await renderStatus(browser, v);
  }
} finally {
  await browser.close();
}
