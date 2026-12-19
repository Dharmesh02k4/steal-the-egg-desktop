// Screenshot an arena in a bot match: node tools/shots.mjs <out.png> [arena id] [quality] [camera: x,y,z,tx,ty,tz]
// Needs a production build (npm run build). CHROMIUM_PATH selects the browser.
import { chromium } from 'playwright';
import { preview } from 'vite';

const [out = 'test-results/shot.png', arenaId = 'harbor', quality = 'high', view = ''] = process.argv.slice(2);
const server = await preview({ preview: { host: '127.0.0.1', port: 4191 } });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-dev-shm-usage'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(240000);
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('console', (m) => { if (/Shader Error|WebGL: INVALID|unavailable/.test(m.text())) console.log('CONSOLE', m.text().slice(0, 600)); });
  await page.addInitScript((id) => { try { const p = JSON.parse(localStorage.getItem('egg3d.prefs2') || '{}'); localStorage.setItem('egg3d.prefs2', JSON.stringify({ ...p, arenaId: id })); } catch { /* first run */ } }, arenaId);
  await page.goto(new URL(`/?quality=${quality}&debug=1`, server.resolvedUrls.local[0]).href);
  await page.waitForFunction(() => window.__egg?.store.get().screen === 'menu');
  await page.evaluate(() => window.__egg.actions.quickPlay());
  await page.waitForFunction(() => window.__egg.S()?.view?.frames.length > 1);
  await page.evaluate(() => window.__egg.S().send({ k: 'dbg', op: 'phase', ph: 1 }));
  await page.waitForFunction(() => window.__egg.S()?.view?.phase === 1);
  await page.waitForTimeout(5000);
  if (view) {
    await page.evaluate(async (c) => {
      const { R } = window.__egg;
      window.__egg.freeze = true;
      await new Promise((r) => setTimeout(r, 300));
      R.camera.position.set(c[0], c[1], c[2]); R.camera.lookAt(c[3], c[4], c[5]); R.camera.fov = 55; R.camera.updateProjectionMatrix(); R.camera.updateMatrixWorld();
      R.render(1 / 60, 3); R.render(1 / 60, 3);
      await new Promise(requestAnimationFrame);
    }, view.split(',').map(Number));
  }
  await page.screenshot({ path: out });
  console.log('saved', out, await page.evaluate(() => window.__egg.arena.spec.id));
} finally { await browser.close(); server.httpServer?.close(); }
process.exit(0);
