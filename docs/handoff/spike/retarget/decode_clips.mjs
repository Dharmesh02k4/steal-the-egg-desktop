// Decode EXT_meshopt_compression in the Mesh2Motion GLBs and write plain (uncompressed) GLBs.
//   node decode_clips.mjs <mesh2motion human dir> <out dir> [path to three's meshopt_decoder.module.js]
// The clip library ships meshopt-compressed animation data (ATTRIBUTES mode with the QUATERNION and
// EXPONENTIAL filters), so a plain JSON+BIN reader cannot read the accessors directly.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const src = process.argv[2] || '/home/user/scottpetrovic/mesh2motion-app/static/assets/human';
const out = process.argv[3] || path.join(path.dirname(new URL(import.meta.url).pathname), 'out/decoded');
const decoderPath = process.argv[4] || '/home/user/steal-the-egg/node_modules/three/examples/jsm/libs/meshopt_decoder.module.js';
const { MeshoptDecoder } = await import(pathToFileURL(decoderPath).href);
await MeshoptDecoder.ready;
fs.mkdirSync(path.join(out, 'animations'), { recursive: true });

function decode(file, target) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not glb ' + file);
  const total = buf.readUInt32LE(8);
  let off = 12, json = null, bin = null;
  while (off < total) {
    const len = buf.readUInt32LE(off), type = buf.readUInt32LE(off + 4);
    const body = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(body.toString('utf8'));
    else if (type === 0x004e4942) bin = body;
    off += 8 + len + ((4 - (len % 4)) % 4);
  }
  const used = (json.extensionsUsed || []).includes('EXT_meshopt_compression');
  const parts = []; let size = 0;
  const views = (json.bufferViews || []).map((v) => {
    const e = v.extensions && v.extensions.EXT_meshopt_compression;
    let data;
    if (e) {
      const source = new Uint8Array(bin.buffer, bin.byteOffset + (e.byteOffset || 0), e.byteLength);
      data = new Uint8Array(e.count * e.byteStride);
      MeshoptDecoder.decodeGltfBuffer(data, e.count, e.byteStride, source, e.mode, e.filter || 'NONE');
    } else {
      if ((v.buffer || 0) !== 0) throw new Error('uncompressed view in fallback buffer: ' + file);
      data = new Uint8Array(bin.buffer, bin.byteOffset + (v.byteOffset || 0), v.byteLength);
    }
    const pad = (4 - (size % 4)) % 4;
    if (pad) { parts.push(new Uint8Array(pad)); size += pad; }
    const nv = { buffer: 0, byteOffset: size, byteLength: data.length };
    if (v.byteStride) nv.byteStride = v.byteStride;
    if (v.target) nv.target = v.target;
    parts.push(data); size += data.length;
    return nv;
  });
  const pad = (4 - (size % 4)) % 4;
  if (pad) { parts.push(new Uint8Array(pad)); size += pad; }
  json.bufferViews = views;
  json.buffers = [{ byteLength: size }];
  for (const k of ['extensionsUsed', 'extensionsRequired']) {
    if (json[k]) { json[k] = json[k].filter((x) => x !== 'EXT_meshopt_compression'); if (!json[k].length) delete json[k]; }
  }
  let js = Buffer.from(JSON.stringify(json), 'utf8');
  if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - (js.length % 4), 0x20)]);
  const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + js.length + 8 + size, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(js.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(size, 0); bh.writeUInt32LE(0x004e4942, 4);
  fs.writeFileSync(target, Buffer.concat([head, jh, js, bh, ...parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength))]));
  return used;
}

let n = 0, compressed = 0;
for (const f of ['skeleton.glb', 'model.glb']) if (fs.existsSync(path.join(src, f))) { compressed += decode(path.join(src, f), path.join(out, f)) ? 1 : 0; n++; }
for (const f of fs.readdirSync(path.join(src, 'animations')).filter((x) => x.endsWith('.glb')).sort()) {
  compressed += decode(path.join(src, 'animations', f), path.join(out, 'animations', f)) ? 1 : 0; n++;
}
console.log(`decoded ${n} files (${compressed} were meshopt-compressed) -> ${out}`);
