// Third-person over-the-shoulder spring-arm camera (04 §6).
import * as THREE from 'three';
import { CONFIG } from '../shared/game.config.ts';
import { raycast } from '../shared/collision.js';
import { clamp, damp, aimDir, wrap } from '../shared/math.js';

const K = CONFIG.camera;

export function createCameraRig(camera, world) {
  const C = {
    world, yaw: Math.PI, pitch: -0.18, side: 1, sideK: 1, fov: K.fov, pivot: new THREE.Vector3(), dist: K.distance,
    dip: 0, dipV: 0, shake: 0, shakeOn: true, aimZoom: 0, cinematic: null, follow: false, lastTouch: 0,
  };
  const tmp = new THREE.Vector3();
  C.look = (dx, dy, sens = 1, invert = false) => {
    C.yaw = wrap(C.yaw - dx * 0.0024 * sens);
    C.pitch = clamp(C.pitch - dy * 0.0024 * sens * (invert ? -1 : 1), K.pitchMin, K.pitchMax);
  };
  C.land = (vy) => { if (vy > K.hardLandVy) C.dipV = -K.landDip * 14 * Math.min(1.6, vy / K.hardLandVy); };
  C.addShake = (k) => { if (C.shakeOn) C.shake = Math.min(1.2, C.shake + k); };
  C.snap = (p, facing) => { C.pivot.set(p.x, p.y + K.height, p.z); if (facing !== undefined) C.yaw = wrap(facing + Math.PI); };
  // target: player feet position; sprinting: bool
  C.update = (dt, target, sprinting, aiming, moveYaw) => {
    if (C.cinematic) return;
    // Mobile: drift behind the player while the look pad is idle.
    if (C.follow && !aiming && performance.now() - C.lastTouch > 900 && moveYaw !== undefined) {
      const delta = wrap(moveYaw - C.yaw);
      // A backpedal or strafe on the virtual stick shouldn't turn the view around.
      if (Math.abs(delta) < 1.15) C.yaw = wrap(C.yaw + delta * (1 - Math.exp(-dt * K.mobileFollow)));
    }
    C.sideK = damp(C.sideK, C.side, 10, dt);
    const fovT = (sprinting ? K.sprintFov : K.fov) - (aiming ? 8 : 0);
    C.fov = damp(C.fov, fovT, 1 / K.fovEase * 3, dt);
    if (Math.abs(camera.fov - C.fov) > 0.01) { camera.fov = C.fov; camera.updateProjectionMatrix(); }
    // Exact damped spring solution. A long frame after landing must not
    // amplify the camera dip or cause alternating jumps at low frame rates.
    if (C.dip || C.dipV) {
      const w = Math.sqrt(160 - 9 * 9), decay = Math.exp(-9 * dt);
      const a = decay * Math.cos(w * dt), b = decay * Math.sin(w * dt) / w;
      const { dip, dipV } = C;
      C.dip = a * dip + b * (dipV + 9 * dip);
      C.dipV = a * dipV - b * (160 * dip + 9 * dipV);
      if (Math.abs(C.dip) + Math.abs(C.dipV) < 1e-5) C.dip = C.dipV = 0;
    }
    // Pivot follows with position lerp; mouse look has no rotation smoothing.
    tmp.set(target.x, target.y + K.height, target.z);
    const k = 1 - Math.exp(-K.followLerp * dt);
    if (C.pivot.distanceTo(tmp) > 6) C.pivot.copy(tmp); else C.pivot.lerp(tmp, k);
    const d = aimDir(C.yaw, C.pitch), rx = Math.cos(C.yaw), rz = -Math.sin(C.yaw);
    let shoulder = K.shoulder * C.sideK;
    const side = Math.sign(shoulder);
    const edge = raycast(C.world, C.pivot.x, C.pivot.y + C.dip, C.pivot.z,
      rx * side, 0, rz * side, Math.abs(shoulder) + K.collisionPad);
    if (edge) shoulder = side * Math.max(0, edge.t - K.collisionPad);
    const ox = C.pivot.x + rx * shoulder, oy = C.pivot.y + C.dip, oz = C.pivot.z + rz * shoulder;
    // Spring arm: shorten when a wall is between pivot and camera.
    let want = K.distance - (aiming ? 1.2 : 0);
    const hit = raycast(C.world, ox, oy, oz, -d.x, -d.y, -d.z, want + K.collisionPad);
    const len = hit ? Math.max(0.4, hit.t - K.collisionPad) : want;
    C.dist = len < C.dist ? len : damp(C.dist, len, 6, dt);
    camera.position.set(ox - d.x * C.dist, oy - d.y * C.dist, oz - d.z * C.dist);
    // Ground clamp so the camera never dips under an island lip.
    camera.lookAt(ox + d.x * 10, oy + d.y * 10, oz + d.z * 10);
    if (C.shake > 0.001) {
      C.shake = Math.max(0, C.shake - dt * 2.2);
      const s = C.shake * C.shake * 0.06, t = performance.now() * 0.05;
      camera.rotation.z += Math.sin(t * 1.3) * s; camera.rotation.x += Math.sin(t * 1.7 + 2) * s; camera.rotation.y += Math.cos(t * 1.1) * s;
    }
  };
  return C;
}
