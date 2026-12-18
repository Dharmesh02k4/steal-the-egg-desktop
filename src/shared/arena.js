// "Caldera Nest" (02-arena). One description drives collision, navigation and rendering.
// North is −Z. Vaults: 0 N, 1 E, 2 S, 3 W. Outer isles: 0 NE, 1 SE, 2 SW, 3 NW.
import { arenaSpec } from './arenas.js';
import { CONFIG } from './game.config.ts';
import { sin, cos, atan2, hypot, PI, sqrt, DEG } from './math.js';

const A = CONFIG.arena;
const G = A.ground;

let nextId = 0;
const cyl = (x, z, r, top, bottom, kind, extra = {}) => ({ id: nextId++, t: 'cyl', x, z, r, top, bottom, kind, br: r, ...extra });
function box(x, z, hx, hz, rot, top, bottom, kind, extra = {}) {
  return { id: nextId++, t: 'box', x, z, hx, hz, rot, c: cos(rot), s: sin(rot), top, bottom, kind, br: hypot(hx, hz), ...extra };
}
// Sloped top: y0 at local z = −hz, y1 at local z = +hz.
function ramp(x, z, hx, hz, rot, y0, y1, bottom, kind, extra = {}) {
  return { ...box(x, z, hx, hz, rot, Math.max(y0, y1), bottom, kind, extra), t: 'ramp', y0, y1 };
}
// Oriented box from point a to point b (local +Z runs a → b).
function span(a, b, hx, top, bottom, kind, extra) {
  const dx = b.x - a.x, dz = b.z - a.z, len = hypot(dx, dz);
  return box((a.x + b.x) / 2, (a.z + b.z) / 2, hx, len / 2, atan2(dx, dz), top, bottom, kind, extra);
}
const P = (x, z) => ({ x, z });
const along = (o, d, k) => P(o.x + d.x * k, o.z + d.z * k);
const ringIndex = (d) => Math.round(((atan2(d.x, d.z) + 2 * PI) % (2 * PI)) / (PI / 8)) % 16;
const rot2 = (d, a) => P(d.x * cos(a) - d.z * sin(a), d.x * sin(a) + d.z * cos(a));

