// Input command encoding shared by client (prediction) and host (authority).
// A command is one 60 Hz tick of input. The client quantises before simulating so both
// sides step exactly the same numbers.

export const BTN = {
  JUMP: 1, SPRINT: 2, DASH: 4, FIRE: 8, AIM: 16, INTERACT: 32, TOSS: 64, PING: 128,
  RELOAD: 256, SLAM: 512, CLAW: 1024, NET: 2048,
};
export const BTN_MASK = 4095;

export const WEAPON = { GLUE: 0, SMOKE: 1, GUST: 2 };
export const ROLE = { STEALER: 0, PROTECTOR: 1, HUNTER: 2 };
export const LIFE = { ALIVE: 0, DOWNED: 1, ELIMINATED: 2, ESCAPED: 3, RESPAWNING: 4 };
export const EGG = { NEST: 0, CARRIED: 1, VAULT: 2, DROPPED: 3, TOSSED: 4, EXTRACTED: 5, SECURED: 6, LOST: 7, FLYBACK: 8 };
export const PHASE = { PRE: 0, HEIST: 1, OVERTIME: 2, ERUPTION: 3, ESCAPE: 4, END: 5 };
export const PHASE_NAME = ['Pre-round', 'Heist', 'Overtime', 'Eruption', 'Escape', 'Round over'];

// Status effect slots (index into player.fx / immunity arrays).
export const FX = { STUCK: 0, BLIND: 1, SLOW: 2, STAGGER: 3, ROOT: 4, REVEAL: 5, PROTECT: 6 };
export const FX_COUNT = 7;

export const emptyCmd = () => ({ seq: 0, mx: 0, my: 0, yaw: 0, pitch: 0, b: 0, w: 0 });

export function quantize(c) {
  c.mx = Math.round(Math.max(-1, Math.min(1, c.mx)) * 100) / 100;
  c.my = Math.round(Math.max(-1, Math.min(1, c.my)) * 100) / 100;
  c.yaw = Math.round(c.yaw * 1000) / 1000;
  c.pitch = Math.round(Math.max(-1.5, Math.min(1.5, c.pitch)) * 1000) / 1000;
  c.b &= BTN_MASK;
  c.w = c.w | 0;
  return c;
}
export const packCmd = (c) => [Math.round(c.mx * 100), Math.round(c.my * 100), Math.round(c.yaw * 1000), Math.round(c.pitch * 1000), c.b, c.w];
export function unpackCmd(a, seq) {
  if (!Array.isArray(a) || a.length !== 6 || !a.every(Number.isFinite)) return null;
  return quantize({ seq, mx: a[0] / 100, my: a[1] / 100, yaw: wrapAngle(a[2] / 1000), pitch: a[3] / 1000, b: a[4] | 0, w: Math.max(0, Math.min(2, a[5] | 0)) });
}
const wrapAngle = (x) => Math.atan2(Math.sin(x), Math.cos(x));
