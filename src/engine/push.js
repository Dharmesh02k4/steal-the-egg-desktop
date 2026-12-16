// Solo and the host run the same 60 Hz rules. Clients only request a push.
export const PUSH_RADIUS = 1.45;
export const WINDUP = 18;
export const COOLDOWN = 240;

export function resetPush(p) {
  p.pushCD = p.charge = p.shield = 0;
}

function towardHome(other, dx, dz, distance) {
  if (other.egg < 0 || !distance) return false;
  const hx = other.home.x - other.x, hz = other.home.z - other.z;
  const left = Math.hypot(hx, hz);
  return left > 1.6 && dx * hx + dz * hz > 0.8 * distance * left;
}

// Bots give a carrier a lift or make space when crowded at the nest.
function wantsPush(p, runners, tick) {
  if ((tick + p.index * 13) % 36 !== 0) return false;
  return runners.some(other => {
    if (other === p || other.shield || other.secured) return false;
    const dx = other.x - p.x, dz = other.z - p.z, d = Math.hypot(dx, dz);
    if (d > 1.1) return false;
    return towardHome(other, dx, dz, d) ||
      (p.egg < 0 && other.egg < 0 && d < 0.95 && Math.hypot(p.x, p.z) < 1.8);
  });
}

export function stepPush(runners, inputs, tick, emit) {
  for (const p of runners) {
    if (p.shield) p.shield--;
    if (p.pushCD) p.pushCD--;
  }
  for (const p of runners) {
    if (!p.charge) {
      if (p.pushCD || p.shield || p.y > 0) continue;
      const request = p.person ? inputs[p.index].push : wantsPush(p, runners, tick);
      if (!request) continue;
      p.charge = WINDUP;
      p.pushCD = COOLDOWN;
      emit('charge', p);
      continue;
    }
    if (--p.charge) continue;
    emit('push', p);
    for (const other of runners) {
      if (other === p || other.shield || other.y > 0.22) continue;
      const dx = other.x - p.x, dz = other.z - p.z, d = Math.hypot(dx, dz);
      if (d > PUSH_RADIUS) continue;
      // A well-aimed shove doubles as a pass. Never transfer or drop an egg.
      const boost = towardHome(other, dx, dz, d);
      const speed = boost ? 8.4 : 6.4;
      other.vx = speed * (d ? dx / d : Math.sin(p.angle));
      other.vz = speed * (d ? dz / d : Math.cos(p.angle));
      other.shield = 60;
      other.grab = other.hold = 0;
      emit(boost ? 'boost' : 'bump', other);
    }
  }
}
