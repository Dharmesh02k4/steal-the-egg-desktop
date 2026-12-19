// Minimal GLB reader for the mesh2motion animation library.
// Handles: GLB container, EXT_meshopt_compression (via three's bundled WASM decoder),
// accessors (float / normalised ints), animation samplers (STEP / LINEAR / CUBICSPLINE),
// node TRS -> matrices and forward kinematics. No three.js scene graph is used here so that
// the numbers are independent of three's own loader (validate.mjs cross-checks against it).
import fs from 'node:fs';
import { MeshoptDecoder } from '/home/user/steal-the-egg/node_modules/three/examples/jsm/libs/meshopt_decoder.module.js';

await MeshoptDecoder.ready;

const COMP = {
  5120: { size: 1, arr: Int8Array, norm: (v) => Math.max(v / 127, -1) },
  5121: { size: 1, arr: Uint8Array, norm: (v) => v / 255 },
  5122: { size: 2, arr: Int16Array, norm: (v) => Math.max(v / 32767, -1) },
  5123: { size: 2, arr: Uint16Array, norm: (v) => v / 65535 },
  5125: { size: 4, arr: Uint32Array, norm: (v) => v },
  5126: { size: 4, arr: Float32Array, norm: (v) => v },
};
const NUM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export function readGlb(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB: ' + file);
  const total = buf.readUInt32LE(8);
  let off = 12, json = null, bin = null;
  while (off < total) {
    const len = buf.readUInt32LE(off), type = buf.readUInt32LE(off + 4);
    const chunk = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8'));
    else if (type === 0x004e4942) bin = new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    off += 8 + len;
  }
  // Resolve bufferViews to byte arrays (decoding meshopt where present).
  const views = (json.bufferViews || []).map((bv) => {
    const ext = bv.extensions && bv.extensions.EXT_meshopt_compression;
    if (ext) {
      if (ext.buffer !== 0) throw new Error('meshopt source buffer is not the GLB BIN chunk');
      const src = bin.subarray(ext.byteOffset || 0, (ext.byteOffset || 0) + ext.byteLength);
      const out = new Uint8Array(ext.count * ext.byteStride);
      MeshoptDecoder.decodeGltfBuffer(out, ext.count, ext.byteStride, src, ext.mode, ext.filter || 'NONE');
      return { bytes: out, stride: bv.byteStride };
    }
    if (bv.buffer !== 0) throw new Error('uncompressed view not in BIN chunk');
    return { bytes: bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength), stride: bv.byteStride };
  });
  const accessorCache = new Map();
  function accessor(i) {
    if (accessorCache.has(i)) return accessorCache.get(i);
    const a = json.accessors[i], c = COMP[a.componentType], n = NUM[a.type];
    if (a.sparse) throw new Error('sparse accessor not supported');
    const v = views[a.bufferView], stride = v.stride || c.size * n;
    const dv = new DataView(v.bytes.buffer, v.bytes.byteOffset, v.bytes.byteLength);
    const out = new Float64Array(a.count * n);
    const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
    for (let k = 0; k < a.count; k++) for (let j = 0; j < n; j++) {
      const raw = dv[get]((a.byteOffset || 0) + k * stride + j * c.size, true);
      out[k * n + j] = a.normalized ? c.norm(raw) : raw;
    }
    const res = { data: out, count: a.count, n };
    accessorCache.set(i, res);
    return res;
  }
  return { json, accessor };
}

