// Dedicated game server: hosts the same rooms the browser host runs, over WebSocket.
//   node server/index.js            PORT (8787), ORIGINS (comma list, empty = any), MAX_ROOMS (200), STATIC_DIR (dist)
// Clients connect to ws(s)://host/rooms/<CODE> and speak the room protocol unchanged.
import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { webcrypto } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { createRoom, SEATS } from '../src/engine/createRoom.js';

globalThis.crypto ??= webcrypto;
const CODE = /^[A-HJ-NP-Z2-9]{6}$/, MAX_FRAME = 24000, FIRST_MESSAGE_MS = 9000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.webp': 'image/webp', '.bin': 'application/octet-stream', '.woff2': 'font/woff2', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };

export function startServer({ port = 8787, host = '0.0.0.0', origins = [], maxRooms = 200, staticDir = null, log = console.log } = {}) {
  const rooms = new Map();          // code -> { room, sockets: Map<id, ws>, born }
  let serial = 0;
  const root = staticDir && existsSync(staticDir) ? resolve(staticDir) : null;

  const server = http.createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/health') {
      let players = 0;
      for (const r of rooms.values()) players += r.sockets.size;
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      return res.end(JSON.stringify({ ok: true, rooms: rooms.size, players, uptime: Math.round(process.uptime()) }));
    }
    if (!root || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(404); return res.end('Not found'); }
    let file = normalize(join(root, decodeURIComponent(path)));
    if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html');      // single-page app
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': file.endsWith('index.html') ? 'no-cache' : 'public, max-age=31536000, immutable' });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME * 4, perMessageDeflate: false });
  server.on('upgrade', (req, socket, head) => {
    const match = /^\/rooms\/([A-Z0-9]{6})$/.exec(new URL(req.url, 'http://x').pathname);
    const origin = req.headers.origin;
    const refuse = (status) => { socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`); socket.destroy(); };
    if (!match || !CODE.test(match[1])) return refuse('404 Not Found');
    if (origins.length && origin && !origins.includes(origin)) return refuse('403 Forbidden');
    const existing = rooms.get(match[1]);
    if (!existing && rooms.size >= maxRooms) return refuse('503 Service Unavailable');
    if (existing && existing.sockets.size >= SEATS + 3) return refuse('503 Service Unavailable');
    wss.handleUpgrade(req, socket, head, (ws) => attach(ws, match[1]));
  });

  function open(code) {
    const entry = { sockets: new Map(), room: null, born: Date.now() };
    const send = (id, data) => { const ws = entry.sockets.get(id); if (ws?.readyState === 1 && !(data.k === 'state' && ws.bufferedAmount > 64000)) ws.send(JSON.stringify(data)); };
    const drop = (id) => { const ws = entry.sockets.get(id); entry.sockets.delete(id); ws?.close(); };
    entry.room = createRoom(code, send, drop, () => performance.now());
    rooms.set(code, entry);
    log(`room ${code} opened (${rooms.size} open)`);
    return entry;
  }

  function attach(ws, code) {
    const entry = rooms.get(code) ?? open(code), id = 'ws-' + (++serial);
    entry.sockets.set(id, ws);
    let spoke = false;
    const silent = setTimeout(() => { if (!spoke) ws.close(); }, FIRST_MESSAGE_MS);
    ws.on('message', (raw, binary) => {
      if (binary || raw.length > MAX_FRAME) return;
      let m;
      try { m = JSON.parse(raw.toString()); } catch { return; }
      if (!m || typeof m !== 'object' || Array.isArray(m)) return;
      spoke = true;
      if (m.k === 'hello') { delete m.debug; delete m.solo; }      // debug staging and local-only rooms stay off the server
      try { entry.room.input(id, m); } catch (e) { log(`room ${code} input error: ${e.stack || e}`); }
    });
    ws.on('close', () => {
      clearTimeout(silent);
      if (entry.sockets.get(id) !== ws) return;
      entry.sockets.delete(id);
      try { entry.room.disconnect(id); } catch (e) { log(`room ${code} disconnect error: ${e.stack || e}`); }
    });
    ws.on('error', () => {});
  }

  // One clock for every room. The rooms step their own fixed ticks and catch up after a late call.
  const timer = setInterval(() => {
    for (const [code, entry] of rooms) {
      try { entry.room.update(); } catch (e) { log(`room ${code} update error: ${e.stack || e}`); entry.room.close('error'); }
      const phase = entry.room.phase;
      if (phase === 'closed' || (phase === 'empty' && !entry.sockets.size && Date.now() - entry.born > FIRST_MESSAGE_MS)) {
        for (const ws of entry.sockets.values()) ws.close();
        rooms.delete(code);
        log(`room ${code} closed (${rooms.size} open)`);
      }
    }
  }, 1000 / 120);

  const ready = new Promise((done) => server.listen(port, host, () => done(server.address().port)));
  const stop = () => new Promise((done) => {
    clearInterval(timer);
    for (const entry of rooms.values()) { try { entry.room.close('shutdown'); } catch { /* already closed */ } for (const ws of entry.sockets.values()) ws.terminate(); }
    rooms.clear(); wss.close(); server.close(() => done()); server.closeAllConnections?.();
  });
  return { ready, stop, rooms };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const env = process.env, here = fileURLToPath(new URL('..', import.meta.url));
  const app = startServer({
    port: Number(env.PORT) || 8787, origins: (env.ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
    maxRooms: Number(env.MAX_ROOMS) || 200, staticDir: env.STATIC_DIR ?? join(here, 'dist'),
  });
  app.ready.then((port) => console.log(`Steal the Egg server listening on :${port}`));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => app.stop().then(() => process.exit(0)));
}
