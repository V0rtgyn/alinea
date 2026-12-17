import puppeteer from 'puppeteer-core';
import { spawn } from 'child_process';
import { once } from 'events';
import fs from 'fs';
import path from 'path';

const ROOT = '/root/alinea/promo';
const OUT = path.join(ROOT, 'out', 'video');
fs.mkdirSync(OUT, { recursive: true });
const v = +(process.argv[2] || 1);
const DUR = +(process.argv[3] || 40);
const test = !!process.argv[3];
const frameDir = path.join('/tmp', `alinea-frames-${v}-${Date.now()}`);
fs.mkdirSync(frameDir, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: '/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--force-color-profile=srgb', '--font-render-hinting=none', '--allow-file-access-from-files', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
await page.goto(`file://${ROOT}/video.html?v=${v}`, { waitUntil: 'networkidle0' });
await page.waitForFunction('window.__ready === true', { timeout: 30000 });

const client = await page.target().createCDPSession();
const frames = [];
let lastAck = 0;
client.on('Page.screencastFrame', async (ev) => {
  const i = frames.length;
  frames.push({ file: path.join(frameDir, `f${String(i).padStart(5, '0')}.jpg`), ts: ev.metadata.timestamp });
  fs.writeFileSync(frames[i].file, Buffer.from(ev.data, 'base64'));
  try { await client.send('Page.screencastFrameAck', { sessionId: ev.sessionId }); } catch {}
});

await client.send('Page.startScreencast', { format: 'jpeg', quality: 95, maxWidth: 1080, maxHeight: 1920, everyNthFrame: 1 });
await page.evaluate((dur) => {
  const start = performance.now();
  function loop(now) {
    const t = (now - start) / 1000;
    window.renderFrame(t);
    if (t < dur) requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}, DUR + 0.4);
await new Promise(r => setTimeout(r, (DUR + 0.8) * 1000));
await client.send('Page.stopScreencast');
await browser.close();

console.log(`v${v} captured ${frames.length} frames over ~${DUR}s`);
if (frames.length < 10) throw new Error('too few frames');

// concat list with real timestamps
const t0 = frames[0].ts;
const list = [];
for (let i = 0; i < frames.length; i++) {
  const a = frames[i].ts - t0;
  const b = i + 1 < frames.length ? frames[i + 1].ts - t0 : DUR;
  const d = Math.max(0.008, Math.min(0.2, b - a));
  list.push(`file '${frames[i].file}'`, `duration ${d.toFixed(4)}`);
}
list.push(`file '${frames[frames.length - 1].file}'`);
const listFile = path.join(frameDir, 'list.txt');
fs.writeFileSync(listFile, list.join('\n'));

const outFile = path.join(OUT, `Alinea-Promo-AkhirTahun-2026-Video-0${v}${test ? '-test' : ''}.mp4`);
const ff = spawn('ffmpeg', [
  '-y', '-hide_banner', '-loglevel', 'error',
  '-f', 'concat', '-safe', '0', '-i', listFile,
  '-i', path.join(ROOT, 'assets', 'audio.wav'),
  '-map', '0:v:0', '-map', '1:a:0',
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', '30',
  '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart',
  '-t', String(DUR), outFile,
], { stdio: ['ignore', 'inherit', 'inherit'] });
await once(ff, 'close');
fs.rmSync(frameDir, { recursive: true, force: true });
console.log(`v${v} done ${(fs.statSync(outFile).size / 1048576).toFixed(1)}MB`);
