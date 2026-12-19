// Launch the desktop shell against the production build and check the game boots: npm run build && npm run test:desktop
// On Linux without a display run it under xvfb-run. Root needs ELECTRON_ARGS=--no-sandbox.
import assert from 'node:assert/strict';
import { _electron } from 'playwright';

const app = await _electron.launch({ args: ['.', ...(process.env.ELECTRON_ARGS || '').split(' ').filter(Boolean), '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], env: { ...process.env, EGG_SERVER_URL: 'wss://example.invalid' } });
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.waitForFunction(() => window.__egg?.store.get().screen === 'menu');
  const info = await page.evaluate(() => ({ origin: location.origin, desktop: window.eggDesktop, node: typeof process, gl: !!window.__egg.R.renderer.getContext() }));
  assert.equal(info.origin, 'app://game');
  assert.deepEqual([info.desktop.desktop, info.desktop.serverUrl, info.node, info.gl], [true, 'wss://example.invalid', 'undefined', true]);
  await page.evaluate(() => window.__egg.actions.quickPlay());
  await page.waitForFunction(() => window.__egg.S()?.view?.frames.length > 1);
  assert.deepEqual(errors, []);
  console.log('desktop shell ok', info);
} finally { await app.close(); }
