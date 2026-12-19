// Arena visuals built from the same primitives as collision (shared/arena.js), merged per material.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { instances, prop, instanceCuller } from './collection.js';
import { habitats, plantGrove } from './biomes.js';
import { CONFIG } from '../shared/game.config.ts';
import { surfaceMaterial, worldUniforms } from './materials.js';
import { HAZE, skyUniforms, createLava, createSky, createBackdrop, mulberry } from './lavaSky.js';
import { createWater, createCoast, mooredShips } from './water.js';

const G = CONFIG.arena.ground;

// Small 3D value noise for displacement.
function noise3(seed) {
  const r = mulberry(seed), perm = new Uint8Array(512), val = new Float32Array(256);
  for (let i = 0; i < 256; i++) { perm[i] = i; val[i] = r(); }
  for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
  const h = (x, y, z) => val[perm[(perm[(perm[x & 255] + y) & 255] + z) & 255]];
  const s = (t) => t * t * (3 - 2 * t);
  const n = (x, y, z) => {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), fx = s(x - X), fy = s(y - Y), fz = s(z - Z);
    const l = (a, b, t) => a + (b - a) * t;
    return l(l(l(h(X, Y, Z), h(X + 1, Y, Z), fx), l(h(X, Y + 1, Z), h(X + 1, Y + 1, Z), fx), fy),
      l(l(h(X, Y, Z + 1), h(X + 1, Y, Z + 1), fx), l(h(X, Y + 1, Z + 1), h(X + 1, Y + 1, Z + 1), fx), fy), fz);
  };
  return (x, y, z) => n(x, y, z) * 0.6 + n(x * 2.1, y * 2.1, z * 2.1) * 0.3 + n(x * 4.3, y * 4.3, z * 4.3) * 0.1;
}
const N3 = noise3(9);

// Bucketed geometry: local-space attributes are stored before transforming so bricks/wood
// stay aligned with each rotated piece after merging.
class Buckets {
  constructor() { this.map = new Map(); this.batches = []; }
  add(key, geo, { x = 0, y = 0, z = 0, rot = 0, local = false, sway = null } = {}) {
    geo = geo.index ? geo.toNonIndexed() : geo;
    if (!geo.attributes.normal) geo.computeVertexNormals();
    if (local) {
      geo.setAttribute('tpos', geo.attributes.position.clone());
      geo.setAttribute('tnor', geo.attributes.normal.clone());
      geo.setAttribute('trot', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count).fill(rot), 1));
    }
    if (sway) {
      const n = geo.attributes.position.count, a = new Float32Array(n * 4);
      geo.computeBoundingBox();
      for (let i = 0; i < n; i++) {
        const lz = geo.attributes.position.getZ(i);
        a[i * 4] = Math.min(1, Math.max(0, (lz + sway.half + sway.offset) / sway.total));
        a[i * 4 + 1] = sway.lx; a[i * 4 + 2] = sway.lz; a[i * 4 + 3] = sway.phase;
      }
      geo.setAttribute('sway', new THREE.Float32BufferAttribute(a, 4));
    }
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'tpos', 'tnor', 'trot', 'sway'].includes(k)) geo.deleteAttribute(k);
    geo.rotateY(rot); geo.translate(x, y, z);
    if (!this.map.has(key)) this.map.set(key, []);
    this.map.get(key).push(geo);
  }
  build(materials, parent) {
    for (const [key, list] of this.map) {
      const geo = mergeGeometries(list, false);
      geo.computeBoundingSphere();
      if (geo.attributes.position.count > 1500) {
        this.batches.push(terrainCuller(geo, list));
      }
      list.forEach((g) => g.dispose());
      const m = new THREE.Mesh(geo, materials[key]);
      m.castShadow = key !== 'glow' && key !== 'rope'; m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix();
      m.name = key;
      parent.add(m);
    }
    this.map.clear();
  }
}

