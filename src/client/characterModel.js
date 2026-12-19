// Realistic people: MakeHuman-derived bodies, clothing and hair share one skinned draw per character.
import { figure, hasFigure, peopleSkeleton, peopleMaps } from './collection.js';
import { groundSolid, topAt } from '../shared/collision.js';
import { animate } from './motion.js';
import * as THREE from 'three';

const T = THREE, V = T.Vector3, C = T.Color, PI = Math.PI, TAU = PI * 2;
const { sin, cos, abs, hypot, min, max, atan2 } = Math;
const clamp = (a, l = 0, h = 1) => max(l, min(h, a)), mix = (a, b, k) => a + (b - a) * k;

// Customisation palettes (sRGB hex): skin albedo, hair and the accent worn at the neck.
const complexions = [0xd9a57f, 0xb97f58, 0x94603f, 0x5c3a28, 0xe9c2a6], hairs = [0x3b2314, 0x0f0d0c, 0x6b2f1a, 0xb8925c, 0x46294f], jerseys = [0xc98a1b, 0x1f8c88, 0xb5403c, 0x4268b8, 0x7d54a8, 0xb8577a];
export const TEAM_COLORS = { A: 0x8a5cff, B: 0x16c9b6 };
export const GOLD = 0xc9973e, EMBER = 0xff5a1f;
export { complexions, hairs, jerseys };

const SLOT = { FIXED: 0, SKIN: 1, HAIR: 2, ACCENT: 3, TEAM: 4, EYE: 5 };
const EYE_TILE = 256 / 2048;

// Join the chosen pieces and resolve tints. Source buffers from the GLB stay immutable.
function assemble(names, look, team) {
  const parts = names.map(figure);
  const count = parts.reduce((n, g) => n + g.attributes.position.count, 0);
  const tris = parts.reduce((n, g) => n + g.index.count, 0);
  const P = new Float32Array(count * 3), N = new Float32Array(count * 3), U = new Float32Array(count * 2);
  const K = new Float32Array(count * 3), K2 = new Float32Array(count * 3), Q = new Float32Array(count * 3);
  const SI = new Uint8Array(count * 4), SW = new Float32Array(count * 4), I = new (count > 65535 ? Uint32Array : Uint16Array)(tris);
  const skin = new C(complexions[look.skin] ?? complexions[0]), hair = new C(hairs[look.hair] ?? hairs[0]);
  const tints = [new C(1, 1, 1), skin, hair, new C(jerseys[look.top] ?? jerseys[0]), new C(TEAM_COLORS[team]), new C(1, 1, 1)];
  const brow = hair.clone().multiplyScalar(.7), c = new C(), c2 = new C();
  const iris = ((look.skin ?? 0) + (look.hair ?? 0) * 2 + (look.top ?? 0)) % 4;
  let v = 0, t = 0;
  for (const g of parts) {
    const a = g.attributes, n = a.position.count;
    P.set(a.position.array, v * 3); N.set(a.normal.array, v * 3);
    for (let i = 0; i < n; i++) {
      const o = v + i, tag = a._surface.getW(i), slot = tag & 15, mask = tag >> 4;
      c.setRGB(a.color.getX(i), a.color.getY(i), a.color.getZ(i)).convertSRGBToLinear().multiply(tints[slot] ?? tints[0]);
      c2.copy(mask === 1 || (mask === 2 && look.beard) ? brow : c);
      K[o * 3] = c.r; K[o * 3 + 1] = c.g; K[o * 3 + 2] = c.b;
      K2[o * 3] = c2.r; K2[o * 3 + 1] = c2.g; K2[o * 3 + 2] = c2.b;
      Q[o * 3] = a._surface.getX(i) / 255; Q[o * 3 + 1] = a._surface.getY(i) / 255; Q[o * 3 + 2] = a._surface.getZ(i) / 255 * 4;
      U[o * 2] = a.uv.getX(i) + (slot === SLOT.EYE ? (iris % 2) * EYE_TILE : 0); U[o * 2 + 1] = a.uv.getY(i);
      for (let k = 0; k < 4; k++) { SI[o * 4 + k] = a.skinIndex.getComponent(i, k); SW[o * 4 + k] = a.skinWeight.getComponent(i, k); }
    }
    const idx = g.index.array;
    for (let i = 0; i < idx.length; i++) I[t + i] = idx[i] + v;
    v += n; t += idx.length;
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(P, 3));
  geo.setAttribute('normal', new T.BufferAttribute(N, 3));
  geo.setAttribute('uv', new T.BufferAttribute(U, 2));
  geo.setAttribute('color', new T.BufferAttribute(K, 3));
  geo.setAttribute('color2', new T.BufferAttribute(K2, 3));
  geo.setAttribute('pbr', new T.BufferAttribute(Q, 3));
  geo.setAttribute('skinIndex', new T.BufferAttribute(SI, 4));
  geo.setAttribute('skinWeight', new T.BufferAttribute(SW, 4));
  geo.setIndex(new T.BufferAttribute(I, 1));
  return geo;
}

