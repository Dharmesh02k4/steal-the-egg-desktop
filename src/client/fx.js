// Particles, eggs, projectiles, clouds, puddles, zones, extraction skyship and event bursts.
import * as THREE from 'three';
import { CONFIG } from '../shared/game.config.ts';
import { arena } from '../shared/arena.js';
import { EGG } from '../shared/protocol.js';
import { worldUniforms } from './materials.js';

const G = CONFIG.arena.ground;
const V3 = THREE.Vector3;

// ---------------- particles ----------------
function spriteTexture(kind) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  if (kind === 'smoke') {
    for (let i = 0; i < 26; i++) {
      const x = 16 + Math.random() * 32, y = 16 + Math.random() * 32, r = 8 + Math.random() * 16;
      const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    }
  } else {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
class Particles {
  constructor(scene, max, additive, kind) {
    this.max = max; this.n = 0;
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3); this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max); this.life = new Float32Array(max); this.age = new Float32Array(max); this.drag = new Float32Array(max); this.grav = new Float32Array(max); this.grow = new Float32Array(max);
    this.base = new Float32Array(max * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { tex: { value: spriteTexture(kind) }, uScale: { value: 400 }, ...THREE.UniformsLib.fog },
      vertexShader: `attribute float size; attribute vec4 color; varying vec4 vC; uniform float uScale;
#include <fog_pars_vertex>
void main(){ vC = color; vec4 mvPosition = modelViewMatrix * vec4(position, 1.); gl_PointSize = size * uScale / -mvPosition.z; gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`,
      fragmentShader: `uniform sampler2D tex; varying vec4 vC;
#include <fog_pars_fragment>
void main(){ vec4 t = texture2D(tex, gl_PointCoord); gl_FragColor = vec4(vC.rgb * t.rgb, vC.a * t.a); if (gl_FragColor.a < 0.003) discard;
#include <fog_fragment>
}`,
      transparent: true, depthWrite: false, fog: true, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mat = mat;
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 5 : 4;
    scene.add(this.points);
    this.scale = 1;
  }
  spawn(x, y, z, vx, vy, vz, life, size, r, g, b, a, opts = {}) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3);
    this.base.set([r, g, b, a], i * 4);
    this.life[i] = life; this.age[i] = 0; this.size[i] = size;
    this.drag[i] = opts.drag ?? 0.5; this.grav[i] = opts.grav ?? 0; this.grow[i] = opts.grow ?? 0;
  }
  burst(n, x, y, z, speed, life, size, color, opts = {}) {
    const c = new THREE.Color(color), k = Math.ceil(n * this.scale);
    for (let i = 0; i < k; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u), sp = speed * (0.4 + Math.random() * 0.6);
      const up = opts.up ?? 0;
      this.spawn(x + (opts.spread || 0) * (Math.random() - .5), y, z + (opts.spread || 0) * (Math.random() - .5), Math.cos(a) * s * sp, Math.abs(u) * sp * (opts.hemi ? 1 : Math.sign(u)) + up, Math.sin(a) * s * sp,
        life * (0.6 + Math.random() * 0.6), size * (0.6 + Math.random() * 0.8), c.r * (opts.hdr || 1), c.g * (opts.hdr || 1), c.b * (opts.hdr || 1), opts.alpha ?? 1, opts);
    }
  }
  update(dt) {
    let j = 0;
    for (let i = 0; i < this.n; i++) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) continue;
      if (i !== j) {
        this.pos.copyWithin(j * 3, i * 3, i * 3 + 3); this.vel.copyWithin(j * 3, i * 3, i * 3 + 3); this.base.copyWithin(j * 4, i * 4, i * 4 + 4);
        this.life[j] = this.life[i]; this.age[j] = this.age[i]; this.size[j] = this.size[i]; this.drag[j] = this.drag[i]; this.grav[j] = this.grav[i]; this.grow[j] = this.grow[i];
      }
      const d = Math.exp(-this.drag[j] * dt);
      this.vel[j * 3] *= d; this.vel[j * 3 + 1] = this.vel[j * 3 + 1] * d - this.grav[j] * dt; this.vel[j * 3 + 2] *= d;
      this.pos[j * 3] += this.vel[j * 3] * dt; this.pos[j * 3 + 1] += this.vel[j * 3 + 1] * dt; this.pos[j * 3 + 2] += this.vel[j * 3 + 2] * dt;
      this.size[j] += this.grow[j] * dt;
      const t = this.age[j] / this.life[j], fade = Math.min(1, t * 8) * (1 - t) * (1 - t) * 1.6;
      this.col[j * 4] = this.base[j * 4]; this.col[j * 4 + 1] = this.base[j * 4 + 1]; this.col[j * 4 + 2] = this.base[j * 4 + 2]; this.col[j * 4 + 3] = this.base[j * 4 + 3] * Math.min(1, fade);
      j++;
    }
    this.n = j;
    const g = this.points.geometry;
    g.setDrawRange(0, j);
    g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; g.attributes.size.needsUpdate = true;
  }
}