// ---- small math helpers (column-major 4x4 like glTF/three) ----
export function trsToMat(t, q, s, out = new Float64Array(16)) {
  const [x, y, z, w] = q, x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  out[0] = (1 - (yy + zz)) * s[0]; out[1] = (xy + wz) * s[0]; out[2] = (xz - wy) * s[0]; out[3] = 0;
  out[4] = (xy - wz) * s[1]; out[5] = (1 - (xx + zz)) * s[1]; out[6] = (yz + wx) * s[1]; out[7] = 0;
  out[8] = (xz + wy) * s[2]; out[9] = (yz - wx) * s[2]; out[10] = (1 - (xx + yy)) * s[2]; out[11] = 0;
  out[12] = t[0]; out[13] = t[1]; out[14] = t[2]; out[15] = 1;
  return out;
}
export function mulMat(a, b, out = new Float64Array(16)) {
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return out;
}
export function mulQuat(a, b) {
  const [ax, ay, az, aw] = a, [bx, by, bz, bw] = b;
  return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
}
export function normQuat(q) { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; }
export function slerp(a, b, t) {
  let cos = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = 1;
  if (cos < 0) { cos = -cos; s = -1; }
  let k0 = 1 - t, k1 = t;
  if (cos < 0.999999) {
    const th = Math.acos(Math.min(1, cos)), sn = Math.sin(th);
    k0 = Math.sin((1 - t) * th) / sn; k1 = Math.sin(t * th) / sn;
  }
  return normQuat([a[0] * k0 + b[0] * k1 * s, a[1] * k0 + b[1] * k1 * s, a[2] * k0 + b[2] * k1 * s, a[3] * k0 + b[3] * k1 * s]);
}

// Sample one animation sampler at time t. path decides slerp vs lerp.
export function sampleChannel(times, values, n, interp, path, t) {
  const count = times.length;
  const stride = interp === 'CUBICSPLINE' ? n * 3 : n;
  const at = (k) => { const o = k * stride + (interp === 'CUBICSPLINE' ? n : 0); return Array.from(values.subarray(o, o + n)); };
  if (count === 1 || t <= times[0]) return path === 'rotation' ? normQuat(at(0)) : at(0);
  if (t >= times[count - 1]) return path === 'rotation' ? normQuat(at(count - 1)) : at(count - 1);
  let lo = 0, hi = count - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid] <= t) lo = mid; else hi = mid; }
  const t0 = times[lo], t1 = times[hi], u = (t - t0) / (t1 - t0);
  if (interp === 'STEP') return path === 'rotation' ? normQuat(at(lo)) : at(lo);
  if (interp === 'CUBICSPLINE') {
    const dt = t1 - t0, u2 = u * u, u3 = u2 * u;
    const p0 = at(lo), p1 = at(hi);
    const m0 = Array.from(values.subarray(lo * stride + 2 * n, lo * stride + 3 * n)).map((v) => v * dt);
    const m1 = Array.from(values.subarray(hi * stride, hi * stride + n)).map((v) => v * dt);
    const r = p0.map((_, i) => (2 * u3 - 3 * u2 + 1) * p0[i] + (u3 - 2 * u2 + u) * m0[i] + (-2 * u3 + 3 * u2) * p1[i] + (u3 - u2) * m1[i]);
    return path === 'rotation' ? normQuat(r) : r;
  }
  const a = at(lo), b = at(hi);
  if (path === 'rotation') return slerp(normQuat(a), normQuat(b), u);
  return a.map((v, i) => v + (b[i] - v) * u);
}

// Build the node hierarchy description of a document: names, parent indices, rest TRS, scene order.
export function hierarchy(json) {
  const N = json.nodes.length, parent = new Int32Array(N).fill(-1);
  json.nodes.forEach((n, i) => (n.children || []).forEach((c) => { parent[c] = i; }));
  const order = [];
  const visit = (i) => { order.push(i); (json.nodes[i].children || []).forEach(visit); };
  (json.scenes[json.scene || 0].nodes).forEach(visit);
  const rest = json.nodes.map((n) => {
    if (n.matrix) throw new Error('node.matrix not supported: ' + n.name);
    return { t: n.translation || [0, 0, 0], r: n.rotation || [0, 0, 0, 1], s: n.scale || [1, 1, 1] };
  });
  return { parent, order, rest, names: json.nodes.map((n) => n.name) };
}