// On Low there are no off-camera shadow casters. Keep one draw per
// material and only upload indices when a chunk enters or leaves the view.
function terrainCuller(geometry, list) {
  let count = 0;
  const chunks = list.map((part) => {
    part.computeBoundingSphere();
    const start = count;
    count += part.attributes.position.count;
    return { start, end: count, bounds: part.boundingSphere, visible: true };
  });
  // Vertices wholly submerged below the lowest lava level are never visible from play.
  const position = geometry.attributes.position;
  const keep = new Uint8Array(count / 3);
  for (let i = 0; i < count; i += 3) {
    keep[i / 3] = Math.max(position.getY(i), position.getY(i + 1), position.getY(i + 2)) > -.25;
  }
  const data = count > 65535 ? new Uint32Array(count) : new Uint16Array(count);
  const indices = new THREE.BufferAttribute(data, 1).setUsage(THREE.DynamicDrawUsage);
  geometry.setIndex(indices);
  const update = (frustum) => {
    let changed = geometry.drawRange.count === Infinity;
    for (const c of chunks) {
      const visible = !frustum || frustum.intersectsSphere(c.bounds);
      if (visible !== c.visible) { c.visible = visible; changed = true; }
    }
    if (!changed) return;
    let n = 0;
    for (const c of chunks) {
      if (!c.visible) continue;
      for (let i = c.start; i < c.end; i += 3) {
        if (!keep[i / 3]) continue;
        data[n++] = i;
        data[n++] = i + 1;
        data[n++] = i + 2;
      }
    }
    geometry.setDrawRange(0, n);
    indices.clearUpdateRanges();
    if (n) indices.addUpdateRange(0, n);
    indices.needsUpdate = true;
  };
  update(null);
  return update;
}

// Rock column: flat walkable top that matches the collision radius, fractured cliff flanks
// that step down into the lava. Never wider than the collision radius near the top.
function rockColumn(r, top, bottom, seed, segs = 48, taper = 0.45, rows = 0) {
  const h = top - bottom, geo = new THREE.CylinderGeometry(r, r * taper, h, segs, rows || Math.max(3, Math.round(h / 2.5)), false);
  geo.translate(0, bottom + h / 2, 0);
  const p = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const rr = Math.hypot(v.x, v.z);
    if (rr < 1e-3) continue;
    const isTop = Math.abs(v.y - top) < 1e-3;
    const depth = Math.min(1, (top - v.y) / 2.2);
    const a = Math.atan2(v.z, v.x);
    let k = 1;
    if (isTop) {
      // Rim stays at the collision edge, cap stays flat.
      if (rr > r * 0.98) k = 1 - 0.015;
    } else {
      // Arc length keeps buttresses about the same width on small and large stacks.
      const s = a * Math.max(1.4, r * 0.32);
      const n = N3(Math.cos(a) * 1.4 + seed, v.y * 0.35, Math.sin(a) * 1.4);
      const buttress = Math.abs(N3(s + seed * 3.1, v.y * 0.12, 4.2) - 0.5) * 2;
      const bench = Math.sin(v.y * 1.15 + N3(s * 0.5, 0.3, seed) * 5);
      k = 1 - 0.04 * (1 - depth) + ((n - 0.45) * 0.3 - buttress * 0.16 + bench * 0.045) * depth;
      // Fan out into a scree apron where the stack meets the lava.
      k += Math.max(0, 1.6 - v.y) * 0.022 * (0.4 + n);
      v.y += (N3(a * 3 + seed, v.y, 1) - 0.5) * 0.5 * depth;
    }
    p.setXYZ(i, v.x * k, v.y, v.z * k);
  }
  geo.computeVertexNormals();
  return geo;
}
// Boulders: a noisy lump cut by a few random planes, like frost-split basalt blocks.
function boulderGeo(r, h, seed) {
  // Shared vertices so displacement stays watertight and normals are smooth.
  const g = mergeVertices(new THREE.IcosahedronGeometry(1, 2).deleteAttribute('normal').deleteAttribute('uv')), p = g.attributes.position, v = new THREE.Vector3();
  const rnd = mulberry(seed * 31 + 7), planes = [];
  for (let i = 0; i < 7; i++) {
    const n = new THREE.Vector3(rnd() * 2 - 1, rnd() * 1.4 - 0.25, rnd() * 2 - 1).normalize();
    planes.push({ n, d: 0.62 + rnd() * 0.3 });
  }
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = N3(v.x * 1.7 + seed, v.y * 1.7, v.z * 1.7) + N3(v.x * 5 + seed, v.y * 5, v.z * 5) * 0.25;
    let k = 0.86 + n * 0.3;
    for (const pl of planes) { const along = v.dot(pl.n); if (along * k > pl.d) k = pl.d / along; }
    v.multiplyScalar(k);
    v.y = v.y < 0 ? v.y * 0.6 : v.y;
    p.setXYZ(i, v.x * r, (v.y + 0.55) * (h / 1.5), v.z * r);
  }
  g.computeVertexNormals();
  return g;
}
function chipBox(w, h, d, seed, chip = 0.06, segs = [6, 2, 6]) {
  const g = new THREE.BoxGeometry(w, h, d, ...segs), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const ex = Math.abs(Math.abs(v.x) - w / 2) < 1e-3, ez = Math.abs(Math.abs(v.z) - d / 2) < 1e-3, ey = v.y < h / 2 - 1e-3;
    if ((ex || ez) && ey) {
      const n = N3(v.x * 1.3 + seed, v.y * 1.3, v.z * 1.3);
      const k = (n - 0.3) * chip;
      if (ex) v.x -= Math.sign(v.x) * Math.max(0, k);
      if (ez) v.z -= Math.sign(v.z) * Math.max(0, k);
    }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

// Static contact shadows for the ground plane. Bake once from the same solid
// footprints as collision, including Low where no shadow map is available.
function contactMap(solids) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 768;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, 768, 768);
  ctx.setTransform(6, 0, 0, 6, 384, 384);
  // Project a soft canopy shadow from the key light. This is baked even
  // on phones where there is no live directional shadow pass.
  const rand = mulberry(622);
  for (const s of solids) {
    if (s.kind !== 'trunk') continue;
    ctx.save();
    ctx.translate(s.x, s.z);
    const reach = s.height * 1.28;
    ctx.strokeStyle = 'rgba(0,0,0,.34)';
    ctx.lineWidth = .56;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(reach, reach); ctx.stroke();
    ctx.translate(reach, reach);
    ctx.fillStyle = 'rgba(0,0,0,.23)';
    for (let j = 0; j < 16; j++) {
      ctx.rotate(2.4);
      ctx.beginPath(); ctx.ellipse(2, 0, 2 + rand(), .36 + rand() * .5, 0, 0, 6.29); ctx.fill();
    }
    ctx.restore();
  }
  for (const s of solids) {
    if (!['crate', 'pillar', 'bridgePillar', 'pedestal', 'boulder', 'trunk', 'ruin', 'rail', 'stairs'].includes(s.kind)) continue;
    ctx.save();
    ctx.translate(s.x, s.z);
    ctx.rotate(-s.rot || 0);
    ctx.scale((s.hx ?? s.r) + .7, (s.hz ?? s.r) + .7);
    const shade = ctx.createRadialGradient(0, 0, .15, 0, 0, 1);
    shade.addColorStop(0, '#383838');
    shade.addColorStop(.56, '#777');
    shade.addColorStop(1, 'rgba(120,120,120,0)');
    ctx.fillStyle = shade;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.flipY = false;
  return map;
}