// ---------------- eggs ----------------
function eggGeometry(h = 0.6) {
  const pts = [];
  for (let i = 0; i <= 24; i++) { const t = i / 24, a = t * Math.PI; pts.push(new THREE.Vector2(Math.sin(a) * (0.36 + 0.06 * Math.cos(a)) * h, -Math.cos(a) * 0.5 * h)); }
  return new THREE.LatheGeometry(pts, 36);
}
function eggMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffc23a, roughness: 0.28, metalness: 0.35, emissive: 0xff8a10, emissiveIntensity: 1 });
  m.userData.u = { uTime: worldUniforms.uTime, uPulse: { value: 1 } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vO; uniform float uTime; uniform float uPulse;
float eh(vec3 p){ p = fract(p * .3183 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  float sp = step(.86, eh(floor(vO * 46.)));
  float sss = pow(saturate(dot(normal, normalize(vViewPosition))), 1.8);
  float pulse = .75 + .25 * sin(uTime * 3.2);
  totalEmissiveRadiance = vec3(1.9, .85, .18) * (.35 + .9 * sss) * pulse * uPulse + vec3(3.5, 2.4, .9) * sp * uPulse;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1., .86, .45), sp);`);
  };
  return m;
}

export const colorblind = { value: 0 };
export function createFx(R, quality) {
  const scene = R.scene, A = arena();
  const add = new Particles(scene, 2600, true, 'spark');
  const smoke = new Particles(scene, 1400, false, 'smoke');
  const F = { add, smoke, eggs: [], proj: new Map(), local: [], clouds: [], puddles: [], zones: [], t: 0, lights: [] };
  const setScale = (k) => { add.scale = smoke.scale = k; };
  setScale(quality.particles);

  // Eggs: four meshes + glow sprites + point lights (High/Ultra).
  const eggGeo = eggGeometry(0.62), eggMat = eggMaterial();
  const glowTex = spriteTexture('spark');
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(eggGeo, eggMat); m.castShadow = true;
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(1.6, 0.9, 0.3), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 }));
    halo.scale.setScalar(2.2); m.add(halo);
    const light = new THREE.PointLight(0xffa83a, 6, 7, 2); light.castShadow = false; m.add(light);
    scene.add(m);
    F.eggs.push({ mesh: m, halo, light, state: 0, x: 0, y: 0, z: 0 });
  }
  // Projectile meshes.
  const projGeo = new THREE.SphereGeometry(1, 16, 12);
  const projMats = [
    new THREE.MeshStandardMaterial({ color: 0xffd21f, emissive: new THREE.Color(0.9, 0.6, 0.0), roughness: 0.15, transparent: true, opacity: 0.92 }),
    new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.5, metalness: 0.7 }),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 1.8, 0.3) }),
    new THREE.MeshStandardMaterial({ color: 0xe8e2d0, roughness: 0.8 }),
  ];
  const projSize = [0.2, 0.13, 0.17, 0.25];
  function projMesh(type) { const m = new THREE.Mesh(projGeo, projMats[type]); m.scale.setScalar(projSize[type]); scene.add(m); return m; }
  // Puddle + cloud meshes.
  const puddleGeo = new THREE.CircleGeometry(1, 28); puddleGeo.rotateX(-Math.PI / 2);
  const puddleMat = new THREE.MeshStandardMaterial({ color: 0xf2c014, roughness: 0.05, metalness: 0.1, emissive: 0x3a2800, transparent: true, opacity: 0.92, polygonOffset: true, polygonOffsetFactor: -2 });
  // Zone domes.
  const domeMat = () => new THREE.ShaderMaterial({
    uniforms: { uTime: worldUniforms.uTime, uWarn: { value: 0 }, uColor: { value: new THREE.Color(0.25, 1, 0.82) }, uOpen: { value: 0 }, uCB: colorblind },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uTime, uWarn, uOpen, uCB; uniform vec3 uColor; varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main(){ float f = pow(1. - abs(dot(normalize(vN), normalize(vV))), 2.2);
  vec2 g = vec2(atan(vP.z, vP.x) * 4.0, vP.y * 2.2);
  vec2 cell = abs(fract(g + vec2(.5 * floor(g.y), 0.)) - .5);
  float hex = smoothstep(.46, .5, max(cell.x * 1.15, cell.y)) * .35 + smoothstep(.97, 1., fract(vP.y * .7 - uTime * .25)) * .6;
  float base = smoothstep(1.2, 0., vP.y) * .5;
  hex += uCB * step(.55, fract((atan(vP.z, vP.x) * 6. + vP.y * 3.) )) * .35; // colorblind: diagonal stripes
  float flick = uWarn > .5 ? .55 + .45 * step(.5, fract(uTime * 3.)) : 1.;
  vec3 c = mix(uColor, vec3(1., .3, .2), uWarn * .6);
  gl_FragColor = vec4(c * (f * .7 + hex * .18 + base) * flick * uOpen * .8, 1.); }`,
  });
  const domeGeo = new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2);
  const ringGeo = new THREE.RingGeometry(0.97, 1, 96); ringGeo.rotateX(-Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    const g = new THREE.Group();
    const dome = new THREE.Mesh(domeGeo, domeMat()); dome.scale.set(CONFIG.zones.radius, CONFIG.zones.radius * 0.7, CONFIG.zones.radius); g.add(dome);
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.2, 1.6), transparent: true, opacity: 0.9, depthWrite: false })); ring.scale.setScalar(CONFIG.zones.radius); ring.position.y = 0.04; g.add(ring);
    g.visible = false; scene.add(g);
    F.zones.push({ g, dome, ring, open: 0 });
  }
  // Extraction: skyship + tractor beam.
  const ship = buildSkyship();
  ship.visible = false; scene.add(ship);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(CONFIG.extraction.radius, CONFIG.extraction.radius, 30, 48, 1, true), new THREE.ShaderMaterial({
    uniforms: { uTime: worldUniforms.uTime, uOn: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float uTime, uOn; varying vec2 vU;
void main(){ float s = .5 + .5 * sin(vU.y * 40. + uTime * 6.);
  float streak = .5 + .5 * sin(vU.x * 75.4 + sin(vU.y * 9. - uTime * 2.) * 2.);
  float fade = smoothstep(0., .08, vU.y) * smoothstep(1., .35, vU.y);
  gl_FragColor = vec4(vec3(.35, .95, 1.6) * (.08 + .14 * s + .16 * streak * streak) * fade * uOn, 1.); }`,
  }));
  beam.position.y = G + 15; beam.visible = false; scene.add(beam);
  F.ship = ship; F.beam = beam;

  // Ambient ash and embers around the camera.
  F.ambient = (cam, dt, eruption) => {
    const n = (2 + eruption * 6) * add.scale;
    for (let i = 0; i < n * dt * 30; i++) {
      const x = cam.x + (Math.random() - 0.5) * 60, z = cam.z + (Math.random() - 0.5) * 60;
      add.spawn(x, worldUniforms.uLava.value + Math.random() * 2, z, (Math.random() - .5) * .6, 1.2 + Math.random() * 2.5, (Math.random() - .5) * .6, 4 + Math.random() * 3, 0.06 + Math.random() * 0.06, 3, 0.9, 0.2, 1, { drag: 0.2 });
    }
    for (let i = 0; i < (1 + eruption * 10) * smoke.scale * dt * 20; i++) {
      const x = cam.x + (Math.random() - 0.5) * 50, z = cam.z + (Math.random() - 0.5) * 50;
      smoke.spawn(x, cam.y + 6 + Math.random() * 8, z, 0.4, -0.6 - Math.random() * 0.4, 0.2, 7, 0.07, 0.25, 0.24, 0.24, 0.8, { drag: 0.05 });
    }
  };
  F.braziers = (list, dt) => {
    for (const b of list) if (Math.random() < 18 * dt * add.scale) add.spawn(b.x + (Math.random() - .5) * .5, b.y, b.z + (Math.random() - .5) * .5, (Math.random() - .5) * .3, 1.2 + Math.random(), (Math.random() - .5) * .3, 0.6 + Math.random() * 0.4, 0.35, 4, 1.3, 0.25, 1, { drag: 1, grow: -0.3 });
  };
  F.setScale = setScale;
  F.setLights = (on) => { for (const e of F.eggs) e.light.visible = on; };
  F.setLights(quality.shadow >= 2048);
  return F;
}

function buildSkyship() {
  const g = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({ color: 0x4b3624, roughness: 0.6, metalness: 0.2 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xb88a3c, roughness: 0.3, metalness: 1 });
  const canvas = new THREE.MeshStandardMaterial({ color: 0x8c7a62, roughness: 0.9 });
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 1.8, 2.6) });
  const prof = [];
  for (let i = 0; i <= 16; i++) { const t = i / 16; prof.push(new THREE.Vector2(Math.sin(t * Math.PI) * 2.4, t * 12 - 6)); }
  const hull = new THREE.Mesh(new THREE.LatheGeometry(prof, 24), hullMat); hull.rotation.x = Math.PI / 2; hull.scale.set(1, 1, 0.6); g.add(hull);
  const env = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), canvas); env.scale.set(4.2, 3.2, 9.5); env.position.y = 5.2; g.add(env);
  for (const s of [-1, 1]) {
    const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 2.2, 16), brass); eng.rotation.x = Math.PI / 2; eng.position.set(s * 3.4, 1.2, -3); g.add(eng);
    const ex = new THREE.Mesh(new THREE.CircleGeometry(0.6, 16), glow); ex.position.set(s * 3.4, 1.2, -4.12); ex.rotation.y = Math.PI; g.add(ex);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.15, 2.6, 3), hullMat); fin.position.set(s * 1.8, 5.5, -8.2); fin.rotation.z = s * 0.6; g.add(fin);
  }
  const deck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.25, 9), hullMat); deck.position.y = 1.1; g.add(deck);
  const lamp = new THREE.PointLight(0x7fd8ff, 30, 30, 1.6); lamp.position.y = -1; g.add(lamp);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// ---------------- per-frame updates from match state ----------------
const eggOffsets = [];
const NEST_VIEW = { eggs: arena().eggSpots.map((e, id) => ({ id, state: 0, x: e.x, y: e.y, z: e.z, carrier: -1 })), proj: [], clouds: [], puddles: [], zones: [], extraction: null };
export function updateFx(F, M, dt, opts) {
  F.t += dt;
  F.add.update(dt); F.smoke.update(dt);
  if (!M) M = NEST_VIEW; // menus and lobby: eggs rest on the altar
  const A = arena();
  // Eggs.
  M.eggs.forEach((e, i) => {
    const E = F.eggs[i], m = E.mesh;
    const hidden = e.state === EGG.EXTRACTED || e.state === EGG.SECURED || e.state === EGG.LOST || (e.state === EGG.CARRIED && opts.carriedHidden?.(e));
    m.visible = !hidden;
    if (hidden) return;
    if (e.state === EGG.CARRIED && opts.eggAnchor) {
      const p = opts.eggAnchor(e.carrier);
      if (p) { m.position.copy(p.pos); m.quaternion.copy(p.quat); m.scale.setScalar(0.72); }
    } else {
      const k = 1 - Math.exp(-dt * 18);
      m.position.x += (e.x - m.position.x) * k; m.position.y += (e.y + 0.32 - m.position.y) * k; m.position.z += (e.z - m.position.z) * k;
      if (Math.abs(m.position.x - e.x) > 6 || Math.abs(m.position.z - e.z) > 6) m.position.set(e.x, e.y + 0.32, e.z);
      m.rotation.set(0, F.t * 0.6 + i, e.state === EGG.TOSSED || e.state === EGG.FLYBACK ? F.t * 8 : 0);
      m.scale.setScalar(1);
      if (e.state === EGG.NEST || e.state === EGG.VAULT) m.position.y += Math.sin(F.t * 2 + i) * 0.04;
      if (e.state === EGG.FLYBACK && Math.random() < 0.6) F.add.spawn(m.position.x, m.position.y, m.position.z, 0, 0, 0, 0.6, 0.25, 3, 2, 0.6, 1);
    }
    E.halo.material.opacity = 0.45 + 0.15 * Math.sin(F.t * 3 + i);
  });
  // Projectiles: server ones (except my own, drawn locally).
  const seen = new Set();
  for (const q of M.proj) {
    if (q.owner === opts.me && opts.localShots) continue;
    seen.add(q.id);
    let P = F.proj.get(q.id);
    if (!P) { P = { mesh: projMesh(F, q.type), type: q.type }; F.proj.set(q.id, P); P.mesh.position.set(q.x, q.y, q.z); }
    P.x = q.x; P.y = q.y; P.z = q.z; P.vx = q.vx; P.vy = q.vy; P.vz = q.vz; P.age = 0;
  }
  for (const [id, P] of F.proj) {
    if (!seen.has(id)) { P.mesh.removeFromParent(); F.proj.delete(id); continue; }
    P.age += dt;
    P.mesh.position.set(P.x + P.vx * P.age, P.y + P.vy * P.age, P.z + P.vz * P.age);
    trail(F, P.type, P.mesh.position);
  }
  // Local cosmetic shots.
  for (const L of F.local) {
    L.age += dt;
    L.vy -= L.g * dt;
    const nx = L.mesh.position.x + L.vx * dt, ny = L.mesh.position.y + L.vy * dt, nz = L.mesh.position.z + L.vz * dt;
    const hit = opts.raycast?.(L.mesh.position, nx, ny, nz);
    if (hit || L.age > 3 || ny < worldUniforms.uLava.value - 1) { L.dead = true; impactFx(F, L.type, hit ? hit.x : nx, hit ? hit.y : ny, hit ? hit.z : nz); opts.onLocalImpact?.(L, hit); continue; }
    L.mesh.position.set(nx, ny, nz);
    trail(F, L.type, L.mesh.position);
  }
  F.local = F.local.filter((L) => { if (L.dead) L.mesh.removeFromParent(); return !L.dead; });
  // Smoke clouds: keep each cloud dense while it lives.
  for (const c of M.clouds) {
    const life = CONFIG.smoke.cloudSec, left = 1 - c.t / life, R0 = CONFIG.smoke.cloudRadius;
    const n = Math.ceil(26 * dt * 60 * F.smoke.scale * left);
    for (let i = 0; i < n / 6; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * R0 * 0.85;
      F.smoke.spawn(c.x + Math.cos(a) * r, Math.max(c.y - 0.5, G) + Math.random() * 3.2, c.z + Math.sin(a) * r, (Math.random() - .5) * .4, 0.15, (Math.random() - .5) * .4, 2.2, 3.2 + Math.random() * 2, 0.55, 0.56, 0.58, 0.55, { drag: 0.4, grow: 0.3 });
    }
  }
  // Goo puddles.
  while (F.puddles.length < M.puddles.length) { const m = new THREE.Mesh(puddleGeoCache(), puddleMatCache()); m.receiveShadow = true; F.add.points.parent.add(m); F.puddles.push(m); }
  F.puddles.forEach((m, i) => {
    const g = M.puddles[i];
    m.visible = !!g;
    if (!g) return;
    const left = 1 - g.t / CONFIG.glue.puddleSec, k = Math.min(1, g.t * 6) * (0.4 + 0.6 * Math.min(1, left * 4));
    m.position.set(g.x, g.y + 0.025, g.z); m.scale.setScalar(CONFIG.glue.puddleRadius * k);
  });
  // Zones.
  F.zones.forEach((Z, i) => {
    const z = M.zones[i];
    const open = z && (z.state === 1 || z.state === 2 || (i === 0 && M.phase === 3));
    Z.open += ((open ? 1 : 0) - Z.open) * Math.min(1, dt * 2.5);
    Z.g.visible = Z.open > 0.01;
    if (!z) return;
    const site = z.kind ? A.vaults[z.idx] : A.isles[z.idx];
    Z.g.position.set(site.x, G, site.z);
    const inside = opts.camPos && Math.hypot(opts.camPos.x - site.x, opts.camPos.z - site.z) < CONFIG.zones.radius;
    Z.dome.material.uniforms.uOpen.value = Z.open * (inside ? 0.28 : 0.8);
    Z.dome.material.uniforms.uWarn.value = z.state === 2 ? 1 : 0;
    Z.ring.material.opacity = 0.9 * Z.open;
    if (open && Math.random() < 30 * dt * F.add.scale) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * CONFIG.zones.radius;
      F.add.spawn(site.x + Math.cos(a) * r, G + 0.1, site.z + Math.sin(a) * r, 0, 0.8 + Math.random(), 0, 2.5, 0.12, 0.4, 2, 1.5, 0.8, { drag: 0.1 });
    }
  });
  // Skyship descends at 1:30 and hovers over the extraction isle.
  const X = M.extraction;
  if (X) {
    const isle = A.isles[X.isle], tl = M.phaseName === 'escape' ? M.t : -1;
    const k = tl < 0 ? -1 : (tl - (X.at - CONFIG.extraction.warnSec)) / CONFIG.extraction.warnSec;
    F.ship.visible = k > 0;
    if (k > 0) {
      const d = Math.max(0, 1 - Math.min(1, k)), e = d * d;
      F.ship.position.set(isle.x + e * 40, G + 9 + e * 60 + Math.sin(F.t * 0.8) * 0.3, isle.z - e * 70);
      F.ship.rotation.y = Math.atan2(-isle.x, -isle.z) + Math.sin(F.t * 0.4) * 0.05;
    }
    F.beam.visible = tl >= X.at;
    F.beam.position.set(isle.x, G + 4, isle.z);
    F.beam.scale.set(1, 0.3, 1);
    F.beam.material.uniforms.uOn.value = F.beam.visible ? 1 : 0;
  } else { F.ship.visible = false; F.beam.visible = false; }
}
let pg, pm;
const puddleGeoCache = () => (pg ??= (() => { const g = new THREE.CircleGeometry(1, 28); g.rotateX(-Math.PI / 2); return g; })());
const puddleMatCache = () => (pm ??= new THREE.MeshStandardMaterial({ color: 0xf2c014, roughness: 0.05, metalness: 0.1, emissive: 0x3a2800, transparent: true, opacity: 0.92, polygonOffset: true, polygonOffsetFactor: -2 }));
const projGeoC = new THREE.SphereGeometry(1, 16, 12);
const projMatsC = [
  new THREE.MeshStandardMaterial({ color: 0xffd21f, emissive: new THREE.Color(0.9, 0.6, 0.0), roughness: 0.15, transparent: true, opacity: 0.92 }),
  new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.5, metalness: 0.7 }),
  new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 1.8, 0.3) }),
  new THREE.MeshStandardMaterial({ color: 0xe8e2d0, roughness: 0.8 }),
];
const projSizeC = [0.2, 0.13, 0.17, 0.25];
function projMesh(F, type) { const m = new THREE.Mesh(projGeoC, projMatsC[type]); m.scale.setScalar(projSizeC[type]); F.add.points.parent.add(m); return m; }

function trail(F, type, p) {
  if (type === 0) F.add.spawn(p.x, p.y, p.z, 0, 0, 0, 0.35, 0.18, 1.6, 1.2, 0.1, 0.6);
  else if (type === 1) F.smoke.spawn(p.x, p.y, p.z, 0, 0.2, 0, 0.8, 0.35, 0.5, 0.5, 0.52, 0.5, { grow: 0.8 });
  else if (type === 2) { F.add.spawn(p.x, p.y, p.z, (Math.random() - .5), (Math.random() - .5), (Math.random() - .5), 0.3, 0.45, 4, 1.2, 0.2, 1); }
}

// Shooter's client spawns its cosmetic projectile instantly (05-tech §3).
export function localShot(F, type, o, v, g) {
  const m = projMesh(F, type);
  m.position.set(o.x, o.y, o.z);
  F.local.push({ type, mesh: m, vx: v.x, vy: v.y, vz: v.z, g, age: 0 });
}

export function impactFx(F, type, x, y, z) {
  if (type === 0) { F.add.burst(18, x, y, z, 4, 0.5, 0.25, 0xffcc22, { grav: 9, hdr: 1.6 }); }
  else if (type === 1) { F.smoke.burst(24, x, y, z, 3, 1.6, 1.8, 0x9a9ca2, { grow: 1.6, drag: 2, alpha: 0.7 }); F.add.burst(10, x, y, z, 3, 0.3, 0.3, 0xffffff, { hdr: 2 }); }
  else if (type === 2) { F.add.burst(24, x, y, z, 6, 0.45, 0.3, 0xff7a22, { grav: 6, hdr: 3 }); F.smoke.burst(6, x, y, z, 1.5, 1, 0.8, 0x302620, { grow: 1 }); }
  else if (type === 3) { F.add.burst(8, x, y, z, 2, 0.4, 0.3, 0xffffff); }
}

// Event-driven bursts (positions resolved by the caller).
export const fxEvent = {
  dust(F, p, k = 1) { F.smoke.burst(10 * k, p.x, p.y + 0.05, p.z, 2.2 * k, 0.7, 0.45, 0x8a7a6c, { hemi: true, drag: 3, grow: 1, alpha: 0.6 }); },
  dash(F, p, dir) { for (let i = 0; i < 10; i++) F.add.spawn(p.x - dir.x * i * 0.15, p.y + 0.5 + Math.random(), p.z - dir.z * i * 0.15, -dir.x * 2, 0, -dir.z * 2, 0.3, 0.3, 1.2, 1.4, 1.6, 0.4); },
  muzzle(F, p, type) { const c = [0xffd21f, 0xcfd2d8, 0xff7a22, 0xffffff][type] ?? 0xffffff; F.add.burst(8, p.x, p.y, p.z, 2.5, 0.12, 0.25, c, { hdr: 3 }); },
  gust(F, o, d) {
    for (let i = 0; i < 70 * F.add.scale; i++) {
      const t = Math.random(), sp = 10 + Math.random() * 8, a = (Math.random() - .5) * 0.7, b = (Math.random() - .5) * 0.7;
      F.add.spawn(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t, (d.x + a * d.z) * sp, (d.y + b) * sp * 0.6, (d.z - a * d.x) * sp, 0.4, 0.38, 2.2, 2.5, 2.8, 0.75, { drag: 4, grow: 0.8 });
    }
  },
  slam(F, p) {
    for (let i = 0; i < 64; i++) { const a = (i / 64) * Math.PI * 2; F.smoke.spawn(p.x + Math.cos(a) * 0.6, p.y + 0.1, p.z + Math.sin(a) * 0.6, Math.cos(a) * 9, 0.6, Math.sin(a) * 9, 0.9, 1.1, 0.55, 0.45, 0.38, 0.75, { drag: 3.5, grow: 1.5 }); }
    F.add.burst(40, p.x, p.y + 0.2, p.z, 7, 0.5, 0.25, 0xff6a1a, { hdr: 3, grav: 8, hemi: true });
  },
  geyserWarn(F, g) { F.add.burst(14, g.x, g.y + 0.05, g.z, 1.2, 0.6, 0.4, 0xff5a10, { hdr: 3, hemi: true, spread: 2 }); },
  geyser(F, g) {
    for (let i = 0; i < 160 * F.add.scale; i++) F.add.spawn(g.x + (Math.random() - .5) * 2.2, g.y, g.z + (Math.random() - .5) * 2.2, (Math.random() - .5) * 2.5, 10 + Math.random() * 9, (Math.random() - .5) * 2.5, 0.9 + Math.random() * 0.6, 0.5, 5, 1.4, 0.2, 1, { grav: 14, drag: 0.4 });
    F.smoke.burst(30, g.x, g.y + 2, g.z, 3, 2.2, 2.4, 0x2a1d18, { up: 3, grow: 2, alpha: 0.8 });
  },
  lava(F, p) { F.add.burst(60, p.x, p.y, p.z, 6, 0.9, 0.35, 0xff6a10, { hdr: 4, grav: 12, hemi: true, up: 4 }); F.smoke.burst(14, p.x, p.y + 0.5, p.z, 2, 2, 2, 0x2a201c, { grow: 2, up: 2 }); },
  sparkle(F, p) { F.add.burst(30, p.x, p.y, p.z, 3, 0.8, 0.22, 0xffd27a, { hdr: 3, hemi: true }); },
  transform(F, p) { F.add.burst(90, p.x, p.y + 1, p.z, 6, 1.2, 0.35, 0xff4a12, { hdr: 4, grav: -1 }); F.smoke.burst(20, p.x, p.y + 0.5, p.z, 3, 1.5, 1.6, 0x241a16, { grow: 2 }); },
  bust(F, p) { F.add.burst(40, p.x, p.y + 1, p.z, 5, 0.7, 0.3, 0xffe9a0, { hdr: 2.5 }); },
  hit(F, p) { F.add.burst(14, p.x, p.y + 1.1, p.z, 3.5, 0.35, 0.22, 0xff8040, { hdr: 2.5 }); },
  heat(F, p, dt) { if (Math.random() < 40 * dt * F.add.scale) F.add.spawn(p.x + (Math.random() - .5) * .7, p.y + Math.random() * 1.8, p.z + (Math.random() - .5) * .7, 0, 1 + Math.random(), 0, 0.7, 0.14, 4, 1.1, 0.2, 1, { drag: 0.5 }); },
  revive(F, p) { F.add.burst(30, p.x, p.y + 0.6, p.z, 2.5, 0.9, 0.25, 0x6affd8, { hdr: 2.5, grav: -2 }); },
};
void eggOffsets; void V3;
