// Static collision world built from arena primitives: vertical cylinders, oriented boxes and ramps.
// The player is a vertical capsule; walls are solids whose top is above the step tolerance.
import { hypot, max, min, sqrt, abs, floor } from './math.js';

const CELL = 8, HALF = 9; // grid covers ±72 m

export function buildWorld(arena) {
  const cells = Array.from({ length: (HALF * 2) * (HALF * 2) }, () => []);
  for (const s of arena.solids) {
    const x0 = cellOf(s.x - s.br), x1 = cellOf(s.x + s.br), z0 = cellOf(s.z - s.br), z1 = cellOf(s.z + s.br);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) cells[j * HALF * 2 + i].push(s);
  }
  return { arena, solids: arena.solids, cells, stamp: 0, seen: new Uint32Array(arena.solids.length) };
}
const cellOf = (v) => Math.max(0, Math.min(HALF * 2 - 1, floor(v / CELL) + HALF));
function near(world, x, z) { return world.cells[cellOf(z) * HALF * 2 + cellOf(x)]; }

// Visit each solid overlapping a circle once.
function forNear(world, x, z, r, fn) {
  const stamp = ++world.stamp, seen = world.seen;
  const x0 = cellOf(x - r), x1 = cellOf(x + r), z0 = cellOf(z - r), z1 = cellOf(z + r);
  for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
    for (const s of world.cells[j * HALF * 2 + i]) {
      if (seen[s.id] === stamp) continue;
      seen[s.id] = stamp;
      if (fn(s) === true) return;
    }
  }
}

export const active = (s, mods) => !s.only || (s.only === 'def' && mods?.blockVault);

// Top height of a solid at a point inside its footprint, or −Infinity outside.
export function topAt(s, x, z, pad = 0) {
  if (s.t === 'cyl') return hypot(x - s.x, z - s.z) <= s.r + pad ? s.top : -Infinity;
  const dx = x - s.x, dz = z - s.z, lx = dx * s.c - dz * s.s, lz = dx * s.s + dz * s.c;
  if (abs(lx) > s.hx + pad || abs(lz) > s.hz + pad) return -Infinity;
  if (s.t === 'ramp') return s.y0 + ((Math.max(-s.hz, Math.min(s.hz, lz)) + s.hz) / (2 * s.hz)) * (s.y1 - s.y0);
  return s.top;
}

const SAMPLES = [[0, 0], [0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]];
// Highest walkable top at or below maxY under the capsule's feet.
export function groundHeight(world, x, z, maxY, mods) {
  let best = -Infinity;
  forNear(world, x, z, 0.3, (s) => {
    if (s.only && !active(s, mods) || s.only) return; // invisible role walls are never floors
    for (const [ox, oz] of SAMPLES) {
      const t = topAt(s, x + ox, z + oz);
      if (t <= maxY + 1e-6 && t > best) best = t;
    }
  });
  return best;
}
// The solid you are standing on (for footstep surfaces).
export function groundSolid(world, x, z, maxY) {
  let best = null, bt = -Infinity;
  forNear(world, x, z, 0.1, (s) => { if (s.only) return; const t = topAt(s, x, z); if (t <= maxY + 1e-3 && t > bt) { bt = t; best = s; } });
  return best;
}
// Highest top of anything at a point (for mantle clearance).
export function highestAt(world, x, z, mods) {
  let best = -Infinity;
  forNear(world, x, z, 0.1, (s) => {
    if (s.only && !active(s, mods)) return;
    const t = topAt(s, x, z);
    if (t > best) best = t;
  });
  return best;
}

// Push a circle out of every wall it overlaps. Returns the summed push (0,0 when free).
const push = { x: 0, z: 0, hit: false };
export function pushOut(world, pos, r, feetY, headY, stepTol, mods) {
  push.x = push.z = 0; push.hit = false;
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    forNear(world, pos.x, pos.z, r + 0.1, (s) => {
      if (s.only && !active(s, mods)) return;
      if (s.bottom >= headY) return;
      if (s.t === 'cyl') {
        if (s.top <= feetY + stepTol) return;
        const dx = pos.x - s.x, dz = pos.z - s.z, d = hypot(dx, dz), m = s.r + r;
        if (d >= m) return;
        const nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0, k = m - d;
        pos.x += nx * k; pos.z += nz * k; push.x += nx * k; push.z += nz * k; moved = push.hit = true;
        return;
      }
      const dx = pos.x - s.x, dz = pos.z - s.z, lx = dx * s.c - dz * s.s, lz = dx * s.s + dz * s.c;
      const qx = max(-s.hx, min(s.hx, lx)), qz = max(-s.hz, min(s.hz, lz));
      const top = s.t === 'ramp' ? s.y0 + ((qz + s.hz) / (2 * s.hz)) * (s.y1 - s.y0) : s.top;
      if (top <= feetY + stepTol) return;
      let ex = lx - qx, ez = lz - qz, d = hypot(ex, ez), k;
      if (d >= r) return;
      if (d < 1e-6) { // centre inside: leave along the shallowest axis
        const px = s.hx - abs(lx), pz = s.hz - abs(lz);
        if (px < pz) { ex = Math.sign(lx) || 1; ez = 0; k = px + r; } else { ex = 0; ez = Math.sign(lz) || 1; k = pz + r; }
      } else { ex /= d; ez /= d; k = r - d; }
      // Local → world (inverse rotation).
      const wx = ex * s.c + ez * s.s, wz = -ex * s.s + ez * s.c;
      pos.x += wx * k; pos.z += wz * k; push.x += wx * k; push.z += wz * k; moved = push.hit = true;
    });
    if (!moved) break;
  }
  return push;
}

