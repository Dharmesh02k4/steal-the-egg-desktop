// Characters in the scene: rigs, guns, name tags, outlines and per-frame posing.
import * as THREE from 'three';
import { prop } from './collection.js';
import { buildCharacter, disposeRig, pose, kick, landed, TEAM_COLORS, EMBER } from './characterModel.js';
import { createRagdoll } from './ragdoll.js';
import { ROLE, LIFE } from '../shared/protocol.js';
import { CONFIG } from '../shared/game.config.ts';

function gunModel(kind) {
  const gun = prop(['Glue', 'Smoke', 'Gust', 'Ember'][kind]);
  gun.castShadow = true;
  return gun;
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
  function release(e) {
    e.gun?.removeFromParent();
    e.gun = null;
    e.gunKind = -1;
    e.rag = null; e.rig.mesh.frustumCulled = true;
    e.rig.mesh.removeFromParent();
    if (cache.has(e.key)) disposeRig(cache.get(e.key));
    cache.set(e.key, e.rig);
    if (cache.size > 16) {
      const oldest = cache.keys().next().value;
      disposeRig(cache.get(oldest));
      cache.delete(oldest);
    }
  }
  function removeLast() {
    const e = list.pop();
    release(e);
    e.shadow.removeFromParent();
    e.shadow.geometry.dispose();
    e.shadow.material.dispose();
    e.goo.removeFromParent();
    e.tag?.remove();
  }
  P.ensure = (lineup, roles, meSeat, opts = {}) => {
    lineup.forEach((l, i) => {
      const role = roles[i] ?? 0, roleKind = role === ROLE.STEALER ? 0 : 1;
      const high = opts.allHigh || (opts.heroHigh && i === 0) || (i === meSeat && P.high);
      const key = keyOf(l.look, l.team, roleKind, high);
      let e = list[i];
      if (!e) { e = list[i] = { seat: i, tag: null, rig: null, key: '', gunKind: -1, shadow: blobShadow(), goo: gooBlob(), anim: {} }; scene.add(e.shadow, e.goo); }
      e.name = l.name; e.team = l.team; e.bot = l.bot; e.role = role;
      if (e.key !== key) {
        if (e.rig) release(e);
        let rig = cache.get(key);
        if (rig) cache.delete(key); else rig = buildCharacter(l.look, l.team, roleKind, high);
        e.rig = rig; e.key = key; e.gunKind = -1;
        scene.add(rig.mesh);
      }
      if (!e.tag && labelsEl) { e.tag = document.createElement('div'); e.tag.className = 'nametag'; labelsEl.appendChild(e.tag); }
    });
    while (list.length > lineup.length) removeLast();
  };
  P.clear = () => { while (list.length) removeLast(); };
  function setGun(e, kind) {
    if (e.gunKind === kind) return;
    e.gun?.removeFromParent();
    e.gunKind = kind;
    if (kind < 0) { e.gun = null; return; }
    e.guns ??= {};
    e.gun = e.guns[kind] ??= gunModel(kind);
    // The grip sits in the closed right fist; the barrel runs on along the forearm.
    e.gun.position.set(0.028, -0.1, 0.03); e.gun.rotation.set(Math.PI / 2, 0, 0); e.gun.scale.setScalar(0.7);
    e.rig.arms[0].palm.add(e.gun);
  }
  const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
  // Where a carried egg sits: against the chest in the left arm.
  P.eggAnchor = (seat) => {
    const e = list[seat];
    if (!e?.rig?.mesh.visible) return null;
    e.rig.chest.updateWorldMatrix(true, false);
    tmpV.set(.15, .1, .3).applyMatrix4(e.rig.chest.matrixWorld);
    e.rig.chest.getWorldQuaternion(tmpQ);
    return { pos: tmpV, quat: tmpQ };
  };
  /**
   * views[i]: decoded/interpolated frame (+ x,y,z,facing). opts: { t, dt, me, myTeam, camera, eruption, emotes, phase }
   */
  P.update = (views, o) => {
    list.forEach((e, i) => {
      const v = views[i], r = e.rig;
      if (!v || !r) return;
      // A busted or eliminated player drops as a ragdoll where they stood before the body is cleared.
      const gone = v.life === LIFE.RESPAWNING || v.life === LIFE.ELIMINATED, was = e.anim;
      if (gone && was.gone === false && !o.menu) { e.rag = createRagdoll(r, { x: was.vx || 0, y: Math.max(was.vy || 0, 1.5), z: was.vz || 0 }, was.floor ?? r.mesh.position.y, i + 1); e.ragT = 0; r.mesh.frustumCulled = false; }
      was.gone = gone;
      if (e.rag && (!gone || (e.ragT += o.dt) > 2.8)) { e.rag = null; r.mesh.frustumCulled = true; }
      const hidden = (gone && !e.rag) || v.life === LIFE.ESCAPED || o.hidden?.(i);
      r.mesh.visible = !hidden; e.shadow.visible = !hidden && !e.rag;
      if (hidden || e.rag) { e.goo.visible = false; r.xray.visible = false; if (e.tag) e.tag.style.display = 'none'; e.anim.tagVisible = false; e.rag?.step(o.dt); return; }
      r.mesh.position.set(v.x, v.y, v.z);
      r.mesh.rotation.y = v.facing;
      const a = e.anim;
      const speed = Math.hypot(v.vx, v.vz);
      const turn = v.facing - (a.facing ?? v.facing);
      const turnRate = Math.atan2(Math.sin(turn), Math.cos(turn)) / Math.max(.001, o.dt);
      a.facing = v.facing;
      a.mantle = v.mantle ? Math.min(1, (a.mantle || 0) + o.dt / CONFIG.move.mantleSec) : 0;
      if (a.grounded === false && v.grounded) landed(r, Math.abs(a.vy || 0));
      a.grounded = v.grounded; a.vy = v.vy; a.vx = v.vx; a.vz = v.vz; a.floor = v.ground ?? v.y;
      if (v.act !== a.act) { a.actAge = 0; a.act = v.act; if (v.act === 2) kick(r); } else a.actAge = (a.actAge || 0) + o.dt;
      const rel = Math.atan2(Math.sin(v.yaw + Math.PI - v.facing), Math.cos(v.yaw + Math.PI - v.facing));
      const aiming = v.act === 2 || (i === o.me && o.aiming);
      const isHunter = v.role === ROLE.HUNTER, isStealer = v.role === ROLE.STEALER;
      setGun(e, v.life === LIFE.DOWNED ? -1 : isStealer ? v.weapon : isHunter ? 3 : -1);
      const sin = Math.sin(v.facing), cos = Math.cos(v.facing);
      const forward = v.vx * sin + v.vz * cos;
      const lateral = v.vx * cos - v.vz * sin;
      const accel = (forward - (a.forward ?? forward)) / Math.max(.008, o.dt);
      a.forward = forward;
      const terrain = !o.menu && v.grounded && !v.mantle && !v.dash && v.life === LIFE.ALIVE &&
        (i === o.me || o.camera.position.distanceToSquared(r.mesh.position) < 25 ** 2);
      pose(r, {
        forward, lateral, accel, terrain: terrain ? o.world : null,
        speed, turnRate, vy: v.vy, air: v.grounded ? 0 : 1, sprint: v.sprint, dash: v.dash, mantle: v.mantle ? (v.mantleProgress ?? a.mantle) : null, carry: v.egg >= 0,
        aiming, aimPitch: v.pitch, aimYaw: Math.abs(rel) < 1.6 ? rel : 0, act: v.act === 2 ? 0 : v.act, actAge: a.actAge,
        stuck: v.stuck, blind: v.blind, crawl: v.life === LIFE.DOWNED, limp: v.role === ROLE.STEALER && o.phase === 4 && v.hp < 35 && v.life === LIFE.ALIVE, crawlSpeed: speed, interact: v.inter > 0, slam: v.slam && !v.grounded,
        emote: o.emotes?.[i], seed: i, gun: !!e.gun, menu: o.menu,
      }, o.t, o.dt);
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
      if (v.blind && o.fx && Math.random() < o.dt * 14) o.fx.smoke.spawn(v.x + (Math.random() - .5) * .5, v.y + 1.65 + Math.random() * .3, v.z + (Math.random() - .5) * .5, (Math.random() - .5) * .4, .25, (Math.random() - .5) * .4, 1.1, .35, .62, .63, .66, .7, { grow: .5 });
      const immune = (v.immGlue || v.immBlind) && !v.stuck && !v.blind;
      // Immune: shiny silver rim on the visible body.
      if (immune) r.material.userData.uniforms.uRim.value.setRGB(1.1 + 0.4 * Math.sin(o.t * 10), 1.1 + 0.4 * Math.sin(o.t * 10), 1.25);
      else r.material.userData.uniforms.uRim.value.setHex(TEAM_COLORS[e.team]).multiplyScalar(o.menu ? .075 : .26);
      const wantXray = (v.reveal && e.team !== o.myTeam) || (mate && (v.life === LIFE.DOWNED || v.egg >= 0));
      // Through walls only: hide the outline whenever the character is in plain sight.
      const xray = wantXray && (o.occluded ? o.occluded(v) : false);
      r.xray.visible = !!xray;
      if (xray) {
        r.xray.material.uniforms.uColor.value.setHex(v.reveal && e.team !== o.myTeam ? 0xffc23a : v.life === LIFE.DOWNED ? 0xff4040 : TEAM_COLORS[e.team]);
        r.xray.material.uniforms.uAlpha.value = 0.75;
      }
      e.shadow.visible = v.grounded;
      e.shadow.position.set(v.x, (v.ground ?? v.y) + 0.03, v.z);
      e.shadow.material.opacity = o.realShadows ? .57 : 1;
      // Name tag.
      if (e.tag && o.camera) {
        tmpV.set(v.x, v.y + r.dim.top + .22, v.z).project(o.camera);
        const d = o.camera.position.distanceTo(r.mesh.position);
        const show = i !== o.me && tmpV.z < 1 && (mate || d < 22 || v.reveal) && !o.noTags;
        if (a.tagVisible !== show) e.tag.style.display = show ? '' : 'none';
        a.tagVisible = show;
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
