// Step 1 of the catalogue: decode every clip GLB, sample every joint at the clip's native frame grid,
// run forward kinematics from the scene root (Armature -> root -> pelvis -> ...) and store
// world-space joint positions + world-space joint quaternions + local root/pelvis channels.
//
//   node extract.mjs            -> data/<clip>.f32 (binary) + data/index.json
//
// Layout of data/<clip>.f32 (little-endian float32):
//   F*J*3  world positions  (frame-major, joint order = index.json "joints")
//   F*J*4  world quaternions (x,y,z,w)
//   F*J*4  local quaternions (x,y,z,w)   (for mirroring / overlay studies)
//   F*3    local translation of `root`
//   F*3    local translation of `pelvis`
import fs from 'node:fs';
import path from 'node:path';
import { readGlb, hierarchy, sampleChannel, trsToMat, mulMat, mulQuat, normQuat } from './glb.mjs';

const LIB = '/home/user/scottpetrovic/mesh2motion-app/static/assets/human';
const DIR = path.join(LIB, 'animations');
const OUT = path.join(import.meta.dirname, 'data');
fs.mkdirSync(OUT, { recursive: true });

// Canonical joint order: depth-first from the scene root of skeleton.glb, skipping the Armature object node.
const skel = readGlb(path.join(LIB, 'skeleton.glb'));
const SH = hierarchy(skel.json);
const jointNodes = SH.order.filter((i) => SH.names[i] !== 'Armature');
const joints = jointNodes.map((i) => SH.names[i]);
const jointParent = jointNodes.map((i) => { const p = SH.parent[i]; return p < 0 ? -1 : joints.indexOf(SH.names[p]); });
const restLocal = jointNodes.map((i) => SH.rest[i]);

function fkDocument(json, accessor) {
  const H = hierarchy(json);
  const a = json.animations[0];
  // gather channels per node
  const chans = new Map();
  const timeSet = new Set(); let duration = 0; const interps = new Set();
  for (const c of a.channels) {
    const s = a.samplers[c.sampler];
    const times = accessor(s.input).data, out = accessor(s.output);
    const interp = s.interpolation || 'LINEAR';
    interps.add(interp);
    if (!chans.has(c.target.node)) chans.set(c.target.node, {});
    chans.get(c.target.node)[c.target.path] = { times, values: out.data, n: c.target.path === 'rotation' ? 4 : 3, interp };
    for (const t of times) { timeSet.add(Math.round(t * 1e5) / 1e5); if (t > duration) duration = t; }
  }
  const ts = [...timeSet].sort((x, y) => x - y);
  let fps = null;
  for (const cand of [24, 25, 30, 48, 50, 60, 120]) if (ts.every((t) => Math.abs(t * cand - Math.round(t * cand)) < 2e-3)) { fps = cand; break; }
  if (!fps) throw new Error('cannot infer fps');
  const F = Math.round(duration * fps) + 1;
  const J = joints.length;
  const nodeOf = joints.map((nm) => H.names.indexOf(nm));
  if (nodeOf.some((i) => i < 0)) throw new Error('joint missing');
  // check hierarchy identical to skeleton.glb
  joints.forEach((nm, j) => {
    const p = H.parent[nodeOf[j]]; const pn = p < 0 ? null : H.names[p];
    const expect = jointParent[j] < 0 ? 'Armature' : joints[jointParent[j]];
    if (pn !== expect) throw new Error(`hierarchy differs at ${nm}: ${pn} vs ${expect}`);
  });
  // Armature object node (parent of root) may itself carry a transform.
  const armNode = H.parent[nodeOf[0]];
  const pos = new Float32Array(F * J * 3), wq = new Float32Array(F * J * 4), lq = new Float32Array(F * J * 4);
  const rootT = new Float32Array(F * 3), pelvisT = new Float32Array(F * 3);
  const world = joints.map(() => new Float64Array(16)), wquat = joints.map(() => [0, 0, 0, 1]);
  const local = new Float64Array(16);
  let maxScaleDev = 0;
  const sampleNode = (node, t) => {
    const ch = chans.get(node) || {}, r = H.rest[node];
    const T = ch.translation ? sampleChannel(ch.translation.times, ch.translation.values, 3, ch.translation.interp, 'translation', t) : r.t;
    const R = ch.rotation ? sampleChannel(ch.rotation.times, ch.rotation.values, 4, ch.rotation.interp, 'rotation', t) : r.r;
    const S = ch.scale ? sampleChannel(ch.scale.times, ch.scale.values, 3, ch.scale.interp, 'scale', t) : r.s;
    return { T, R, S };
  };
  const armMat = new Float64Array(16);
  for (let f = 0; f < F; f++) {
    const t = Math.min(duration, f / fps);
    let armQ = [0, 0, 0, 1];
    if (armNode >= 0) { const { T, R, S } = sampleNode(armNode, t); trsToMat(T, R, S, armMat); armQ = R; }
    else trsToMat([0, 0, 0], [0, 0, 0, 1], [1, 1, 1], armMat);
    for (let j = 0; j < J; j++) {
      const { T, R, S } = sampleNode(nodeOf[j], t);
      maxScaleDev = Math.max(maxScaleDev, Math.abs(S[0] - 1), Math.abs(S[1] - 1), Math.abs(S[2] - 1));
      trsToMat(T, R, S, local);
      const p = jointParent[j];
      mulMat(p < 0 ? armMat : world[p], local, world[j]);
      wquat[j] = normQuat(mulQuat(p < 0 ? armQ : wquat[p], R));
      pos.set([world[j][12], world[j][13], world[j][14]], (f * J + j) * 3);
      wq.set(wquat[j], (f * J + j) * 4);
      lq.set(R, (f * J + j) * 4);
      if (joints[j] === 'root') rootT.set(T, f * 3);
      if (joints[j] === 'pelvis') pelvisT.set(T, f * 3);
    }
  }
  const armRest = armNode >= 0 ? H.rest[armNode] : null;
  return { name: a.name, fps, duration, F, pos, wq, lq, rootT, pelvisT, maxScaleDev, interps: [...interps].sort(), keyTimes: ts.length, armRest, armAnimated: armNode >= 0 && chans.has(armNode) };
}