// Ray against the world. Returns {t, nx, ny, nz, solid} or null.
const hitOut = { t: 0, nx: 0, ny: 0, nz: 0, solid: null };
export function raycast(world, ox, oy, oz, dx, dy, dz, maxT, mods) {
  let best = maxT, found = null, bnx = 0, bny = 0, bnz = 0;
  const len = hypot(dx, dz) * maxT, mx = ox + dx * maxT * 0.5, mz = oz + dz * maxT * 0.5;
  forNear(world, mx, mz, len * 0.5 + 0.5, (s) => {
    if (s.only) return;
    const r = s.t === 'cyl' ? rayCyl(s, ox, oy, oz, dx, dy, dz, best) : rayBox(s, ox, oy, oz, dx, dy, dz, best);
    if (r && r.t < best) { best = r.t; found = s; bnx = r.nx; bny = r.ny; bnz = r.nz; }
  });
  if (!found) return null;
  hitOut.t = best; hitOut.nx = bnx; hitOut.ny = bny; hitOut.nz = bnz; hitOut.solid = found;
  return hitOut;
}
const tmp = { t: 0, nx: 0, ny: 0, nz: 0 };
function rayCyl(s, ox, oy, oz, dx, dy, dz, maxT) {
  let bestT = Infinity;
  // Top cap.
  if (dy < 0 && oy >= s.top) {
    const t = (s.top - oy) / dy;
    if (t >= 0 && t < maxT && hypot(ox + dx * t - s.x, oz + dz * t - s.z) <= s.r) { bestT = t; tmp.nx = 0; tmp.ny = 1; tmp.nz = 0; }
  }
  // Side.
  const fx = ox - s.x, fz = oz - s.z, a = dx * dx + dz * dz;
  if (a > 1e-9) {
    const b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - s.r * s.r, disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const t = (-b - sqrt(disc)) / (2 * a);
      if (t >= 0 && t < maxT && t < bestT) {
        const y = oy + dy * t;
        if (y >= s.bottom && y <= s.top) { bestT = t; const hx = fx + dx * t, hz = fz + dz * t, l = hypot(hx, hz) || 1; tmp.nx = hx / l; tmp.ny = 0; tmp.nz = hz / l; }
      }
    }
  }
  if (bestT === Infinity) return null;
  tmp.t = bestT;
  return tmp;
}
// Cyrus–Beck clip against the six planes of a box or ramp (sloped top) in local space.
function rayBox(s, ox, oy, oz, dx, dy, dz, maxT) {
  const rx = ox - s.x, rz = oz - s.z;
  const lox = rx * s.c - rz * s.s, loz = rx * s.s + rz * s.c, ldx = dx * s.c - dz * s.s, ldz = dx * s.s + dz * s.c;
  const k = s.t === 'ramp' ? (s.y1 - s.y0) / (2 * s.hz) : 0, c0 = s.t === 'ramp' ? s.y0 + k * s.hz : s.top;
  // planes: n·p <= d   (p = [lx, y, lz])
  const P = [
    [1, 0, 0, s.hx], [-1, 0, 0, s.hx], [0, 0, 1, s.hz], [0, 0, -1, s.hz], [0, -1, 0, -s.bottom], [0, 1, -k, c0],
  ];
  let tE = 0, tX = maxT, n = null;
  for (const [a, b, c, d] of P) {
    const den = a * ldx + b * dy + c * ldz, num = d - (a * lox + b * oy + c * loz);
    if (abs(den) < 1e-9) { if (num < 0) return null; continue; }
    const t = num / den;
    if (den < 0) { if (t > tE) { tE = t; n = [a, b, c]; } } else if (t < tX) tX = t;
    if (tE > tX) return null;
  }
  if (!n) return null; // started inside
  const l = hypot(n[0], n[1], n[2]);
  tmp.t = tE;
  tmp.nx = (n[0] * s.c + n[2] * s.s) / l; tmp.ny = n[1] / l; tmp.nz = (-n[0] * s.s + n[2] * s.c) / l;
  return tmp;
}

// Is the segment a→b free of solids? (line of sight)
export function clearLine(world, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, L = hypot(dx, dy, dz);
  if (L < 1e-4) return true;
  return !raycast(world, a.x, a.y, a.z, dx / L, dy / L, dz / L, L);
}
export { near };
