// Probe: can a WebGPU canvas actually present (swap chain shared image) in headless Chromium, per flag set?
import { chromium } from '/home/user/steal-the-egg/node_modules/playwright/index.mjs';
import http from 'node:http';
import fs from 'node:fs';
const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>p</title><style>body{margin:0}</style><canvas id=c width=64 height=64 style="width:64px;height:64px"></canvas>'); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const variants = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
for (const [name, args, env] of variants) {
  let browser; const t0 = Date.now(); const stderr = [];
  try {
    browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: [...args, '--enable-logging=stderr'], env: { ...process.env, ...(env || {}) }, timeout: 60000, logger: { isEnabled: (n) => n === 'browser', log: (n, s, m) => { if (/shared_image|SharedImage|vulkan|Vulkan|dawn|GPU process|crash/i.test(m)) stderr.push(String(m).replace(/^.*?\] /, '').slice(0, 220)); } } });
    const page = await browser.newPage({ viewport: { width: 64, height: 64 } });
    page.setDefaultTimeout(60000);
    await page.goto(url);
    const r = await page.evaluate(async () => {
      const out = {};
      const gl = document.createElement('canvas').getContext('webgl2');
      const e = gl && gl.getExtension('WEBGL_debug_renderer_info'); out.webgl2 = gl ? (e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'yes') : null;
      try {
        const a = await navigator.gpu?.requestAdapter(); if (!a) return { ...out, adapter: null };
        out.adapter = [a.info.vendor, a.info.architecture, a.info.device, a.info.description, 'fallback=' + a.info.isFallbackAdapter].join('|');
        const d = await a.requestDevice(); let lost = null; d.lost.then((i) => { lost = i.message; });
        const errs = []; d.addEventListener('uncapturederror', (ev) => errs.push(ev.error.message.slice(0, 160)));
        const ctx = document.getElementById('c').getContext('webgpu'); const fmt = navigator.gpu.getPreferredCanvasFormat();
        ctx.configure({ device: d, format: fmt, alphaMode: 'opaque' });
        const mod = d.createShaderModule({ code: `@vertex fn v(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{ var p=array<vec2f,3>(vec2f(-1,-3),vec2f(3,1),vec2f(-1,1)); return vec4f(p[i],0,1);} @fragment fn f()->@location(0) vec4f{ return vec4f(1,0.5,0.25,1);} ` });
        const pipe = d.createRenderPipeline({ layout: 'auto', vertex: { module: mod }, fragment: { module: mod, targets: [{ format: fmt }] } });
        for (let i = 0; i < 3; i++) {
          const enc = d.createCommandEncoder();
          const pass = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 1, 1] }] });
          pass.setPipeline(pipe); pass.draw(3); pass.end(); d.queue.submit([enc.finish()]);
          await d.queue.onSubmittedWorkDone(); await new Promise(requestAnimationFrame);
        }
        out.lost = lost; out.errs = errs; out.fmt = fmt;
      } catch (err) { out.error = String(err).slice(0, 200); }
      return out;
    });
    const png = await page.screenshot();
    // decode center pixel cheaply via the page itself
    const center = await page.evaluate(async (b64) => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return [...x.getImageData(32, 32, 1, 1).data]; }, png.toString('base64'));
    console.log(`\n### ${name} (${Date.now() - t0} ms) ${args.join(' ')} ${env ? JSON.stringify(env) : ''}\n` + JSON.stringify({ ...r, screenshotCenter: center, presented: center[0] > 200 && center[1] > 100 && center[1] < 160 }) + (stderr.length ? '\n  stderr: ' + [...new Set(stderr)].slice(0, 4).join('\n  stderr: ') : ''));
  } catch (e) { console.log(`\n### ${name} FAILED ${String(e).slice(0, 400)}` + (stderr.length ? '\n  stderr: ' + [...new Set(stderr)].slice(0, 4).join('\n  stderr: ') : '')); }
  finally { await browser?.close().catch(() => {}); }
}
server.close();