const manifest = JSON.parse(fs.readFileSync(path.join(LIB, '..', 'manifest.json'), 'utf8')).rigs.human;
const manByFile = new Map(manifest.animations.map((m) => [path.basename(m.file), m]));

const index = { library: DIR, joints, parents: jointParent, restLocal, clips: [] };
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.glb')).sort();
for (const f of files) {
  const { json, accessor } = readGlb(path.join(DIR, f));
  const r = fkDocument(json, accessor);
  const id = f.replace(/\.glb$/, '');
  const bin = Buffer.concat([r.pos, r.wq, r.lq, r.rootT, r.pelvisT].map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength)));
  fs.writeFileSync(path.join(OUT, id + '.f32'), bin);
  const m = manByFile.get(f) || {};
  index.clips.push({
    id, file: f, gltfName: r.name, fps: r.fps, frames: r.F, duration: +r.duration.toFixed(5), interps: r.interps, keyTimes: r.keyTimes,
    maxScaleDev: r.maxScaleDev, armRest: r.armRest, armAnimated: r.armAnimated, bytes: fs.statSync(path.join(DIR, f)).size,
    manifest: m.name ? { name: m.name, tags: m.tags, loop: m.loop, root_motion: m.root_motion, fps: m.fps, frame_count: m.frame_count, duration: m.duration, source: m.source } : null,
  });
}
// The bind/rest pose of skeleton.glb through the same FK (one frame), for reference.
{
  const J = joints.length, world = joints.map(() => new Float64Array(16)), local = new Float64Array(16), pos = [];
  for (let j = 0; j < J; j++) {
    const r = restLocal[j];
    trsToMat(r.t, r.r, r.s, local);
    if (jointParent[j] < 0) world[j].set(local); else mulMat(world[jointParent[j]], local, world[j]);
    pos.push([world[j][12], world[j][13], world[j][14]]);
  }
  index.skeletonRestWorld = pos;
}
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index));
console.log('clips', index.clips.length, 'joints', joints.length);
console.log('fps histogram', JSON.stringify(index.clips.reduce((h, c) => { h[c.fps] = (h[c.fps] || 0) + 1; return h; }, {})));
const mism = index.clips.filter((c) => c.manifest && (c.manifest.fps !== c.fps || c.manifest.frame_count !== c.frames || Math.abs(c.manifest.duration - c.duration) > 1e-3));
console.log('manifest mismatches', mism.length);
for (const c of mism) console.log('  ', c.id, 'glb fps/frames/dur', c.fps, c.frames, c.duration, 'manifest', c.manifest.fps, c.manifest.frame_count, c.manifest.duration);
console.log('missing in manifest', index.clips.filter((c) => !c.manifest).map((c) => c.id));
console.log('max scale deviation over library', Math.max(...index.clips.map((c) => c.maxScaleDev)));
console.log('armature rest non-identity or animated', index.clips.filter((c) => c.armAnimated).map((c) => c.id));
