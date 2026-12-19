// Cosmetic ragdoll for busted and eliminated players: Verlet points at the joints tied by rigid sticks,
// dropped onto the floor where the player stood. Client-side only; the match never reads it.
import * as THREE from 'three';

const NAMES = ['base', 'chest', 'head', 'shL', 'elL', 'haL', 'shR', 'elR', 'haR', 'hipL', 'knL', 'ftL', 'hipR', 'knR', 'ftR'];
const IX = Object.fromEntries(NAMES.map((n, i) => [n, i]));
// Rigid torso (pelvis, chest, shoulders, hips), then the limb chains.
const STICKS = [['base', 'chest'], ['chest', 'shL'], ['chest', 'shR'], ['shL', 'shR'], ['base', 'shL'], ['base', 'shR'], ['base', 'hipL'], ['base', 'hipR'], ['hipL', 'hipR'],
  ['chest', 'hipL'], ['chest', 'hipR'], ['shL', 'hipR'], ['shR', 'hipL'], ['chest', 'head'], ['head', 'shL'], ['head', 'shR'],
  ['shL', 'elL'], ['elL', 'haL'], ['shR', 'elR'], ['elR', 'haR'], ['hipL', 'knL'], ['knL', 'ftL'], ['hipR', 'knR'], ['knR', 'ftR']];
const GRAVITY = 19, RADIUS = .07, STEP = 1 / 120;
const DOWN = new THREE.Vector3(0, -1, 0), UP = new THREE.Vector3(0, 1, 0);
const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), m4 = new THREE.Matrix4();
const torso = new THREE.Quaternion(), upper = new THREE.Quaternion(), lower = new THREE.Quaternion(), inv = new THREE.Quaternion();

/**
 * rig: a posed character rig (world matrices current). velocity: {x, y, z} in m/s. floor: world height to land on.
 * Returns { step(dt), points, rest } and takes over the rig's bones on every step.
 */
export function createRagdoll(rig, velocity, floor, seed = 1) {
  const mesh = rig.mesh, src = {
    base: rig.base, chest: rig.chest, head: rig.head, shL: rig.arms[1].u, elL: rig.arms[1].l, haL: rig.arms[1].palm, shR: rig.arms[0].u, elR: rig.arms[0].l, haR: rig.arms[0].palm,
    hipL: rig.legs[1].thigh, knL: rig.legs[1].knee, ftL: rig.legs[1].foot, hipR: rig.legs[0].thigh, knR: rig.legs[0].knee, ftR: rig.legs[0].foot,
  };
  mesh.updateMatrixWorld(true);
  const n = NAMES.length, P = new Float32Array(n * 3), O = new Float32Array(n * 3);
  let rnd = seed * 9301 + 49297;
  const noise = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280 - .5);
  // A little spin so no two falls look alike: the head end leads, the feet trail.
  const spin = { x: noise() * 2.4, z: noise() * 2.4 };
  NAMES.forEach((name, i) => {
    src[name].getWorldPosition(a);
    const lift = a.y - mesh.position.y;
    P[i * 3] = a.x; P[i * 3 + 1] = a.y; P[i * 3 + 2] = a.z;
    O[i * 3] = a.x - (velocity.x + spin.x * (lift - .9)) * STEP; O[i * 3 + 1] = a.y - velocity.y * STEP; O[i * 3 + 2] = a.z - (velocity.z + spin.z * (lift - .9)) * STEP;
  });
  const sticks = STICKS.map(([p, q]) => { const i = IX[p] * 3, j = IX[q] * 3; return [i, j, Math.hypot(P[i] - P[j], P[i + 1] - P[j + 1], P[i + 2] - P[j + 2])]; });
  const yaw = mesh.rotation.y, cy = Math.cos(yaw), sy = Math.sin(yaw);
  // World point -> mesh space (the mesh keeps its position and heading for the whole fall).
  const local = (i, out) => { const x = P[i * 3] - mesh.position.x, z = P[i * 3 + 2] - mesh.position.z; return out.set(x * cy - z * sy, P[i * 3 + 1] - mesh.position.y, x * sy + z * cy); };
  let carry = 0;

  function tick() {
    for (let i = 0; i < n * 3; i += 3) {
      const grounded = P[i + 1] <= floor + RADIUS + .002, drag = grounded ? .86 : .995;
      const vx = (P[i] - O[i]) * drag, vy = (P[i + 1] - O[i + 1]) * .995 - GRAVITY * STEP * STEP, vz = (P[i + 2] - O[i + 2]) * drag;
      O[i] = P[i]; O[i + 1] = P[i + 1]; O[i + 2] = P[i + 2];
      P[i] += vx; P[i + 1] += vy; P[i + 2] += vz;
    }
    for (let k = 0; k < 8; k++) {
      for (const [i, j, len] of sticks) {
        const dx = P[j] - P[i], dy = P[j + 1] - P[i + 1], dz = P[j + 2] - P[i + 2], d = Math.hypot(dx, dy, dz) || 1e-6, f = (d - len) / d * .5;
        P[i] += dx * f; P[i + 1] += dy * f; P[i + 2] += dz * f; P[j] -= dx * f; P[j + 1] -= dy * f; P[j + 2] -= dz * f;
      }
      for (let i = 1; i < n * 3; i += 3) if (P[i] < floor + RADIUS) P[i] = floor + RADIUS;
    }
  }
  // Shortest rotation that lays a bone hanging down -Y along the stick p -> q, in the parent's frame.
  function aim(bone, p, q, parent, out) {
    local(IX[q], a).sub(local(IX[p], b)).normalize();
    out.setFromUnitVectors(DOWN, a);
    bone.quaternion.copy(inv.copy(parent).invert()).multiply(out);
  }
  function apply() {
    local(IX.base, a); rig.base.position.copy(a);
    // Torso frame: up along the spine, +X toward the left shoulder.
    local(IX.chest, b).sub(a).normalize();
    local(IX.shL, c).sub(local(IX.shR, a)).normalize();
    const z = a.crossVectors(c, b).normalize(), x = c.crossVectors(b, z).normalize();
    torso.setFromRotationMatrix(m4.makeBasis(x, b, z));
    rig.base.quaternion.copy(torso); rig.body.quaternion.identity(); rig.chest.quaternion.identity(); rig.neck.quaternion.identity();
    local(IX.head, a).sub(local(IX.chest, b)).normalize();
    rig.head.quaternion.copy(inv.copy(torso).invert()).multiply(upper.setFromUnitVectors(UP, a));
    for (const [arm, s] of [[rig.arms[1], 'L'], [rig.arms[0], 'R']]) {
      aim(arm.u, 'sh' + s, 'el' + s, torso, upper); aim(arm.l, 'el' + s, 'ha' + s, upper, lower); arm.palm.quaternion.identity();
    }
    for (const [leg, s] of [[rig.legs[1], 'L'], [rig.legs[0], 'R']]) {
      aim(leg.thigh, 'hip' + s, 'kn' + s, torso, upper); aim(leg.knee, 'kn' + s, 'ft' + s, upper, lower); leg.foot.quaternion.identity();
    }
  }
  return {
    points: P, floor,
    step(dt) {
      carry = Math.min(carry + dt, .1);
      while (carry >= STEP) { tick(); carry -= STEP; }
      apply();
    },
  };
}