export function buildArena(id = 'caldera') {
  const spec = arenaSpec(id);
  nextId = 0;
  const solids = [];
  const add = (...s) => { solids.push(...s); return s[0]; };
  const nav = { nodes: [], add(x, y, z, tag = '') { const n = { id: this.nodes.length, x, y, z, tag, links: [] }; this.nodes.push(n); return n; } };
  const link = (a, b, type = 'walk') => { a.links.push({ to: b.id, type }); b.links.push({ to: a.id, type }); };

  // ---------- Nest Island: 36 m, two tiers, raised altar ----------
  const N = A.nest, t2 = G + N.tier2, altar = t2 + N.altar;
  add(cyl(0, 0, N.r, G, -9, 'island', { seed: 11 }));
  add(cyl(0, 0, N.tier2R, t2, G - 1, 'tier', { seed: 12 }));
  add(cyl(0, 0, N.altarR, altar, t2 - 1, 'altar', { seed: 13 }));
  const cardinal = [P(0, -1), P(1, 0), P(0, 1), P(-1, 0)];
  const diagonal = [P(1, -1), P(1, 1), P(-1, 1), P(-1, -1)].map((d) => P(d.x / Math.SQRT2, d.z / Math.SQRT2));
  // Stairs from tier 1 up to tier 2 at each bridge head.
  for (const d of cardinal) {
    const c = along(P(0, 0), d, N.tier2R + 1.6);
    add(ramp(c.x, c.z, 1.6, 1.6, atan2(-d.x, -d.z), G, t2, G - 0.5, 'stairs'));
  }
  // Two altar ramps (NE and SW); the other edges are jump + mantle.
  const altarRamps = spec.ramps.map((i) => diagonal[i]);
  for (const d of altarRamps) {
    const c = along(P(0, 0), d, N.altarR + 2.1);
    add(ramp(c.x, c.z, 1.25, 2.1, atan2(-d.x, -d.z), t2, altar, t2 - 0.5, 'stairs'));
  }
  const eggSpots = [0, 1, 2, 3].map((i) => {
    const a = (i * 90 + 45) * DEG;
    const x = sin(a) * 2.1, z = cos(a) * 2.1;
    add(cyl(x, z, 0.34, altar + 0.3, altar - 0.2, 'pedestal'));
    return { x, y: altar + 0.3, z };
  });
  // Six boulders on tier 1, broken pillars on tier 2.
  for (const [deg, r, h] of [[22, 1.3, 2.1], [66, 1.1, 1.8], [158, 1.35, 2.2], [202, 1.2, 1.9], [292, 1.3, 2.3], [338, 1.15, 1.7]]) {
    const a = deg * DEG;
    add(cyl(sin(a) * 15.8, cos(a) * 15.8, r, G + h, G - 0.5, 'boulder', { seed: deg }));
  }
  for (const [deg, h] of [[112, 3.2], [158, 2.1], [292, 3.8], [338, 2.6]]) {
    const a = deg * DEG;
    add(cyl(sin(a) * 7.6, cos(a) * 7.6, 0.55, t2 + h, t2 - 0.5, 'pillar', { seed: deg }));
  }
  const protectorSpawns = [0, 1, 2, 3].map((i) => {
    const a = (i * 90) * DEG;
    return { x: sin(a) * 2.4, y: altar, z: cos(a) * 2.4, facing: a };
  });

  // ---------- Vaults and main bridges ----------
  const V = A.vault, B = { ...A.bridge, w: spec.width };
  const vaults = cardinal.map((d, i) => {
    const c = along(P(0, 0), d, V.dist), t = P(-d.z, d.x), rot = atan2(d.x, d.z);
    add(box(c.x, c.z, V.w / 2, V.d / 2, rot, G, -9, 'vaultDeck', { seed: 40 + i }));
    // Protectors may not enter the 6 m vault circle (Phase 1).
    add(cyl(c.x, c.z, V.circleR, G + 4, G - 0.1, 'vaultCircle', { only: 'def', invisible: true }));
    add(cyl(c.x, c.z, 0.55, G + 0.3, G - 0.2, 'pedestal', { vault: i }));
    // Crates for cover and a ruined back wall.
    for (const [u, w, s] of [[-5.5, 3.8, 1], [5.8, 3.2, 0.9], [-8.6, -6.5, 0.7], [8.4, -6.8, 0.75], [2.2, 5.6, 0.7]]) {
      const p = P(c.x + t.x * u + d.x * w, c.z + t.z * u + d.z * w);
      add(box(p.x, p.z, s, s, rot + u * 0.07, G + s * 2, G - 0.1, 'crate', { seed: i * 9 + u }));
    }
    const back = along(c, d, V.d / 2 - 0.6);
    add(box(back.x - t.x * 4, back.z - t.z * 4, 3.2, 0.4, rot, G + 2.4, G - 0.2, 'ruin', { seed: 70 + i }));
    add(box(back.x + t.x * 5, back.z + t.z * 5, 2.2, 0.4, rot, G + 1.6, G - 0.2, 'ruin', { seed: 75 + i }));
    // Main stone bridge: 4 m × 22 m, 0.6 m rails, two pillars mid-way.
    const a = along(P(0, 0), d, N.r - 0.5), b = along(P(0, 0), d, V.dist - V.d / 2 + 0.5);
    add(span(a, b, B.w / 2, G, G - 1.3, 'bridge', { seed: 90 + i }));
    const ra = along(P(0, 0), d, N.r + 0.2), rb = along(P(0, 0), d, V.dist - V.d / 2 - 0.2);
    for (const side of [-1, 1]) {
      const o = (B.w / 2 - 0.15) * side;
      add(span(P(ra.x + t.x * o, ra.z + t.z * o), P(rb.x + t.x * o, rb.z + t.z * o), 0.15, G + B.rail, G - 0.2, 'rail'));
      const m = along(P(0, 0), d, (N.r + V.dist - V.d / 2) / 2);
      add(cyl(m.x + t.x * (B.w / 2 - .85) * side, m.z + t.z * (B.w / 2 - .85) * side, 0.38, G + 2.6, G - 0.2, 'bridgePillar'));
    }
    const spawns = [0, 1, 2, 3].map((k) => {
      const ang = k * PI / 2 + PI / 4;
      return { x: c.x + cos(ang) * 1.6, y: G, z: c.z + sin(ang) * 1.6, facing: atan2(-d.x, -d.z) };
    });
    return { id: i, name: 'NESW'[i], x: c.x, z: c.z, dir: d, tan: t, rot, spawns, circleR: V.circleR, bridgeA: a, bridgeB: b };
  });

  // ---------- Outer isles ----------
  const I = A.isle;
  const isles = diagonal.map((d, i) => {
    const c = along(P(0, 0), d, I.dist), side = P(-d.z, d.x);
    add(cyl(c.x, c.z, I.r, G, -9, 'island', { seed: 120 + i }));
    const l1 = along(c, rot2(d, 1.9), 3.6), l2 = along(c, rot2(d, -1.75), 3.3);
    add(cyl(l1.x, l1.z, 4.1, G, -9, 'island', { seed: 130 + i }));
    add(cyl(l2.x, l2.z, 4.4, G, -9, 'island', { seed: 140 + i }));
    // Local isle coordinates: radial (k along d, outward) and tangential (u along side).
    const at = (k, u) => along(along(c, d, k), side, u);
    const rotD = atan2(d.x, d.z);
    // Low walkway on the outer side (floods at Lava Rise), rock steps back up.
    const w = at(I.r + 1.5, 0);
    add(box(w.x, w.z, 4.2, 1.7, rotD, I.low, -9, 'walkway', { seed: 150 + i }));
    const steps = [];
    for (const [k, u, h, r] of [[8.8, 3.0, 2.3, 0.85], [7.6, 3.6, 3.5, 0.8], [6.6, 2.6, 4.45, 0.8]]) {
      const p = at(k, u);
      steps.push(add(cyl(p.x, p.z, r, h, I.low - 0.2, 'stone', { seed: 160 + i * 3 + k })));
    }
    // High ledge (jump + mantle) with a step rock, on the outer half away from the paths.
    const hl = at(3.0, -2.8), st = at(4.2, -0.6);
    add(cyl(hl.x, hl.z, 1.8, G + I.high, G - 0.5, 'ledge', { seed: 170 + i }));
    add(cyl(st.x, st.z, 0.8, G + 1.05, G - 0.3, 'stone', { seed: 175 + i }));
    // Ruins for cover.
    const r1 = at(1.0, -4.6), r2 = at(2.6, 3.2);
    add(box(r1.x, r1.z, 0.35, 1.2, rotD, G + 2.2, G - 0.2, 'ruin', { seed: 180 + i }));
    add(box(r2.x, r2.z, 0.35, 1.1, rotD + 0.35, G + 1.5, G - 0.2, 'ruin', { seed: 185 + i }));
    const geyser = at(3.6, 1.6);
    return { id: i, name: ['NE', 'SE', 'SW', 'NW'][i], x: c.x, z: c.z, dir: d, side, r: I.r, geyser: { x: geyser.x, y: G, z: geyser.z, phase: i * 5 }, highLedge: { x: hl.x, y: G + I.high, z: hl.z }, walkway: { x: w.x, y: I.low, z: w.z }, steps };
  });

  // Keep large trunks and outcrops solid, clear of every stair and landing.
  // Cluster the canopy around the Nest and frame the exits from each vault.
  if (spec.id !== 'caldera') {
    const tree = (x, z, y, height) => add(cyl(x, z, .44, y + height, y - .1, 'trunk', { base: y, height }));
    for (const [i, d] of cardinal.entries()) {
      for (const side of [-1, 1]) {
        const p = rot2(d, side * .2618);
        tree(p.x * 16.6, p.z * 16.6, G, 8 + ((i * 5 + side + 4) % 4));
        const v = vaults[i];
        tree(v.x + v.tan.x * side * 8, v.z + v.tan.z * side * 8, G, 9 + side);
      }
      const isle = isles[i];
      tree(isle.x + isle.dir.x * 4.6 - isle.side.x * 4, isle.z + isle.dir.z * 4.6 - isle.side.z * 4, G, 11);
    }
  }

  // ---------- Rope bridges: vault ↔ isle ring (2.2 m wide, 1.8 m plank gap) ----------
  const R = { ...A.rope, gap: spec.gap }, ropes = [];
  vaults.forEach((v, vi) => {
    for (const s of [-1, 1]) {
      const isle = isles[s < 0 ? (vi + 3) % 4 : vi];
      const start = P(v.x + v.tan.x * s * (V.w / 2) - v.dir.x * 4, v.z + v.tan.z * s * (V.w / 2) - v.dir.z * 4);
      const dx = isle.x - start.x, dz = isle.z - start.z, len = hypot(dx, dz), e = P(dx / len, dz / len);
      const a = along(start, e, -1), b = along(start, e, len - I.r + 1.2);
      const total = hypot(b.x - a.x, b.z - a.z), mid = total / 2;
      const g1 = along(a, e, mid - R.gap / 2), g2 = along(a, e, mid + R.gap / 2);
      add(span(a, g1, R.w / 2, G, G - 0.3, 'planks', { rope: ropes.length }));
      add(span(g2, b, R.w / 2, G, G - 0.3, 'planks', { rope: ropes.length }));
      ropes.push({ a, b, g1, g2, vault: vi, isle: isle.id, dir: e });
    }
  });

  // ---------- Stepping stones: Nest → outer isles (gaps 2.5–3.5 m) ----------
  const S = A.stones, stoneRoutes = [];
  diagonal.forEach((d, i) => {
    const side = P(-d.z, d.x), from = N.r, to = I.dist - I.r;
    if (spec.paths.includes(i)) {
      const a = along(P(0, 0), d, from - .3), b = along(P(0, 0), d, to + .6);
      // Slightly recessed so the deck doesn't flicker where it meets the islands.
      add(span(a, b, spec.width * .34, G - .04, G - 1, 'bridge', { seed: 240 + i }));
      stoneRoutes.push({ isle: i, dir: d, stones: [], gaps: [] });
      return;
    }
    const spanLen = to - from, gaps = [...S.gaps];
    const rest = spanLen - S.count * 2 * S.r - gaps.reduce((a, b) => a + b, 0);
    while (gaps.length < S.count + 1) gaps.push(rest / (S.count + 1 - S.gaps.length));
    const heights = [0, 0.15, 0, S.hardRise, 0.4];
    let k = from, lateral = 0;
    const route = [];
    for (let j = 0; j < S.count; j++) {
      const D = gaps[j] + 2 * S.r, lat = (j % 2 ? -0.55 : 0.55);
      const step = j === 0 ? gaps[0] + S.r : sqrt(Math.max(0.01, D * D - (lat - lateral) ** 2));
      k += step;
      lateral = lat;
      const p = along(along(P(0, 0), d, k), side, lateral);
      route.push(add(cyl(p.x, p.z, S.r, G + heights[j], -9, 'stone', { seed: 200 + i * 10 + j, hard: heights[j] === S.hardRise })));
    }
    stoneRoutes.push({ isle: i, dir: d, stones: route, gaps });
  });

  // ---------- Navigation graph (jump links on stones and plank gaps) ----------
  const altarNode = nav.add(0, altar, 0, 'altar');
  const ring2 = [], ring1 = [];
  for (let k = 0; k < 16; k++) {
    const a = k * PI / 8;
    ring2.push(nav.add(sin(a) * 9.6, t2, cos(a) * 9.6, 'tier2'));
    ring1.push(nav.add(sin(a) * 13.4, G, cos(a) * 13.4, 'tier1'));
  }
  for (let k = 0; k < 16; k++) { link(ring2[k], ring2[(k + 1) % 16]); link(ring1[k], ring1[(k + 1) % 16]); }
  for (const d of altarRamps) {
    const top = nav.add(d.x * 3.6, altar, d.z * 3.6, 'altarTop'), bot = nav.add(d.x * 9.0, t2, d.z * 9.0, 'altarFoot');
    link(altarNode, top); link(top, bot);
    const k = ringIndex(d);
    link(bot, ring2[k]); link(bot, ring2[(k + 1) % 16]); link(bot, ring2[(k + 15) % 16]);
  }
  const eggNodes = eggSpots.map((e) => { const n = nav.add(e.x * 0.55, altar, e.z * 0.55, 'egg'); link(n, altarNode); return n; });
  for (let i = 0; i < 4; i++) link(eggNodes[i], eggNodes[(i + 1) % 4]);
  const bridgeHeads = cardinal.map((d) => {
    const kk = ringIndex(d);
    const top = nav.add(d.x * 10.2, t2, d.z * 10.2, 'stairTop'), bot = nav.add(d.x * 14.4, G, d.z * 14.4, 'stairFoot');
    link(top, ring2[kk]); link(top, bot); link(bot, ring1[kk]); link(bot, ring1[(kk + 1) % 16]); link(bot, ring1[(kk + 15) % 16]);
    return bot;
  });
  vaults.forEach((v, i) => {
    const nestEnd = nav.add(v.dir.x * 17.2, G, v.dir.z * 17.2, 'bridgeNest');
    const mid = nav.add(v.dir.x * 29, G, v.dir.z * 29, 'bridgeMid');
    const vEnd = nav.add(v.dir.x * 40.6, G, v.dir.z * 40.6, 'bridgeVault');
    const center = nav.add(v.x, G, v.z, 'vault');
    v.node = center.id;
    link(bridgeHeads[i], nestEnd); link(nestEnd, mid); link(mid, vEnd); link(vEnd, center);
    v.sideNodes = [];
    for (const s of [-1, 1]) {
      const p = P(v.x + v.tan.x * s * 7.5 - v.dir.x * 4, v.z + v.tan.z * s * 7.5 - v.dir.z * 4);
      const n = nav.add(p.x, G, p.z, 'vaultSide');
      link(n, center); link(n, vEnd);
      v.sideNodes.push(n);
    }
  });
  isles.forEach((isle) => {
    const center = nav.add(isle.x, G, isle.z, 'isle');
    isle.node = center.id;
  });
  ropes.forEach((r) => {
    const v = vaults[r.vault], isle = isles[r.isle];
    const s = v.sideNodes[r.isle === v.id ? 1 : 0];
    const a = nav.add(r.a.x + r.dir.x * 1.5, G, r.a.z + r.dir.z * 1.5, 'rope');
    const g1 = nav.add(r.g1.x - r.dir.x * 0.5, G, r.g1.z - r.dir.z * 0.5, 'gap');
    const g2 = nav.add(r.g2.x + r.dir.x * 0.5, G, r.g2.z + r.dir.z * 0.5, 'gap');
    const b = nav.add(r.b.x - r.dir.x * 1.8, G, r.b.z - r.dir.z * 1.8, 'rope');
    link(s, a); link(a, g1); link(g1, g2, 'jump'); link(g2, b); link(b, nav.nodes[isle.node]);
  });
  stoneRoutes.forEach((route, i) => {
    const d = route.dir;
    const k = ringIndex(d);
    const start = nav.add(d.x * 17.0, G, d.z * 17.0, 'stoneStart');
    link(start, ring1[k]); link(start, ring1[(k + 1) % 16]); link(start, ring1[(k + 15) % 16]);
    let prev = start;
    for (const s of route.stones) { const n = nav.add(s.x, s.top, s.z, 'stone'); link(prev, n, 'jump'); prev = n; }
    const end = nav.add(isles[i].x - d.x * (I.r - 1.2), G, isles[i].z - d.z * (I.r - 1.2), 'stoneEnd');
    link(prev, end, route.stones.length ? 'jump' : 'walk'); link(end, nav.nodes[isles[i].node]);
  });

  return {
    spec, solids, nav, vaults, isles, ropes, stoneRoutes, eggSpots, protectorSpawns,
    altar: { x: 0, y: altar, z: 0, r: N.altarR, node: altarNode.id }, tier2: t2,
    bounds: 70,
  };
}

const layouts = new Map();
export function arena(id = 'caldera') {
  const key = arenaSpec(id).id;
  if (!layouts.has(key)) layouts.set(key, buildArena(key));
  return layouts.get(key);
}
