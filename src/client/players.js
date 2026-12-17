// Characters in the scene: rigs, guns, name tags, outlines and per-frame posing.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildCharacter, disposeRig, pose, kick, landed, TEAM_COLORS, EMBER } from './characterModel.js';
import { ROLE, LIFE } from '../shared/protocol.js';
import { CONFIG } from '../shared/game.config.ts';

const std = (color, rough = 0.4, metal = 0.8, emissive = 0x000000) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive });

// Procedural gun models; barrel along +Z.
function gunModel(kind) {
  const g = new THREE.Group(), dark = std(0x24262b, 0.45, 0.9), brass = std(0xb7893d, 0.3, 1), grip = std(0x3a2a20, 0.7, 0);
  const add = (geo, m, x, y, z, rx = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.x = rx; o.castShadow = true; g.add(o); return o; };
  if (kind === 0) { // Glue Gun: pressurised tank + nozzle
    add(new THREE.BoxGeometry(0.07, 0.09, 0.26), dark, 0, 0, 0.05);
    add(new THREE.CylinderGeometry(0.055, 0.055, 0.18, 16), new THREE.MeshStandardMaterial({ color: 0xffd21f, roughness: 0.1, metalness: 0, emissive: 0x6a4800, transparent: true, opacity: 0.9 }), 0, 0.085, 0.03, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.02, 0.035, 0.16, 12), brass, 0, 0, 0.24, Math.PI / 2);
    add(new THREE.BoxGeometry(0.04, 0.1, 0.05), grip, 0, -0.08, -0.02);
  } else if (kind === 1) { // Smoke launcher: revolving drum
    add(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 8), dark, 0, 0.01, 0.06, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.045, 0.045, 0.2, 16), std(0x3c4048, 0.4, 0.9), 0, 0.01, 0.2, Math.PI / 2);
    add(new THREE.BoxGeometry(0.05, 0.05, 0.22), dark, 0, -0.04, 0.0);
    add(new THREE.BoxGeometry(0.04, 0.1, 0.05), grip, 0, -0.1, -0.02);
  } else if (kind === 2) { // Gust Blaster: flared bell + fan ring
    const pts = []; for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push(new THREE.Vector2(0.03 + t * t * 0.08, t * 0.22)); }
    const bell = add(new THREE.LatheGeometry(pts, 20), brass, 0, 0, 0.12, Math.PI / 2); bell.material.side = THREE.DoubleSide;
    add(new THREE.TorusGeometry(0.06, 0.012, 8, 20), dark, 0, 0, 0.12);
    add(new THREE.BoxGeometry(0.06, 0.08, 0.16), dark, 0, 0, 0.0);
    add(new THREE.BoxGeometry(0.04, 0.1, 0.05), grip, 0, -0.08, -0.02);
  } else { // Ember blaster (Hunter)
    add(new THREE.BoxGeometry(0.09, 0.11, 0.32), std(0x1b1a1a, 0.5, 0.9), 0, 0, 0.06);
    add(new THREE.CylinderGeometry(0.03, 0.04, 0.2, 12), std(0x2a2522, 0.4, 1), 0, 0.01, 0.28, Math.PI / 2);
    add(new THREE.BoxGeometry(0.1, 0.02, 0.2), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 1.4, 0.2) }), 0, 0.065, 0.06);
    add(new THREE.BoxGeometry(0.04, 0.11, 0.05), grip, 0, -0.09, -0.02);
  }
  return mergeGun(g);
}
// One lit mesh (vertex colours + per-vertex roughness/metalness via colour) and at most one emissive mesh.
const gunMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.75 });
function mergeGun(g) {
  g.updateMatrixWorld(true);
  const lit = [], glow = [];
  let glowMat = null;
  g.children.forEach((o) => {
    const geo = o.geometry.clone().applyMatrix4(o.matrix);
    for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal') geo.deleteAttribute(k);
    const isGlow = o.material.isMeshBasicMaterial || (o.material.emissive && o.material.emissive.getHex() > 0) || o.material.transmission;
    if (isGlow) { glow.push(geo); glowMat = o.material; return; }
    const c = o.material.color, n = geo.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    lit.push(geo);
  });
  const out = new THREE.Group();
  const a = new THREE.Mesh(mergeGeometries(lit.map((x) => x.index ? x.toNonIndexed() : x)), gunMat); a.castShadow = true; out.add(a);
  if (glow.length) out.add(new THREE.Mesh(mergeGeometries(glow.map((x) => x.index ? x.toNonIndexed() : x)), glowMat));
  return out;
}
let shadowTex;
function blobShadow() {
  if (!shadowTex) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    shadowTex = new THREE.CanvasTexture(c);
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  m.rotation.x = -Math.PI / 2; m.renderOrder = 2;
  return m;
}

