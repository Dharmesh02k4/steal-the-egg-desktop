// Exercise real browser joins, the module worker and the same-origin
// BroadcastChannel fallback without contacting a signalling server.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 4169 } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const context = await browser.newContext();
  await context.addInitScript(() => { window.RTCPeerConnection = undefined; });
  const url = server.resolvedUrls.local[0];
  const clients = await Promise.all(Array.from({ length: 4 }, async () => {
    const page = await context.newPage();
    await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body: '<title>Room test</title>' }));
    await page.goto(url);
    await page.evaluate(async () => {
      const { openSession } = await import('/src/client/session.js');
      window.join = (options) => {
        window.room = openSession({ ...options, mode: 'online', onFail: (why) => { window.failure = why; } });
      };
    });
    return page;
  }));
  const [host, guest] = clients;
  for (const size of [1, 2]) {
    const players = clients.slice(0, size * 2);
    await host.evaluate(() => window.join({ create: true, name: 'Host', arenaId: 'jungle', teamSize: 4 }));
    await host.waitForFunction(() => window.room.table?.phase === 'lobby');
    const code = await host.evaluate(() => window.room.code);
    await guest.evaluate((code) => window.join({ name: 'P1', code }), code);
    await guest.waitForFunction(() => window.room.table?.arenaId === 'jungle');
    await host.evaluate((teamSize) => window.room.send({ k: 'settings', arenaId: 'cedar', teamSize }), size);
    for (let i = 2; i < players.length; i++) {
      await players[i].evaluate(({ i, code }) => window.join({ code, name: 'P' + i }), { i, code });
    }
    for (const p of players.slice(1)) {
      await p.waitForFunction((n) => window.room.table?.teamSize === n, size);
      await p.evaluate(() => window.room.send({ k: 'ready', on: true }));
    }
    await host.waitForFunction((n) => window.room.table.people.filter((p) => p?.ready).length === n, players.length);
    await host.evaluate(() => window.room.send({ k: 'start' }));
    const seats = new Set();
    for (const p of players) {
      await p.waitForFunction(() => window.room.view?.tick > 1);
      const snapshot = await p.evaluate(() => {
        const s = window.room;
        return [s.me, s.table.arenaId, s.view.frames.length, s.view.eggs.length, s.table.lineup.some((p) => p.bot), window.failure];
      });
      seats.add(snapshot.shift());
      assert.deepEqual(snapshot, ['cedar', size * 2, size, false, undefined]);
    }
    assert.equal(seats.size, players.length);
    console.log(size + 'v' + size + ' passed with ' + seats.size + ' browser tabs');
    for (const p of [...players].reverse()) await p.evaluate(() => window.room.close());
  }
} finally {
  await browser?.close();
  await server.close();
}
