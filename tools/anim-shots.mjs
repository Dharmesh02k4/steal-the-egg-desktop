// Render the animation states to PNG strips for review: node tools/anim-shots.mjs <out dir>
// Needs a production build (npm run build). CHROMIUM_PATH selects the browser.
import { chromium } from 'playwright';
import { preview } from 'vite';
import fs from 'node:fs';

const out = process.argv[2] || 'test-results/anim';
fs.mkdirSync(out, { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1', port: 4188 } });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-dev-shm-usage'] });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 520 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(180000);
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto(new URL('/?quality=medium&debug=1', server.resolvedUrls.local[0]).href);
  await page.waitForFunction(() => window.__egg?.store.get().screen === 'menu');
  await page.evaluate(() => window.__egg.actions.quickPlay());
  await page.waitForFunction(() => window.__egg.S()?.view?.frames.length > 1);
  await page.evaluate(() => window.__egg.S().send({ k: 'dbg', op: 'phase', ph: 1 }));
  await page.waitForFunction(() => window.__egg.S()?.view?.phase === 1);
  await page.waitForTimeout(1500);
  const states = {
    idle: { speed: 0 }, walk: { speed: 1.2, forward: 1.2 }, run: { speed: 4.5, forward: 4.5 }, sprint: { speed: 7.5, forward: 7.5, sprint: true },
    strafe: { speed: 4.5, forward: 0, lateral: 4.5 }, back: { speed: 4.5, forward: -4.5 }, air: { speed: 3, forward: 3, air: 1, vy: 4 }, fall: { speed: 3, forward: 3, air: 1, vy: -12 },
    carry: { speed: 4, forward: 4, carry: true }, aim: { speed: 0, aiming: true, gun: true, aimPitch: .1 }, crawl: { crawl: true, crawlSpeed: 1, speed: 1 },
    mantle: { mantle: .5, speed: 0 }, interact: { interact: true, speed: 0 }, win: { emote: 'win', speed: 0 }, lose: { emote: 'lose', speed: 0 }, transform: { emote: 'transform', speed: 0 },
    stuck: { stuck: true, speed: 0 }, blind: { blind: true, speed: 0 },
  };
  for (const [name, st] of Object.entries(states)) {
    // Freeze the game loop's view of the scene: pose four rigs at four moments of the state, side by side.
    await page.evaluate(async ({ st }) => {
      const { R, anim } = window.__egg;
      const rigs = R.scene.children.filter((o) => o.isSkinnedMesh).slice(0, 4);
      R.scene.traverse((o) => { if (o.isPoints || o.isSprite) o.visible = false; });
      window.__egg.freeze = true;
      rigs.forEach((mesh, i) => {
        const rig = mesh.userData.rig;
        mesh.visible = true; mesh.position.set((i - 1.5) * 1.5, 5, 30); mesh.rotation.y = i < 2 ? Math.PI * .5 : Math.PI * .15;
        for (let f = 0; f < 50 + i * 7; f++) anim.pose(rig, { actAge: 1, seed: 0, ...st }, f / 60, 1 / 60);
      });
      R.camera.position.set(0, 6.1, 35.5); R.camera.lookAt(0, 5.9, 30); R.camera.fov = 50; R.camera.updateProjectionMatrix(); R.camera.updateMatrixWorld();
      R.render(1 / 60, 1);
      await new Promise(requestAnimationFrame);
    }, { st });
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log(name);
  }
} finally { await browser.close(); server.httpServer?.close(); }
process.exit(0);