// Stuck: glossy goo blob with drips around the feet (06 §4).
let gooGeo, gooMat;
function gooBlob() {
  if (!gooGeo) {
    const g = new THREE.SphereGeometry(0.62, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x);
      const k = 1 + 0.18 * Math.sin(a * 5) + 0.1 * Math.sin(a * 11 + 1);
      p.setXYZ(i, x * k, y * (0.55 + 0.25 * Math.sin(a * 3)), z * k);
    }
    g.computeVertexNormals(); gooGeo = g;
    gooMat = new THREE.MeshPhysicalMaterial({ color: 0xffc81a, roughness: 0.08, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, emissive: 0x3a2400, transparent: true, opacity: 0.93 });
  }
  const m = new THREE.Mesh(gooGeo, gooMat); m.visible = false; m.renderOrder = 3; return m;
}
export function createPlayers(R, labelsEl) {
  const scene = R.scene, list = [], cache = new Map();
  const P = { list, high: true };
  const keyOf = (look, team, roleKind, high) => JSON.stringify([look, team, roleKind, high]);
  P.ensure = (lineup, roles, meSeat, opts = {}) => {
    lineup.forEach((l, i) => {
      const role = roles[i] ?? 0, roleKind = role === ROLE.STEALER ? 0 : 1;
      const high = opts.allHigh || (opts.heroHigh && i === 0) || (i === meSeat && P.high);
      const key = keyOf(l.look, l.team, roleKind, high);
      let e = list[i];
      if (!e) { e = list[i] = { seat: i, tag: null, rig: null, key: '', gunKind: -1, shadow: blobShadow(), goo: gooBlob(), anim: {} }; scene.add(e.shadow, e.goo); }
      e.name = l.name; e.team = l.team; e.bot = l.bot; e.role = role;
      if (e.key !== key) {
        if (e.rig) { e.rig.mesh.removeFromParent(); cache.set(e.key, e.rig); }
        let rig = cache.get(key);
        if (rig) cache.delete(key); else rig = buildCharacter(l.look, l.team, roleKind, high);
        e.rig = rig; e.key = key; e.gunKind = -1;
        scene.add(rig.mesh);
      }
      if (!e.tag && labelsEl) { e.tag = document.createElement('div'); e.tag.className = 'nametag'; labelsEl.appendChild(e.tag); }
    });
    while (list.length > lineup.length) { const e = list.pop(); e.rig.mesh.removeFromParent(); e.shadow.removeFromParent(); e.goo.removeFromParent(); e.tag?.remove(); }
  };
  P.clear = () => {
    for (const e of list) { e.rig.mesh.removeFromParent(); e.shadow.removeFromParent(); e.goo.removeFromParent(); e.tag?.remove(); cache.set(e.key, e.rig); }
    list.length = 0;
    if (cache.size > 24) { for (const [k, r] of cache) { disposeRig(r); cache.delete(k); if (cache.size <= 12) break; } }
  };
  function setGun(e, kind) {
    if (e.gunKind === kind) return;
    e.gun?.removeFromParent();
    e.gunKind = kind;
    if (kind < 0) { e.gun = null; return; }
    e.guns ??= {};
    e.gun = e.guns[kind] ??= gunModel(kind);
    e.gun.position.set(0, -0.11, 0.035); e.gun.rotation.set(Math.PI / 2, 0, 0);
    e.rig.arms[0].palm.add(e.gun);
  }
  const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
  // Where a carried egg sits: against the chest in the left arm.
  P.eggAnchor = (seat) => {
    const e = list[seat];
    if (!e?.rig?.mesh.visible) return null;
    e.rig.body.updateWorldMatrix(true, false);
    tmpV.set(0.06, 0.27, 0.27).applyMatrix4(e.rig.body.matrixWorld);
    e.rig.body.getWorldQuaternion(tmpQ);
    return { pos: tmpV, quat: tmpQ };
  };
  /**
   * views[i]: decoded/interpolated frame (+ x,y,z,facing). opts: { t, dt, me, myTeam, camera, eruption, emotes, phase }
   */
  P.update = (views, o) => {
    list.forEach((e, i) => {
      const v = views[i], r = e.rig;
      if (!v || !r) return;
      const hidden = v.life === LIFE.RESPAWNING || v.life === LIFE.ELIMINATED || v.life === LIFE.ESCAPED || o.hidden?.(i);
      r.mesh.visible = !hidden; e.shadow.visible = !hidden;
      if (hidden) { e.goo.visible = false; if (e.tag) e.tag.style.display = 'none'; return; }
      r.mesh.position.set(v.x, v.y, v.z);
      r.mesh.rotation.y = v.facing;
      const a = e.anim;
      const speed = Math.hypot(v.vx, v.vz);
      const air = v.grounded ? 0 : Math.min(1, Math.max(0, (v.y - (v.ground ?? v.y)) * 2 + (v.grounded ? 0 : 0.6)));
      if (a.grounded === false && v.grounded) landed(r, Math.abs(a.vy || 0));
      a.grounded = v.grounded; a.vy = v.vy;
      if (v.act !== a.act) { a.actAge = 0; a.act = v.act; if (v.act === 2) kick(r); } else a.actAge = (a.actAge || 0) + o.dt;
      const rel = Math.atan2(Math.sin(v.yaw + Math.PI - v.facing), Math.cos(v.yaw + Math.PI - v.facing));
      const aiming = v.act === 2 || (i === o.me && o.aiming) || (v.role !== ROLE.PROTECTOR && v.act === 0 && false);
      const isHunter = v.role === ROLE.HUNTER, isStealer = v.role === ROLE.STEALER;
      setGun(e, v.life === LIFE.DOWNED ? -1 : isStealer ? v.weapon : isHunter ? 3 : -1);
      pose(r, {
        speed, air: v.grounded ? 0 : 1, sprint: v.sprint, dash: v.dash, mantle: v.mantle ? 0.5 : 0, carry: v.egg >= 0,
        aiming, aimPitch: v.pitch, aimYaw: Math.abs(rel) < 1.6 ? rel : 0, act: v.act === 2 ? 0 : v.act, actAge: a.actAge,
        stuck: v.stuck, blind: v.blind, crawl: v.life === LIFE.DOWNED, limp: v.role === ROLE.STEALER && o.phase === 4 && v.hp < 35 && v.life === LIFE.ALIVE, crawlSpeed: speed, interact: v.inter > 0, slam: v.slam && !v.grounded,
        emote: o.emotes?.[i], seed: i, gun: !!e.gun, menu: o.menu,
      }, o.t, o.dt);
      void air;
      // Footsteps at each foot contact in the stride (04 §8: synced to animation).
      const ph = r.phase, prev = a.phase ?? ph;
      if (v.grounded && speed > 0.8 && !v.stuck && v.life === LIFE.ALIVE && ((prev > ph) || (prev < 0.5 && ph >= 0.5))) o.onStep?.(i, v, speed);
      a.phase = ph;
      // Hunter embers + heat shimmer, hit flash, see-through outlines.
      const u = r.material.userData.uniforms;
      u.uTime.value = o.t;
      u.uEmber.value += ((isHunter ? 1 : 0) * (o.eruption ?? 1) - u.uEmber.value) * Math.min(1, o.dt * 3);
      u.uFlash.value = Math.max(0, u.uFlash.value - o.dt * 4);
      const mate = e.team === o.myTeam && i !== o.me;
      // Stuck goo at the feet, smoke wisps when blinded, shiny outline while immune.
      e.goo.visible = !!v.stuck;
      if (v.stuck) { e.goo.position.set(v.x, (v.ground ?? v.y) + 0.02, v.z); const w = 1 + Math.sin(o.t * 6 + i) * 0.04; e.goo.scale.set(w, 1 + Math.sin(o.t * 4) * 0.06, w); }
      if (v.blind && o.fx && Math.random() < o.dt * 14) o.fx.smoke.spawn(v.x + (Math.random() - .5) * .5, v.y + 1.75 + Math.random() * .3, v.z + (Math.random() - .5) * .5, (Math.random() - .5) * .4, .25, (Math.random() - .5) * .4, 1.1, .35, .62, .63, .66, .7, { grow: .5 });
      const immune = (v.immGlue || v.immBlind) && !v.stuck && !v.blind;
      // Immune: shiny silver rim on the visible body.
      if (immune) r.material.userData.uniforms.uRim.value.setRGB(1.1 + 0.4 * Math.sin(o.t * 10), 1.1 + 0.4 * Math.sin(o.t * 10), 1.25);
      else r.material.userData.uniforms.uRim.value.setHex(TEAM_COLORS[e.team]).multiplyScalar(0.55);
      const wantXray = (v.reveal && e.team !== o.myTeam) || (mate && (v.life === LIFE.DOWNED || v.egg >= 0));
      // Through walls only: hide the outline whenever the character is in plain sight.
      const xray = wantXray && (o.occluded ? o.occluded(v) : false);
      r.xray.visible = !!xray;
      if (xray) {
        r.xray.material.uniforms.uColor.value.setHex(v.reveal && e.team !== o.myTeam ? 0xffc23a : v.life === LIFE.DOWNED ? 0xff4040 : TEAM_COLORS[e.team]);
        r.xray.material.uniforms.uAlpha.value = 0.75;
      }
      e.shadow.visible = !o.realShadows;
      e.shadow.position.set(v.x, (v.ground ?? v.y) + 0.03, v.z);
      e.shadow.material.opacity = v.grounded ? 1 : 0.4;
      // Name tag.
      if (e.tag && o.camera) {
        tmpV.set(v.x, v.y + 2.25, v.z).project(o.camera);
        const d = o.camera.position.distanceTo(r.mesh.position);
        const show = i !== o.me && tmpV.z < 1 && (mate || d < 22 || v.reveal) && !o.noTags;
        e.tag.style.display = show ? '' : 'none';
        if (show) {
          const x = (tmpV.x * 0.5 + 0.5) * innerWidth, y = (-tmpV.y * 0.5 + 0.5) * innerHeight;
          e.tag.style.transform = `translate(${x | 0}px, ${y | 0}px) translate(-50%, -100%)`;
          const cls = 'nametag ' + (mate ? 'mate team' + e.team : 'foe') + (v.life === LIFE.DOWNED ? ' downed' : '') + (v.egg >= 0 ? ' carrier' : '');
          if (e.tag.className !== cls) e.tag.className = cls;
          const txt = (v.life === LIFE.DOWNED ? '✚ ' : '') + e.name + (v.role === ROLE.STEALER && o.phase === 4 && mate ? ` · ${Math.round(v.hp)}` : '');
          if (e.tag.textContent !== txt) e.tag.textContent = txt;
          e.tag.style.opacity = Math.max(0.35, 1 - d / 40);
        }
      }
    });
  };
  P.flash = (seat) => { const e = list[seat]; if (e?.rig) e.rig.material.userData.uniforms.uFlash.value = 1; };
  return P;
}
export { EMBER, CONFIG };
