// Run against a production build using npm run test:render, or pass the URL of
// another local build as an argument to compare the same eight-player scene.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';

const server = process.argv[2] ? null : await preview({ preview: { host: '127.0.0.1', port: 4173 } });
const url = process.argv[2] ?? server.resolvedUrls.local[0];
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage({
    viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2,
  });
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (/THREE.WebGLProgram: Shader Error|WebGL: INVALID|CONTEXT_LOST/.test(msg.text())) errors.push(msg.text());
  });
  await page.goto(new URL('/?quality=low&debug=1', url).href);
  await page.waitForFunction(() => window.__egg?.store.get().screen === 'menu');
  if (!process.argv[2]) {
    const box = await page.locator('.menuCol').boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= 390, 'landscape menu fits');
    await page.getByRole('button', { name: /Quick Play/ }).tap();
  } else {
    await page.evaluate(() => window.__egg.actions.quickPlay());
  }
  await page.waitForFunction(() => window.__egg.S()?.view?.frames.length === 8);
  const phase = async (ph) => {
    await page.evaluate((ph) => window.__egg.S().send({ k: 'dbg', op: 'phase', ph }), ph);
    await page.waitForFunction((ph) => window.__egg.S()?.view?.phase === ph, ph);
  };
  await phase(1);
  if (!process.argv[2]) {
    await page.waitForFunction(() => window.__egg.input.enabled);
    const taps = await page.evaluate(() => {
      const input = window.__egg.input;
      const target = document.querySelector('[data-btn="JUMP"]');
      const t = new Touch({ identifier: 7, target, clientX: 700, clientY: 325 });
      for (const type of ['touchstart', 'touchend']) {
        target.dispatchEvent(new TouchEvent(type, { changedTouches: [t], bubbles: true }));
      }
      return [false, true, true].map((consume) => input.sample({}, consume).b & 1);
    });
    assert.deepEqual(taps, [1, 1, 0], 'a quick touch survives a HUD read and fires exactly once');
    await page.getByRole('button', { name: 'Match menu' }).tap();
    await page.getByRole('button', { name: 'Resume' }).tap();
    await page.waitForFunction(() => window.__egg.input.enabled);
  }

  // Isolate opaque geometry and postprocessing from random particles, bot
  // movement and varying camera angles. Force completion with a one-pixel read.
  const result = await page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    const { R } = window.__egg;
    R.setAdaptive?.(false);
    const gl = R.renderer.getContext(), pixel = new Uint8Array(4);
    const rigs = R.scene.children.filter((o) => o.isSkinnedMesh);
    R.camera.position.set(0, 8.5, 50);
    R.camera.lookAt(0, 5, 22);
    R.camera.fov = 70;
    R.camera.updateProjectionMatrix();
    R.camera.updateMatrixWorld();
    rigs.forEach((rig, i) => {
      rig.visible = true;
      rig.position.set((i % 4 - 1.5) * .87, 5, 44 - Math.floor(i / 4) * 15);
      rig.rotation.y = Math.PI;
    });
    R.scene.traverse((o) => {
      if (o.isPoints || o.isSprite || o.material?.transparent) o.visible = false;
    });
    const samples = [];
    for (let i = 0; i < 15; i++) {
      const start = performance.now();
      R.render(1 / 60, i / 60);
      gl.readPixels(421, 195, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      if (i >= 4) samples.push(Math.round(performance.now() - start));
    }
    const { calls, triangles } = R.renderer.info.render;
    return {
      size: [gl.drawingBufferWidth, gl.drawingBufferHeight], players: rigs.length,
      calls, triangles, medianMs: samples.sort((a, b) => a - b)[5], error: gl.getError(),
    };
  });
  console.log('Mobile Low, fixed camera, SwiftShader', result);
  assert.equal(result.players, 8);
  assert.deepEqual(result.size, [844, 390]);
  assert.equal(result.error, 0);
  if (!process.argv[2]) {
    assert.ok(result.triangles > 0 && result.triangles < 150000);
    await phase(3);
    await page.waitForFunction(() => window.__egg.store.get().cinematic);
    await phase(4);
    await page.evaluate(() => window.__egg.S().send({ k: 'dbg', op: 'time', t: 95 }));
    await page.waitForFunction(() => window.__egg.F.ship.visible && window.__egg.F.beam.visible);
    await page.evaluate(() => window.__egg.actions.leave());
    await page.waitForFunction(() => window.__egg.store.get().screen === 'menu');
    // Exercise a full desktop viewport with automatic settings and the real
    // Solo worker. Include a vault deposit and the first combat materials.
    await page.close();
    const laptop = await browser.newPage({ viewport: { width: 1920, height: 870 } });
    laptop.setDefaultTimeout(120000);
    laptop.on('pageerror', (e) => errors.push(e.message));
    await laptop.addInitScript(() => {
      Object.defineProperty(navigator, 'hardwareConcurrency', { value: 8 });
      Object.defineProperty(navigator, 'deviceMemory', { value: 8 });
    });
    await laptop.goto(new URL('/?debug=1', url).href);
    await laptop.getByRole('button', { name: /Quick Play/ }).click();
    await laptop.waitForFunction(() => window.__egg.S()?.view?.frames.length === 8);
    await laptop.evaluate(() => window.__egg.S().send({ k: 'dbg', op: 'phase', ph: 1 }));
    await laptop.waitForFunction(() => window.__egg.S().view.phase === 1 && window.__egg.input.enabled);
    const programs = await laptop.evaluate(async () => {
      const { S, R, arena } = window.__egg;
      await new Promise(requestAnimationFrame);
      const v = arena.vaults[0];
      S().send({ k: 'dbg', op: 'pos', x: v.x, y: 5, z: v.z });
      S().send({ k: 'dbg', op: 'egg' });
      S().send({ k: 'dbg', op: 'fx', fx: 0, dur: 3 });
      return R.renderer.info.programs.length;
    });
    await laptop.waitForFunction(() => document.querySelector('#announceTxt')?.textContent === 'Egg delivered!');
    await laptop.keyboard.down('w');
    const desktop = await laptop.evaluate(async () => {
      const { R, S } = window.__egg;
      for (let i = 0; i < 10; i++) await new Promise(requestAnimationFrame);
      const gl = R.renderer.getContext();
      return {
        quality: R.quality, size: [gl.drawingBufferWidth, gl.drawingBufferHeight], scale: R.scale,
        score: S().view.score.A, programs: R.renderer.info.programs.length, error: gl.getError(),
      };
    });
    await laptop.keyboard.up('w');
    console.log('Desktop Solo, automatic quality and egg delivery', desktop);
    assert.equal(desktop.quality, 'low');
    assert.ok(desktop.score > 0);
    assert.ok(desktop.size[0] * desktop.size[1] <= 960000);
    assert.ok(desktop.scale >= .6 && desktop.scale <= 1);
    assert.equal(desktop.programs, programs, 'no new shader programs during delivery or glue');
    assert.equal(desktop.error, 0);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server?.close();
}
