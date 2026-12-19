// Runs the benchmark pages in headless Chromium and prints one JSON line per mode. Also saves screenshots.
import { chromium } from '/home/user/steal-the-egg/node_modules/playwright/index.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const R = '/tmp/claude-0/s/479615911962/scratchpad/research';
const roots = { '/three/': `${R}/pk/three187/package/`, '/pp/': '/home/user/steal-the-egg/node_modules/postprocessing/build/', '/n8ao/': `${R}/pk/n8ao/package/dist/`, '/': `${R}/gpu-test/site/` };
const types = { '.js': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); let file = null;
  for (const [pre, dir] of Object.entries(roots)) if (u.pathname.startsWith(pre)) { file = path.join(dir, u.pathname.slice(pre.length)); if (!file.startsWith(dir)) file = null; break; }
  if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.statusCode = 404; return res.end('nf'); }
  res.setHeader('content-type', types[path.extname(file)] || 'application/octet-stream'); fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const modes = (process.env.MODES || 'webgl.html?post=none,webgl.html?post=pmndrs,webgpu.html?post=none,webgpu.html?post=basic,webgpu.html?backend=webgl&post=none,webgpu.html?backend=webgl&post=basic').split(',');
const size = process.env.SIZE || '844x390', [w, h] = size.split('x').map(Number);
const args = (process.env.FLAGS ?? '--enable-unsafe-webgpu').split(' ').filter(Boolean);
const browser = await chromium.launch({ executablePath: process.env.EXE || '/opt/pw-browsers/chromium_headless_shell', args });
console.log('chromium', browser.version(), 'flags', args.join(' '), 'renderer env', process.env.CHROMIUM_WEBGL_RENDERER);
for (const m of modes) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const logs = [];
  page.on('console', (msg) => { if (['error', 'warning'].includes(msg.type())) logs.push(msg.text().slice(0, 260)); });
  page.on('pageerror', (e) => logs.push('PAGEERROR ' + String(e).slice(0, 300)));
  const t0 = Date.now();
  try {
    await page.goto(`${base}/${m}${m.includes('?') ? '&' : '?'}w=${w}&h=${h}`);
    await page.waitForFunction(() => window.__result, null, { timeout: +process.env.TIMEOUT || 240000 });
    const r = await page.evaluate(() => window.__result);
    const shot = `${R}/gpu-test/shots/${m.replace(/[^a-z0-9]+/gi, '_')}_${size}.png`;
    fs.mkdirSync(path.dirname(shot), { recursive: true });
    await page.screenshot({ path: shot });
    console.log(JSON.stringify({ ...r, wallMs: Date.now() - t0, logs: [...new Set(logs)].slice(0, 6), shot: path.basename(shot) }));
  } catch (e) { console.log(JSON.stringify({ mode: m, fail: String(e).slice(0, 300), logs: [...new Set(logs)].slice(0, 8) })); }
  await page.close();
}
await browser.close(); server.close();