export function buildWorld(R, tex, A) {
  const h = habitats[A.spec.id];
  HAZE.setHex(h.haze);
  skyUniforms.uZenith.value.setHex(h.zenith);
  skyUniforms.uDay.value = h.tree ? 1 : 0;
  worldUniforms.uFloor.value.setHex(h.floor);
  worldUniforms.uCoverage.value = h.coverage;
  const water = h.sea === 'water';
  worldUniforms.uSea.value = water ? 1 : 0;
  // Light bounced up from the sea: molten orange, or a faint blue from water.
  worldUniforms.uLavaColor.value.setRGB(...(water ? [.05, .16, .2] : [1, .32, .06]));
  const root = new THREE.Group(), B = new Buckets();
  tex.contact = contactMap(A.solids);
  const mats = {
    rock: surfaceMaterial(tex, { kind: 'rock', scale: 0.2, ash: 0.46, stretch: 0.42, bump: 0.85, bumpTop: 0.5 }),
    darkRock: surfaceMaterial(tex, { kind: 'rock', scale: 0.12, ash: 0.15, tint: 0x8c8782 }),
    brick: surfaceMaterial(tex, { kind: 'brick', space: 'local', scale: 0.3, ash: 0.3, cracks: 0.4, tint: 0xb9b3ab }),
    paving: surfaceMaterial(tex, { kind: 'brick', space: 'local', scale: 0.2, ash: 0.28, cracks: 0.2, tint: 0xcbc6bd }),
    wood: surfaceMaterial(tex, { kind: 'wood', space: 'local', scale: 0.45, cracks: 0, glow: 0.7, sway: true }),
    crate: surfaceMaterial(tex, { kind: 'wood', space: 'local', scale: 0.55, cracks: 0, glow: 0.8, tint: 0xc9c2b8 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x1d1c1b, roughness: 0.55, metalness: 1 }),
    // Aged bronze inlay rather than polished gold.
    gold: new THREE.MeshStandardMaterial({ color: 0x7d5f33, roughness: 0.46, metalness: 1, emissive: 0x140a02 }),
    rope: surfaceMaterial(tex, { kind: 'wood', space: 'local', scale: 3, cracks: 0, glow: 0.5, tint: 0xd8c6a0, sway: true }),
    glow: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(1.9, 0.78, 0.2), roughness: 1 }),
  };
  mats.metal.envMapIntensity = 0.6;
  const rand = mulberry(5);
  const chests = [], braziers = [], vents = [], pedestals = [];

  for (const s of A.solids) {
    if (s.invisible) continue;
    switch (s.kind) {
      case 'island': case 'stone': case 'ledge': {
        const segs = s.r > 12 ? 64 : s.r > 4 ? 32 : 12;
        B.add('rock', rockColumn(s.r, s.top, s.kind === 'island' ? -7 : s.bottom === -9 ? -5 : s.bottom, s.seed || 1, segs, s.kind === 'island' ? 0.8 : 0.84, s.kind === 'island' ? 8 : 0), { x: s.x, z: s.z });
        break;
      }
      case 'walkway': {
        const g = chipBox(s.hx * 2, s.top + 5, s.hz * 2, s.seed, 0.5, [10, 4, 6]);
        g.translate(0, (s.top - 5) / 2, 0);
        B.add('rock', g, { x: s.x, z: s.z, rot: s.rot });
        break;
      }
      case 'tier': case 'altar': {
        const h = s.top - s.bottom, g = new THREE.CylinderGeometry(s.r, s.r * 1.03, h, 96, 2);
        g.translate(0, s.bottom + h / 2, 0);
        B.add('brick', g, { x: s.x, z: s.z, local: true });
        const lip = new THREE.TorusGeometry(s.r - 0.06, 0.07, 4, 64); lip.rotateX(Math.PI / 2); lip.translate(0, s.top - 0.07, 0);
        B.add('paving', lip, { x: s.x, z: s.z, local: true });
        if (s.kind === 'altar') {
          const band = new THREE.CylinderGeometry(s.r + 0.02, s.r + 0.02, 0.12, 96, 1, true); band.translate(0, s.top - 0.75, 0);
          B.add('glow', band, { x: s.x, z: s.z });
        }
        break;
      }
      case 'stairs': {
        const steps = Math.max(3, Math.round(Math.abs(s.y1 - s.y0) / 0.17)), depth = (s.hz * 2) / steps;
        for (let i = 0; i < steps; i++) {
          const topY = s.y0 + ((i + 1) / steps) * (s.y1 - s.y0) - (s.y1 - s.y0) / steps / 2;
          const h = topY - s.bottom, g = chipBox(s.hx * 2, h, depth + 0.02, i + s.id, 0.04, [2, 1, 1]);
          g.translate(0, s.bottom + h / 2, -s.hz + depth * (i + 0.5));
          B.add('brick', g, { x: s.x, z: s.z, rot: s.rot, local: true });
        }
        break;
      }
      case 'pedestal':
        pedestals.push({ x: s.x, y: s.top - .3, z: s.z, scale: s.r / .34, height: 1 });
        break;
      case 'bridgePillar':
        braziers.push({ x: s.x, y: s.top + .1, z: s.z });
        break;
      case 'boulder': B.add('rock', boulderGeo(s.r * 1.05, s.top - G + 0.4, s.seed), { x: s.x, y: G - 0.4, z: s.z }); break;
      case 'pillar': {
        const h = s.top - s.bottom, g = new THREE.CylinderGeometry(s.r * 0.92, s.r, h, s.kind === 'pillar' ? 16 : 12, 4);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const a = Math.atan2(p.getZ(i), p.getX(i)), flute = 1 - 0.05 * Math.max(0, Math.cos(a * 8));
          let y = p.getY(i);
          if (y > h / 2 - 1e-3 && s.kind === 'pillar') y -= N3(p.getX(i) * 3, 0, p.getZ(i) * 3 + s.id) * 0.5;
          p.setXYZ(i, p.getX(i) * flute, y, p.getZ(i) * flute);
        }
        g.computeVertexNormals(); g.translate(0, s.bottom + h / 2, 0);
        B.add('brick', g, { x: s.x, z: s.z, local: true });
        break;
      }
      case 'vaultDeck': {
        const h = s.top - s.bottom, g = chipBox(s.hx * 2, 1.2, s.hz * 2, s.seed, 0.25, [8, 1, 8]);
        g.translate(0, s.top - 0.6, 0);
        B.add('paving', g, { x: s.x, z: s.z, rot: s.rot, local: true });
        const under = rockColumn(Math.hypot(s.hx, s.hz) * 0.82, s.top - 1.1, -7, s.seed, 28, 0.74, 7);
        B.add('rock', under, { x: s.x, z: s.z });
        void h;
        break;
      }
      case 'crate':
        chests.push({ x: s.x, y: G, z: s.z, scale: s.hx, yaw: s.rot });
        break;
      case 'ruin': {
        const h = s.top - s.bottom, g = chipBox(s.hx * 2, h, s.hz * 2, s.seed, 0.12, [6, 4, 2]);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) if (p.getY(i) > h / 2 - 1e-3) p.setY(i, h / 2 - N3(p.getX(i) * 0.9 + s.id, 0, p.getZ(i)) * 0.25);
        g.computeVertexNormals(); g.translate(0, s.bottom + h / 2, 0);
        B.add('brick', g, { x: s.x, z: s.z, rot: s.rot, local: true });
        break;
      }
      case 'bridge': {
        const len = s.hz * 2, w = s.hx * 2;
        const deck = chipBox(w, 0.5, len, s.seed, 0.12, [3, 1, 16]); deck.translate(0, s.top - 0.25, 0);
        B.add('paving', deck, { x: s.x, z: s.z, rot: s.rot, local: true });
        for (const side of [-1, 1]) {
          const inlay = new THREE.BoxGeometry(.075, .022, len - 1.2);
          inlay.translate(side * (s.hx - .52), s.top, 0);
          B.add('gold', inlay, { x: s.x, z: s.z, rot: s.rot });
        }
        // Arch underneath: deep at the abutments, slender at mid-span.
        const arch = new THREE.BoxGeometry(w * 0.86, 1, len, 1, 1, 16), p = arch.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const t = (p.getZ(i) + len / 2) / len, y = p.getY(i);
          const bottom = -(0.5 + 3.2 * Math.pow(1 - Math.sin(Math.PI * t), 1.6));
          p.setY(i, y > 0 ? -0.45 : bottom);
        }
        arch.computeVertexNormals(); arch.translate(0, s.top, 0);
        B.add('brick', arch, { x: s.x, z: s.z, rot: s.rot, local: true });
        break;
      }
      case 'rail': {
        const len = s.hz * 2, posts = Math.floor(len / 1.6);
        const rail = chipBox(0.32, 0.14, len, s.id, 0.03, [1, 1, 12]); rail.translate(0, s.top - 0.07, 0);
        B.add('brick', rail, { x: s.x, z: s.z, rot: s.rot, local: true });
        for (let i = 0; i <= posts; i++) {
          const post = new THREE.CylinderGeometry(0.09, 0.12, 0.5, 6, 1, true); post.translate(0, s.top - 0.39, -len / 2 + (i * len) / posts);
          B.add('brick', post, { x: s.x, z: s.z, rot: s.rot, local: true });
        }
        break;
      }
      case 'planks': {
        const len = s.hz * 2, n = Math.floor(len / 0.3), rope = A.ropes[s.rope], phase = s.rope * 1.7;
        const ropeLen = Math.hypot(rope.b.x - rope.a.x, rope.b.z - rope.a.z);
        const offset = Math.hypot(s.x - (rope.a.x + rope.b.x) / 2, s.z - (rope.a.z + rope.b.z) / 2) * (Math.sign((s.x - rope.a.x) * rope.dir.x + (s.z - rope.a.z) * rope.dir.z - ropeLen / 2) || 1);
        const lat = { lx: Math.cos(s.rot), lz: -Math.sin(s.rot) };
        const sway = { half: 0, offset: ropeLen / 2 + offset, total: ropeLen, phase, ...lat };
        for (let i = 0; i < n; i++) {
          const z = -len / 2 + (i + 0.5) * (len / n), g = new THREE.BoxGeometry(s.hx * 2 * (0.93 + rand() * 0.07), 0.07, 0.26);
          g.rotateZ((rand() - 0.5) * 0.04); g.rotateY((rand() - 0.5) * 0.05);
          g.translate((rand() - 0.5) * 0.06, s.top - 0.035 - rand() * 0.02, z);
          B.add('wood', g, { x: s.x, z: s.z, rot: s.rot, local: true, sway });
        }
        for (const side of [-1, 1]) {
          const beam = new THREE.BoxGeometry(0.14, 0.12, len); beam.translate(side * (s.hx - 0.2), s.top - 0.13, 0);
          B.add('wood', beam, { x: s.x, z: s.z, rot: s.rot, local: true, sway });
        }
        break;
      }
      default: break;
    }
  }
  // Rope handrails across the whole span (the plank gap stays roped), end posts.
  A.ropes.forEach((r, i) => {
    const len = Math.hypot(r.b.x - r.a.x, r.b.z - r.a.z), rot = Math.atan2(r.dir.x, r.dir.z), cx = (r.a.x + r.b.x) / 2, cz = (r.a.z + r.b.z) / 2;
    const lat = { lx: Math.cos(rot), lz: -Math.sin(rot) }, sway = { half: 0, offset: len / 2, total: len, phase: i * 1.7, ...lat };
    for (const side of [-1, 1]) {
      for (const hgt of [1.0, 0.5]) {
        const pts = [];
        for (let k = 0; k <= 24; k++) { const t = k / 24; pts.push(new THREE.Vector3(side * 1.12, G + hgt - Math.sin(Math.PI * t) * 0.28, -len / 2 + t * len)); }
        const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, hgt > 0.8 ? 0.035 : 0.025, 4, false);
        B.add('rope', tube, { x: cx, z: cz, rot, local: true, sway });
      }
      for (let k = 1; k < Math.floor(len / 1.3); k++) {
        const t = (k * 1.3) / len, sag = Math.sin(Math.PI * t) * 0.28;
        const v = new THREE.CylinderGeometry(0.015, 0.015, 1.0 - sag, 3, 1, true); v.translate(side * 1.12, G + (1.0 - sag) / 2, -len / 2 + t * len);
        B.add('rope', v, { x: cx, z: cz, rot, local: true, sway });
      }
      for (const end of [-1, 1]) {
        const post = new THREE.CylinderGeometry(0.09, 0.11, 1.35, 8); post.translate(side * 1.12, G + 0.6, end * (len / 2 - 0.4));
        B.add('crate', post, { x: cx, z: cz, rot, local: true });
      }
    }
  });
  // Geyser vents and vault circles.
  for (const isle of A.isles) {
    const g = isle.geyser, ring = new THREE.TorusGeometry(1.25, 0.32, 5, 20); ring.rotateX(Math.PI / 2); ring.scale(1, 0.45, 1); ring.translate(0, G + 0.03, 0);
    B.add('darkRock', ring, { x: g.x, z: g.z });
    const core = new THREE.CircleGeometry(1.0, 32); core.rotateX(-Math.PI / 2); core.translate(0, G + 0.02, 0);
    B.add('glow', core, { x: g.x, z: g.z });
    vents.push(g);
  }
  for (const v of A.vaults) {
    const ring = new THREE.RingGeometry(v.circleR - 0.14, v.circleR, 96); ring.rotateX(-Math.PI / 2); ring.translate(0, G + 0.015, 0);
    B.add('glow', ring, { x: v.x, z: v.z });
    const inner = new THREE.RingGeometry(v.circleR - 0.5, v.circleR - 0.44, 96); inner.rotateX(-Math.PI / 2); inner.translate(0, G + 0.015, 0);
    B.add('glow', inner, { x: v.x, z: v.z });
  }
  // Distant rock spires in the lava sea for depth.
  const spires = [];
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2, d = 75 + rand() * 64, r = 4 + rand() * 7;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const y = 3 + rand() * (h.tree ? 31 : 13);
    B.add('rock', rockColumn(r, y, -6, i * 13, 10, 1.36), { x, z });
    spires.push({ x, y, z, r });
  }
  if (h.tree && A.spec.id !== 'dunes') {
    // Lower, nearer ring of karst stacks. Keep an open gap opposite
    // each bridge to frame the tower beyond.
    for (let i = 0; i < 24; i++) {
      const a = (i + .5) * Math.PI / 12, d = 66 + rand() * 13;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      const r = 6 + rand() * 5, y = 2 + rand() * 12;
      B.add('rock', rockColumn(r, y, -5, i * 71, 12, 1.14), { x, z });
      spires.push({ x, y, z, r });
    }
  }
  B.build(mats, root);

  instances(root, 'Chest', chests).castShadow = true;
  instances(root, 'Plinth', pedestals).castShadow = true;
  instances(root, 'Beacon', braziers.map(({ x, z }) => ({ x, y: G, z }))).castShadow = true;
  const dial = prop('Dial');
  dial.position.y = A.altar.y;
  root.add(dial);

  // Beyond the playable islands, face the watchtowers in toward the Nest.
  const towers = Array.from({ length: 12 }, (_, i) => {
    const a = i * Math.PI / 6, d = i % 3 ? 100 : 81;
    return { x: Math.sin(a) * d, y: 4, z: Math.cos(a) * d, yaw: a + Math.PI, scale: i % 3 ? .74 : 1.35 };
  });
  instances(root, 'Watchtower', towers);
  const groveQuality = plantGrove(root, A, spires);
  const cullInstances = instanceCuller(root.children.filter((o) => o.isInstancedMesh));
  R.cullProps = (camera, shadows) => {
    const frustum = cullInstances(camera, shadows);
    for (const update of B.batches) update(shadows ? null : frustum);
  };


  // Scattered rubble on island tops (instanced).
  const pebbleGeo = mergeVertices(new THREE.IcosahedronGeometry(1, 0).deleteAttribute('normal').deleteAttribute('uv'));
  { const p = pebbleGeo.attributes.position; for (let i = 0; i < p.count; i++) { const k = 0.75 + N3(p.getX(i) * 2, p.getY(i) * 2, p.getZ(i) * 2) * 0.5; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); } pebbleGeo.computeVertexNormals(); }
  const pebbles = new THREE.InstancedMesh(pebbleGeo, mats.rock, 220);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
  let n = 0;
  const islands = A.solids.filter((s) => s.kind === 'island');
  while (n < 220) {
    const s = islands[(rand() * islands.length) | 0], a = rand() * Math.PI * 2, rr = s.r * (0.82 + rand() * 0.17);
    const x = s.x + Math.cos(a) * rr, z = s.z + Math.sin(a) * rr, k = 0.04 + rand() * rand() * 0.16;
    pos.set(x, s.top + k * 0.1, z); q.setFromEuler(new THREE.Euler(rand() * 0.6, rand() * 3, rand() * 0.6)); sc.set(k * (1 + rand()), k * 0.45, k * (0.8 + rand() * 0.5));
    m4.compose(pos, q, sc); pebbles.setMatrixAt(n++, m4);
  }
  pebbles.castShadow = false; pebbles.receiveShadow = true;
  root.add(pebbles);

  const lava = water ? createWater(tex.flow) : createLava(tex.flow);
  root.add(lava);
  const sky = createSky(tex.flow);
  root.add(sky);
  const backdrop = water ? createCoast(tex.flow) : createBackdrop(tex.flow);
  root.add(backdrop);
  const float = water ? mooredShips(root, A.lava ?? 0) : null;

  const terrain = root.children.filter((o) => o.material?.userData.terrain)
    .map((mesh) => ({ mesh, material: mesh.material }));
  R.onQualityWorld = (q) => {
    groveQuality(q);
    pebbles.visible = q.lod > 0;
    lava.material.uniforms.uWave.value = q.lod ? 1 : 0;
    for (const { mesh, material } of terrain) {
      mesh.material = q.lod ? material : material.userData.simple;
    }
  };
  R.scene.add(root);
  function dispose() {
    root.removeFromParent();
    const materials = new Set(Object.values(mats));
    root.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      if (!o.userData.sharedAsset) o.geometry?.dispose();
      if (o.material && (!o.userData.sharedAsset || o.userData.ownedMaterial)) materials.add(o.material);
    });
    for (const mat of materials) {
      mat.userData.simple?.dispose();
      mat.dispose();
    }
    tex.contact.dispose();
  }
  return { root, lava, sky, mats, braziers, vents, pedestals, float, dispose };
}

export function updateWorld(W, t, lavaLevel) {
  worldUniforms.uTime.value = t;
  worldUniforms.uLava.value = lavaLevel;
  W.lava.position.y = lavaLevel;
  W.float?.(t, lavaLevel);
  W.mats.glow.emissiveIntensity = 0.85 + 0.15 * Math.sin(t * 2.3);
}
