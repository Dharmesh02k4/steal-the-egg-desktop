export const { sin, cos, abs, sqrt, hypot, min, max, atan2, floor, round, sign, PI, exp } = Math;
export const TAU = PI * 2;
export const DEG = PI / 180;
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;
export const wrap = (a) => atan2(sin(a), cos(a));
export const damp = (a, b, k, dt) => mix(a, b, 1 - exp(-k * dt));
export const approach = (v, target, step) => (v < target ? min(target, v + step) : max(target, v - step));
export const dist2 = (ax, az, bx, bz) => hypot(ax - bx, az - bz);
export const dist3 = (a, b) => hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// Deterministic RNG so the host and tests reproduce the same layout and rolls.
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296);
}

// Camera/aim conventions shared by every module.
// yaw 0 looks down −Z. forward = (−sin yaw, −cos yaw); right = (cos yaw, −sin yaw).
export const fwdX = (yaw) => -sin(yaw);
export const fwdZ = (yaw) => -cos(yaw);
export function aimDir(yaw, pitch) {
  const c = cos(pitch);
  return { x: -sin(yaw) * c, y: sin(pitch), z: -cos(yaw) * c };
}
// Character facing: model front is +Z, so facing = atan2(dx, dz).
export const facingOf = (dx, dz) => atan2(dx, dz);
export const yawToFacing = (yaw) => wrap(yaw + PI);
