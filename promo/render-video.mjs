import puppeteer from 'puppeteer-core';
import { spawn } from 'child_process';
import { once } from 'events';
import fs from 'fs';
import path from 'path';

const ROOT = '/root/alinea/promo';
const OUT = path.join(ROOT, 'out', 'video');
fs.mkdirSync(OUT, { recursive: true });
const v = +(process.argv[2] || 1);
const FPS = 30, DUR = +(process.argv[3] || 40), FRAMES = FPS * DUR;

const browser = await puppeteer.launch({
  executablePath: '/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--force-color-profile=srgb', '--font-render-hinting=none', '--allow-file-access-from-files', '--disable-background-timer-throttling'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
await page.goto(`file://${ROOT}/video.html?v=${v}`, { waitUntil: 'networkidle0' });
await page.waitForFunction('window.__ready === true', { timeout: 30000 });

const outFile = path.join(OUT, `Alinea-Promo-AkhirTahun-2026-Video-0${v}${process.argv[3] ? '-test' : ''}.mp4`);
const ff = spawn('ffmpeg', [
  '-y', '-hide_banner', '-loglevel', 'error',
  '-f', 'image2pipe', '-vcodec', 'mjpeg', '-framerate', String(FPS), '-i', '-',
  '-i', path.join(ROOT, 'assets', 'audio.wav'),
  '-i', path.join(ROOT, 'assets', 'jingle.wav'),
  '-filter_complex', '[1:a]volume=0.85[amb];[2:a]volume=0.72[jin];[amb][jin]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.92[mix]',
  '-map', '0:v:0', '-map', '[mix]',
  '-c:v', 'libx264', '-preset', 'medium', '-threads', '4', '-crf', '18', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart',
  '-r', String(FPS), outFile,
], { stdio: ['pipe', 'inherit', 'inherit'] });

const t0 = Date.now();
for (let i = 0; i < FRAMES; i++) {
  await page.evaluate((t) => window.renderFrame(t), i / FPS);
  const buf = await page.screenshot({ type: 'jpeg', quality: 94, optimizeForSpeed: true, captureBeyondViewport: false });
  if (!ff.stdin.write(buf)) await once(ff.stdin, 'drain');
  if (i % 100 === 0) console.log(`v${v} frame ${i}/${FRAMES} ${(Date.now() - t0) / 1000}s`);
}
ff.stdin.end();
await once(ff, 'close');
await browser.close();
const stat = fs.statSync(outFile);
console.log(`v${v} done ${(stat.size / 1048576).toFixed(1)}MB in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
