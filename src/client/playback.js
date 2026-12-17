import { CONFIG } from '../shared/game.config.ts';
import { clamp } from '../shared/math.js';

const hz = CONFIG.net.tickHz;
const buffer = CONFIG.net.interpDelay * hz;

// Advance once per rendered frame. A burst of packets must not add an extra
// movement step or push remote players backwards. Gently correct clock drift
// while the interpolation buffer can cover it, then rebase after a long stall.
export function playbackTick(previous, dt, latest, age) {
  const step = dt * hz;
  const target = latest + clamp(age * hz, 0, buffer);
  const drift = target - (previous + step);
  if (drift > buffer) return target;
  const correction = clamp(drift * (1 - Math.exp(-dt * 3)), -step * .08, step * .08);
  return Math.min(previous + step + correction, latest + buffer);
}
