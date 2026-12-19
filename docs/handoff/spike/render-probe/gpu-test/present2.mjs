// Probe v2: WebGPU canvas presentation + screenshot + GPU feature status, per binary and flag set. Short timeouts.
import { chromium } from '/home/user/steal-the-egg/node_modules/playwright/index.mjs';
import http from 'node:http';
import fs from 'node:fs';
const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>p</title><style>body{margin:0}</style><canvas id=c width=64 height=64 style="width:64px;height:64px"></canvas>'); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const variants = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const within = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout ' + label)), ms))]);
for (const [name, exe, args, env] of variants) {
  let browser; const t0 = Date.now(); const stderr = [];
  const line = { name, exe: exe.split('/').pop(), args: args.join(' '), env };
  try {
    browser = await chromium.launch({ executablePath: exe, args: [...args, '--enable-logging=stderr'], env: { ...process.env, ...(env || {}) }, timeout: 30000, logger: { isEnabled: (n) => n === 'browser', log: (n, s, m) => { if (/shared_image|SharedImage|vulkan|Vulkan|dawn|crash|Lost/i.test(m)) stderr.push(String(m).replace(/^.*?\] /, '').slice(0, 200)); } } });
    try { const cdp = await browser.newBrowserCDPSession(); const info = await within(cdp.send('SystemInfo.getInfo'), 8000, 'sysinfo'); const fs_ = info.gpu.featureStatus || {}; line.features = Object.fromEntries(Object.entries(fs_).filter(([k]) => /vulkan|webgpu|gpu_compositing|webgl2|skia_graphite|rasterization/.test(k))); line.gl = (info.gpu.auxAttributes?.glRenderer || '').slice(0, 70); } catch (e) { line.sysinfo = String(e).slice(0, 80); }
    const page = await browser.newPage({ viewport: { width: 64, height: 64 } });
    await within(page.goto(url), 15000, 'goto');
    line.r = await within(page.evaluate(async () => {
      const out = {};
      try {
        const a = await navigator.gpu?.requestAdapter(); if (!a) return { adapter: null };
        out.adapter = [a.info.vendor, a.info.architecture, a.info.description].join('|');
        const d = await a.requestDevice(); let lost = null; d.lost.then((i) => { lost = i.message; });
        const ctx = document.getElementById('c').getContext('webgpu'); const fmt = navigator.gpu.getPreferredCanvasFormat();
        ctx.configure({ device: d, format: fmt, alphaMode: 'opaque' });
        const mod = d.createShaderModule({ code: `@vertex fn v(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{ var p=array<vec2f,3>(vec2f(-1,-3),vec2f(3,1),vec2f(-1,1)); return vec4f(p[i],0,1);} @fragment fn f()->@location(0) vec4f{ return vec4f(1,0.5,0.25,1);} ` });
        const pipe = d.createRenderPipeline({ layout: 'auto', vertex: { module: mod }, fragment: { module: mod, targets: [{ format: fmt }] } });
        for (let i = 0; i < 2; i++) {
          const enc = d.createCommandEncoder();
          const pass = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 1, 1] }] });
          pass.setPipeline(pipe); pass.draw(3); pass.end(); d.queue.submit([enc.finish()]);
          await d.queue.onSubmittedWorkDone();
        }
        // read the canvas back through a 2D canvas (no compositor involved)
        const c2 = document.createElement('canvas'); c2.width = c2.height = 64; const x = c2.getContext('2d', { willReadFrequently: true });
        // must draw in the same task as rendering: render once more then drawImage synchronously
        { const enc = d.createCommandEncoder(); const pass = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 1, 1] }] }); pass.setPipeline(pipe); pass.draw(3); pass.end(); d.queue.submit([enc.finish()]); x.drawImage(document.getElementById('c'), 0, 0); }
        out.drawImagePixel = [...x.getImageData(32, 32, 1, 1).data];
        await new Promise((r) => setTimeout(r, 300));
        out.lost = lost;
      } catch (err) { out.error = String(err).slice(0, 160); }
      return out;
    }), 20000, 'eval');
    try { const png = await within(page.screenshot(), 8000, 'screenshot'); line.screenshotBytes = png.length;
      line.shotCenter = await page.evaluate(async (b64) => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return [...x.getImageData(32, 32, 1, 1).data]; }, png.toString('base64'));
    } catch (e) { line.screenshot = String(e.message).slice(0, 60); }
  } catch (e) { line.fail = String(e).slice(0, 200); }
  finally { await within(browser?.close() ?? Promise.resolve(), 8000, 'close').catch(() => {}); }
  line.ms = Date.now() - t0; if (stderr.length) line.stderr = [...new Set(stderr)].slice(0, 3);
  console.log(JSON.stringify(line));
}
server.close(); process.exit(0);