// Identity-rest bones at the joints baked by tools/people: limbs hang down -Y.
function skeletonFor(gender) {
  const { bones: names, parents, joints } = peopleSkeleton(), J = joints[gender];
  const bones = names.map((name) => { const b = new T.Bone(); b.name = name; return b; });
  names.forEach((name, i) => {
    const p = parents[i], at = J[name], from = p < 0 ? [0, 0, 0] : J[names[p]];
    bones[i].position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
    if (p >= 0) bones[p].add(bones[i]);
  });
  const b = Object.fromEntries(names.map((n, i) => [n, bones[i]]));
  const thigh = J.thighL[1] - J.kneeL[1], shin = J.kneeL[1] - J.footL[1];
  return { bones, b, dim: { hip: J.base[1], thigh, shin, ankle: J.footL[1], k: (thigh + shin) / .709, top: J.head[1] + .2 } };
}

// PBR from vertex attributes and the shared atlas, team rim light, Hunter ember cracks.
export function characterMaterial(team) {
  const maps = peopleMaps();
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, envMapIntensity: 0.9, map: maps?.albedo ?? null, normalMap: maps?.detail ?? null });
  m.userData.uniforms = { uRim: { value: new C(TEAM_COLORS[team]).multiplyScalar(0.14) }, uEmber: { value: 0 }, uTime: { value: 0 }, uFlash: { value: 0 } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 pbr;\nattribute vec3 color2;\nvarying vec3 vPbr;\nvarying vec3 vObj;\nvarying vec3 vColor2;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPbr = pbr;\nvObj = position;\nvColor2 = color2;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vPbr; varying vec3 vObj; varying vec3 vColor2; uniform vec3 uRim; uniform float uEmber; uniform float uTime; uniform float uFlash;
float h3(vec3 p){ p = fract(p * 0.3183 + .1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
      // The detail texture packs a tangent-space normal in RG and the hair mask in B.
      .replace('#include <map_fragment>', `#include <map_fragment>
  #ifdef USE_MAP
    diffuseColor.rgb *= 1.25;   // the atlas stores 0.8 as neutral so dust and wear can brighten
  #endif
  vec3 eggDetail = vec3(.5, .5, 0.);
  #ifdef USE_NORMALMAP
    eggDetail = texture2D(normalMap, vNormalMapUv).xyz;
    // Inside the strand tile the mask is opacity: frayed hair tips instead of a hard rim.
    if (vNormalMapUv.x > .5 && vNormalMapUv.x < .75 && vNormalMapUv.y > .97 && eggDetail.z < .45) discard;
  #endif
  vec3 eggNormal = vec3(eggDetail.xy * 2. - 1., 0.);
  eggNormal.z = sqrt(max(.05, 1. - dot(eggNormal.xy, eggNormal.xy)));`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= mix(vColor.rgb, vColor2, eggDetail.z);')
      .replace('#include <normal_fragment_maps>', T.ShaderChunk.normal_fragment_maps.replaceAll('texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0', 'eggNormal'))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vPbr.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vPbr.y;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += diffuseColor.rgb * step(0.9, vPbr.z) * vPbr.z;
  vec3 vdir = normalize(vViewPosition);
  float fres = pow(1.0 - saturate(dot(normal, vdir)), 3.0);
  totalEmissiveRadiance += uRim * fres;
  totalEmissiveRadiance += vec3(1.0, 0.25, 0.15) * uFlash;
  if (uEmber > 0.0) {
    // Ridged noise → a network of thin glowing veins across the armour.
    float n1 = n3(vObj * 7.0 + vec3(0.0, uTime * 0.15, 0.0)), n2 = n3(vObj * 15.0 + 3.1);
    float crack = smoothstep(0.86, 0.97, 1.0 - abs(n1 * 2.0 - 1.0)) + 0.6 * smoothstep(0.9, 0.98, 1.0 - abs(n2 * 2.0 - 1.0));
    float pulse = 0.75 + 0.25 * sin(uTime * 6.0 + vObj.y * 10.0);
    totalEmissiveRadiance += vec3(4.0, 1.1, 0.25) * crack * vPbr.y * uEmber * pulse;
    totalEmissiveRadiance += vec3(1.6, 0.35, 0.08) * fres * uEmber;
    totalEmissiveRadiance += vec3(6.0, 1.6, 0.3) * step(0.4, vPbr.z) * step(vPbr.z, 0.6) * uEmber;
    diffuseColor.rgb *= mix(1.0, 0.55, uEmber * vPbr.y);
  }`);
  };
  m.customProgramCacheKey = () => 'egg-character' + (m.map ? 1 : 0) + (m.normalMap ? 1 : 0);
  return m;
}

// See-through silhouette for revealed carriers (Nest Alarm) and downed teammates.
export function xrayMaterial(color) {
  return new T.ShaderMaterial({
    uniforms: { uColor: { value: new C(color) }, uAlpha: { value: 0.6 } },
    // Shown only while the character is hidden behind something (the caller checks line of sight).
    transparent: true, depthTest: false, depthWrite: false,
    vertexShader: `#include <common>
#include <skinning_pars_vertex>
varying vec3 vN; varying vec3 vV;
void main(){
  #include <skinbase_vertex>
  #include <begin_vertex>
  #include <beginnormal_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  vN = normalize(normalMatrix * objectNormal); vV = -mvPosition.xyz;
}`,
    fragmentShader: `uniform vec3 uColor; uniform float uAlpha; varying vec3 vN; varying vec3 vV;
void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.6); gl_FragColor = vec4(uColor * (0.6 + f), (0.15 + f) * uAlpha); }`,
  });
}

export function buildCharacter(look, team, role, high = true) {
  const g = look.gender === 1 ? 'f' : 'm', lod = high ? 0 : 1, guard = role !== 0;
  const names = [g + 'Head' + lod, g + 'Hands' + lod, g + (guard ? 'Sentinel' : 'Raider') + lod];
  if (!guard) names.push(g + 'Hair' + (look.cut ?? 0) + '_' + lod);
  if (look.glasses) names.push(g + 'Glasses' + look.glasses);
  const geo = assemble(names.filter(hasFigure), look, team);
  const mat = characterMaterial(team), sk = skeletonFor(g), b = sk.b;
  const skinned = new T.SkinnedMesh(geo, mat);
  skinned.add(b.root);
  skinned.updateMatrixWorld(true);
  skinned.bind(new T.Skeleton(sk.bones));
  skinned.castShadow = true; skinned.receiveShadow = true;
  const rig = {
    strideX: 0, strideZ: 1, drive: 0,
    mesh: skinned, rootBone: b.root, triangles: geo.index.count / 3, material: mat, dim: sk.dim,
    base: b.base, body: b.body, chest: b.chest, neck: b.neck, head: b.head, eyes: [], scarf: b.cloth,
    arms: [{ u: b.uR, l: b.lR, palm: b.palmR, s: -1 }, { u: b.uL, l: b.lL, palm: b.palmL, s: 1 }],
    legs: [{ thigh: b.thighR, knee: b.kneeR, foot: b.footR, s: -1 }, { thigh: b.thighL, knee: b.kneeL, foot: b.footL, s: 1 }],
  };
  skinned.userData.rig = rig;
  rig.xray = new T.SkinnedMesh(geo, xrayMaterial(TEAM_COLORS[team]));
  rig.xray.bind(skinned.skeleton, skinned.bindMatrix);
  rig.xray.visible = false; rig.xray.renderOrder = 20; rig.xray.frustumCulled = false;
  skinned.add(rig.xray);
  // Stable bound encloses jumps, the downed pose, extended arms and cloth.
  // Avoid a CPU skinning pass for bounding-sphere updates.
  skinned.boundingSphere = new T.Sphere(new V(0, .95, 0), 1.7);
  rig.team = team; rig.role = role;
  Object.assign(rig, { air: 0, burst: 0, phase: 0, strong: 0, bend: 0, lean: 0, bank: 0, holding: 0, aim: 0, kick: 0, crawl: 0, stuck: 0, blind: 0, swing: 0, land: 0, turn: 0 });
  return rig;
}
export function disposeRig(rig) {
  rig.mesh.removeFromParent();
  rig.mesh.skeleton.dispose(); rig.mesh.geometry.dispose(); rig.material.dispose(); rig.xray.material.dispose();
}


// ---------------- animation (v1 gait + v2 actions) ----------------
const damp = (a, b, k, dt) => mix(a, b, 1 - Math.exp(-k * dt)), wrap = (x) => atan2(sin(x), cos(x));
const ease = (x) => x * x * (3 - 2 * x);
/**
 * s: { speed, vy, air (0..1), sprint, dash, mantle, stagger, carry, aiming, aimPitch, aimYaw (relative to facing),
 *      act (1 tag, 2 shoot, 3 slam, 4 claw), actAge, stuck, blind, crawl, interact, kneel, landT, emote, menu, gun }
 */
// Clips drive the body when the motion pack is loaded; the procedural pose below supplies arms, cloth and status layers.
export function pose(r, s, t, dt) { proceduralPose(r, s, t, dt); animate(r, s, t, dt); }
function proceduralPose(r, s, t, dt) {
  const { base, body, chest, neck, head, arms, legs, eyes, dim: D } = r, K = D.k;
  const speed = s.crawl ? 0 : min(s.speed, 8), move = clamp(speed / 1.75), fast = clamp((speed - 1.7) / 2.4);
  r.air = damp(r.air, s.air || 0, 19, dt);
  r.burst = damp(r.burst, s.dash ? 1 : 0, 22, dt);
  const air = r.air, fall = clamp(.5 - (s.vy || 0) / 12), dash = r.burst;
  r.strong = damp(r.strong, s.stuck ? 0 : move, 18, dt);
  r.bend = damp(r.bend, s.interact ? 1 : 0, 14, dt);
  r.lean = damp(r.lean, s.dash ? 1.6 : fast * move * (s.sprint ? 1.15 : 1), 9, dt);
  r.holding = damp(r.holding, s.carry ? 1 : 0, 12, dt);
  r.aim = damp(r.aim, s.aiming ? 1 : 0, 16, dt);
  r.kick = max(0, r.kick - dt * 7);
  r.crawl = damp(r.crawl, s.crawl ? 1 : 0, 6, dt);
  r.stuck = damp(r.stuck, s.stuck ? 1 : 0, 10, dt);
  r.blind = damp(r.blind, s.blind ? 1 : 0, 8, dt);
  r.land = max(0, r.land - dt * 5);
  const A = r.strong * (1 - .74 * air) * (1 - .88 * dash), B = r.bend, breathe = sin(t * 2.4 + (s.seed || 0)), stride = mix(1.37, 2.15, fast) + .85 * clamp((speed - 4.5) / 3);
  r.phase = (r.phase + (s.crawl ? (s.crawlSpeed || 0) * 1.4 : speed * (1 - air) * (1 - dash)) * dt / stride) % 1;
  const phase = r.phase * TAU, turn = cos(phase - .29) * A;
  const win = s.emote === 'win' ? 1 : 0, lose = s.emote === 'lose' ? 1 : 0, transform = s.emote === 'transform' ? 1 : 0;
  const land = r.land, act = s.act || 0, k = clamp(s.actAge / (act === 4 ? .3 : act === 1 ? .42 : .3));
  const swing = act === 1 || act === 4 ? Math.sin(k * PI) : 0;
  const stuckWiggle = r.stuck * sin(t * 9.5), crawl = r.crawl;

  const limp = s.limp ? 1 : 0;
  let hip = D.hip - K * (.012 + .03 * A + limp * .05 * Math.max(0, Math.sin(phase)) * A + .035 * fast * A + .024 * cos(phase * 2 - 1.6) * A + .269 * B + .16 * land + .07 * air + .118 * dash - .003 * breathe - .042 * win * sin(t * 9) + .06 * r.stuck + .05 * lose);
  hip = mix(hip, .19, crawl);
  base.position.y = hip; base.position.x = .015 * sin(phase) * A;
  // Project movement onto the moving pelvis. Walking backwards and
  // strafing while aiming must not keep playing a forward run cycle.
  const length = max(.01, hypot(s.forward ?? speed, s.lateral || 0));
  r.strideX = damp(r.strideX, (s.lateral || 0) / length, 19, dt);
  r.strideZ = damp(r.strideZ, (s.forward ?? speed) / length, 19, dt);
  r.drive = damp(r.drive, clamp((s.accel || 0) / 60, -1, 1), 13, dt);
  const turnBank = clamp((s.turnRate || 0) * speed * .02, -.16, .16);
  r.bank = damp(r.bank, turnBank, 12, dt);
  // Delayed cloth response over the back. The clasp stays attached while
  // acceleration, turning and the fall out of a jump lift the loose end.
  const flutter = sin(t * 4 + (s.seed || 0)) * .05 + sin(phase * 2) * .055 * A;
  const drag = .1 + .39 * r.lean + .38 * dash + air * (.05 + .4 * fall);
  r.scarf.rotation.x = damp(r.scarf.rotation.x, drag + flutter - .11 * land, 8, dt);
  r.scarf.rotation.z = damp(r.scarf.rotation.z, .65 * r.bank + .16 * turn + flutter, 6, dt);
  body.rotation.order = chest.rotation.order = 'YXZ';
  const twist = (s.aimYaw || 0) * .5 * r.aim + stuckWiggle * .3 + swing * (act === 1 ? .55 : .4);
  // The spine shares each lean and twist between the lumbar and chest joints.
  const bx = mix(.01 + .12 * r.drive + r.lean * .2 * r.strideZ + B * .95 + (.19 - .31 * fall) * air + .21 * land + .16 * dash + .005 * breathe + .18 * lose - .22 * transform + .12 * r.blind - r.kick * .05, 1.42, crawl);
  const by = -.17 * turn - .13 * B + twist + (s.menu ? -.1 : 0);
  const bz = -.036 * breathe * (1 - A) * .28 + .02 * turn - r.bank - .12 * r.strideX * A + (s.menu ? .03 : 0) + .05 * stuckWiggle;
  body.rotation.set(bx * .55, by * .4, bz * .5);
  chest.rotation.set(bx * .45, by * .6, bz * .5);
  const look = clamp((s.aimYaw || 0) - twist, -1, 1);
  const hx = mix(-r.lean * .148 - .24 * B + .012 * breathe - (s.aimPitch || 0) * .55 + .4 * lose - .4 * transform + .15 * r.blind * sin(t * 3), -1.15, crawl);
  const hy = .13 * turn + look * .7 + (s.menu ? .19 + .04 * sin(t * 1.1) : 0) + .3 * r.blind * sin(t * 2.2);
  const hz = .02 * turn + (s.menu ? -.05 + .01 * breathe : 0);
  neck.rotation.set(hx * .4, hy * .4, hz * .4);
  head.rotation.set(hx * .6, hy * .6, hz * .6);
  const blink = (t + (s.seed || 0) * .82) % 3.81;
  for (const e of eyes) e.scale.y = transform ? 1.2 : 1 - .95 * max(0, 1 - abs(blink - 1.92) / .105);

  for (let i = 0; i < 2; i++) {
    const { thigh, knee, foot, s: side } = legs[i], { u, l, palm } = arms[i];
    // Legs: v1 two-bone gait (planted feet, stride from speed).
    const cycle = (r.phase + i * .5) % 1, contact = mix(.41, .265, fast), sw = clamp((cycle - contact) / (1 - contact)), lift = sin(sw * PI);
    const forward = cycle < contact ? 1 - 2 * cycle / contact : -cos(sw * PI);
    const reach = forward * A * stride * contact * .5 * (limp && i === 0 ? .55 : 1);
    // Shorter crossing step prevents the feet passing through one another.
    const dx = side * clamp(side * reach * r.strideX, -.075, .34);
    let dz = reach * r.strideZ + (1 - A) * (side * (s.menu ? .08 : .03)) - .033 * B;
    let rise = K * A * (.09 + .15 * fast) * lift * (1 + .36 * cos(PI * sw));
    dz = mix(dz, side * mix(.31, .145, fall) * K, air);
    rise = mix(rise, K * (side > 0 ? mix(.29, .053, fall) : mix(.096, .16, fall)), air);
    dz = mix(dz, side * .343 * K, dash);
    rise = mix(rise, K * (side > 0 ? .215 : .02), dash);
    if (r.stuck > .01) { dz = mix(dz, side * .12, r.stuck); rise = mix(rise, max(0, sin(t * 9.5 + i * PI)) * .05, r.stuck); }
    // Sample each sole independently. Respect the visible stair tread
    // while physics continues to use a continuous ramp for smooth travel.
    const leg = legs[i];
    let offset = 0;
    if (s.terrain) {
      const yaw = r.mesh.rotation.y, p = r.mesh.position, x = side * .115 + dx;
      const px = p.x + x*cos(yaw) + dz*sin(yaw), pz = p.z + dz*cos(yaw) - x*sin(yaw);
      const floor = groundSolid(s.terrain, px, pz, p.y + .32);
      if (floor) {
        let y = topAt(floor, px, pz);
        if (floor.t === 'ramp') {
          const step = (floor.y1 - floor.y0) / Math.max(3, Math.round(Math.abs(floor.y1 - floor.y0) / .17));
          y = floor.y0 + (Math.floor((y - floor.y0) / step) + .5) * step;
        }
        if (Math.abs(y - p.y) <= .32) offset = y - p.y;
      }
    }
    leg.offset = damp(leg.offset || 0, offset, 28, dt);
    rise += leg.offset * (1 - lift * .55) * (1 - air);
    const L1 = D.thigh, L2 = D.shin;
    const down = max(.14 * K, hip - D.ankle - rise), ext = clamp(hypot(dz, down), .14 * K, L1 + L2 - .0005);
    let kneeAngle = PI - Math.acos(clamp((L1 ** 2 + L2 ** 2 - ext ** 2) / (2 * L1 * L2), -1, 1));
    let top = -atan2(dz, down) - atan2(L2 * sin(kneeAngle), L1 + L2 * cos(kneeAngle));
    let spread = atan2(dx, down) + side * (.05 + .035 * (s.menu ? 1 : 0) + .135 * B + .038 * air + .1 * r.stuck) * (1 - .5 * A);
    if (crawl > .01) {
      const kick = sin(phase + i * PI) * .25 * clamp(s.crawlSpeed || 0);
      top = mix(top, -1.35 + kick, crawl); kneeAngle = mix(kneeAngle, .35 + max(0, kick), crawl); spread = mix(spread, side * .12, crawl);
    }
    thigh.rotation.order = 'ZXY'; thigh.rotation.set(top, 0, spread); knee.rotation.x = kneeAngle;
    foot.rotation.order = 'XZY'; foot.rotation.set(-top - kneeAngle + .65 * lift * A * (1 - sw) + air * .35, side * (.14 - .1 * A), -spread);

    // Arms: swing, then layered actions. i = 0 right (gun hand), i = 1 left (egg arm).
    const swingArm = (i ? 1 : -1) * turn * r.strideZ;
    let upper = .06 - swingArm * (.42 + .4 * fast) + .012 * breathe, elbow = -.2 - .5 * A - .45 * fast * A, roll = side * (.15 + .03 * A + .01 * breathe), yaw = 0, wrist = .04;
    let elbowSide = 0, wristSide = 0, tw = 0;
    if (s.menu && i) { upper = .39; elbow = -.96; roll = .25; wrist = .08; }
    if (s.gun && i === 0) { upper = mix(upper, .25, .6); elbow = mix(elbow, -.75, .7); roll = mix(roll, -.12, .5); }
    if (s.menu && s.gun && !i) { upper = -.26; elbow = -.45; roll = -.32; wrist = -.12; }
    // Aim: gun arm points along the aim pitch, off hand supports it.
    if (r.aim > .01) {
      const ap = -1.45 - (s.aimPitch || 0);
      if (i === 0) { upper = mix(upper, ap - r.kick * .35, r.aim); elbow = mix(elbow, -.18 + r.kick * .2, r.aim); roll = mix(roll, -.05, r.aim); yaw = mix(yaw, .12, r.aim); }
      else if (r.holding < .5) { upper = mix(upper, ap + .25, r.aim); elbow = mix(elbow, -1.05, r.aim); roll = mix(roll, .55, r.aim); yaw = mix(yaw, -.3, r.aim); }
    }
    // Carry: the egg rides in the left arm against the chest.
    if (i === 1 && r.holding > .01) {
      const h = r.holding;
      upper = mix(upper, -.62 + .05 * turn, h); elbow = mix(elbow, -.73, h);
      roll = mix(roll, .43, h); yaw = mix(yaw, .05, h); wrist = mix(wrist, -.32, h);
    }
    if (air > .1 && !(i === 1 && r.holding > .5) && !(i === 0 && r.aim > .5)) { roll += side * air * (.28 + .53 * fall); upper += air * side * .3 - air * .25; }
    // Pick-up / revive bend.
    if (B > .01) { if (i === 0) { upper = mix(upper, -.6, B); elbow = mix(elbow, -.5, B); } else if (r.holding < .5) { upper = mix(upper, -.5, B); elbow = mix(elbow, -.4, B); } }
    // Tag swipe / claw: right arm sweeps across.
    if (i === 0 && swing > 0) { upper = mix(upper, -1.55, swing); yaw = mix(yaw, mix(-1.1, 1.0, ease(k)), swing); elbow = mix(elbow, -.15, swing); roll = mix(roll, .1, swing); }
    // Ground slam: both arms overhead in the leap.
    if (s.slam) { upper = -2.7; elbow = -.3; roll = side * .3; }
    // Dash: arms swept back.
    if (dash && !(i && r.holding > .5)) {
      upper = mix(upper, .95, .88 * dash); elbow = mix(elbow, -.25, .8 * dash); roll += side * .2 * dash;
    }
    // Mantle: reach up, then push down.
    if (s.mantle != null) {
      const climb = ease(s.mantle);
      upper = -2.4 + 2.3 * climb; elbow = -.4 - .8 * sin(PI * climb); roll = side * .25;
    }
    // Stuck: tugging at the goo.
    if (r.stuck > .01 && !(i === 1 && r.holding > .5)) { upper = mix(upper, .35 + sin(t * 9.5 + i * PI) * .5, r.stuck); elbow = mix(elbow, -1.1, r.stuck); roll = mix(roll, side * .55, r.stuck); }
    // Blinded: shielding the eyes.
    if (r.blind > .01 && !(i === 0 && r.aim > .5)) { upper = mix(upper, -1.85, r.blind); elbow = mix(elbow, -1.75 + .1 * sin(t * 4 + i), r.blind); roll = mix(roll, -side * .1, r.blind); yaw = mix(yaw, -side * .35, r.blind); }
    // Downed: dragging forward with alternating arms.
    if (crawl > .01) { const c = sin(phase + i * PI); upper = mix(upper, -2.4 + c * .45, crawl); elbow = mix(elbow, -.4 - max(0, c) * .6, crawl); roll = mix(roll, side * .35, crawl); }
    if (lose) { upper = mix(upper, .15, .8); elbow = mix(elbow, -.2, .8); roll = side * .08; }
    if (transform) { upper = -.3 + .1 * sin(t * 20); roll = side * 1.25; elbow = -.35; yaw = -.3; }
    if (win) {
      const clap = .5 + .5 * cos(t * 17);
      upper = -1.47; yaw = side * .08; roll = 0; elbow = 0;
      elbowSide = -side * (.25 + .84 * clap); wristSide = -elbowSide; wrist = -.96; tw = side * PI / 2;
    }
    u.rotation.set(upper, yaw, roll, 'YZX');
    l.rotation.set(elbow, 0, elbowSide, 'ZXY');
    palm.rotation.set(wrist, tw, wristSide, 'ZXY');
  }
}
export function kick(r) { r.kick = 1; }
export function landed(r, impact) { r.land = clamp(impact / 12, .3, 1); }
