// Probe: does headless Chromium expose WebGPU on a CPU-only Linux box, and with which flags?
import { chromium } from '/home/user/steal-the-egg/node_modules/playwright/index.mjs';
import http from 'node:http';

const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>probe</title><canvas id=c width=64 height=64></canvas>'); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

const variants = JSON.parse(process.env.VARIANTS);
for (const [name, args, env] of variants) {
  let browser;
  const t0 = Date.now();
  try {
    browser = await chromium.launch({ executablePath: process.env.EXE || '/opt/pw-browsers/chromium', args, env: { ...process.env, ...(env || {}) }, timeout: 60000 });
    const page = await browser.newPage();
    page.setDefaultTimeout(60000);
    await page.goto(url);
    const r = await page.evaluate(async () => {
      const out = { secure: isSecureContext, hasGpu: !!navigator.gpu };
      const gl = document.createElement('canvas').getContext('webgl2');
      if (gl) { const e = gl.getExtension('WEBGL_debug_renderer_info'); out.webgl2 = e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'yes'; } else out.webgl2 = null;
      if (!navigator.gpu) return out;
      const describe = async (opts) => {
        try {
          const a = await navigator.gpu.requestAdapter(opts);
          if (!a) return null;
          const i = a.info || (a.requestAdapterInfo ? await a.requestAdapterInfo() : {});
          const d = await a.requestDevice();
          const res = { vendor: i.vendor, architecture: i.architecture, device: i.device, description: i.description, isFallback: i.isFallbackAdapter ?? a.isFallbackAdapter,
            features: [...a.features].sort().join(','), maxTex: a.limits.maxTextureDimension2D, maxColorAttachments: a.limits.maxColorAttachments, maxStorageBuffersPerShaderStage: a.limits.maxStorageBuffersPerShaderStage };
          // tiny render + readback to prove the device actually draws
          const ctx = document.getElementById('c').getContext('webgpu');
          res.canvasCtx = !!ctx;
          const fmt = navigator.gpu.getPreferredCanvasFormat();
          res.preferredFormat = fmt;
          const tex = d.createTexture({ size: [4, 4], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
          const mod = d.createShaderModule({ code: `@vertex fn v(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{ var p=array<vec2f,3>(vec2f(-1,-3),vec2f(3,1),vec2f(-1,1)); return vec4f(p[i],0,1);} @fragment fn f()->@location(0) vec4f{ return vec4f(1,0.5,0.25,1);} ` });
          const pipe = d.createRenderPipeline({ layout: 'auto', vertex: { module: mod, entryPoint: 'v' }, fragment: { module: mod, entryPoint: 'f', targets: [{ format: 'rgba8unorm' }] } });
          const enc = d.createCommandEncoder();
          const pass = enc.beginRenderPass({ colorAttachments: [{ view: tex.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
          pass.setPipeline(pipe); pass.draw(3); pass.end();
          const buf = d.createBuffer({ size: 256 * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
          enc.copyTextureToBuffer({ texture: tex }, { buffer: buf, bytesPerRow: 256 }, [4, 4]);
          d.queue.submit([enc.finish()]);
          await buf.mapAsync(GPUMapMode.READ);
          res.pixel = [...new Uint8Array(buf.getMappedRange(0, 4))];
          return res;
        } catch (e) { return { error: String(e) }; }
      };
      out.default = await describe({});
      out.fallback = await describe({ forceFallbackAdapter: true });
      return out;
    });
    console.log(`\n### ${name} (${Date.now() - t0} ms)\nargs: ${args.join(' ')}${env ? '\nenv: ' + JSON.stringify(env) : ''}\n` + JSON.stringify(r, null, 1));
  } catch (e) {
    console.log(`\n### ${name} FAILED: ${String(e).slice(0, 600)}`);
  } finally { await browser?.close().catch(() => {}); }
}
server.close();
