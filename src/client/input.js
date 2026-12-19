// Desktop (pointer lock, WASD), touch (stick, look pad, buttons) and gamepad → one input state.
import { BTN } from '../shared/protocol.js';

export const DEFAULT_KEYS = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', sprint: 'ShiftLeft', dash: 'ControlLeft', dash2: 'AltLeft',
  interact: 'KeyF', toss: 'KeyG', ping: 'KeyZ', reload: 'KeyR', slam: 'KeyQ', claw: 'KeyE', swap: 'KeyC', scores: 'Tab', w1: 'Digit1', w2: 'Digit2', w3: 'Digit3',
};

export function createInput(canvas, cam, opts) {
  const I = {
    keys: new Set(), mouse: 0, weapon: 0, locked: false, touch: matchMedia('(pointer: coarse)').matches,
    joy: { x: 0, y: 0, id: null }, look: { id: null, x: 0, y: 0 }, tb: 0, enabled: false, pressed: 0, sprintToggle: false,
  };
  const on = (t, e, f, o) => { t.addEventListener(e, f, o); cleanups.push(() => t.removeEventListener(e, f, o)); };
  const cleanups = [];
  const K = () => opts.keys();
  on(window, 'keydown', (e) => {
    if (!I.enabled || e.target?.tagName === 'INPUT') return;
    const k = K();
    if ([k.dash, k.dash2, 'Tab', 'Space'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    I.keys.add(e.code);
    // Match the touch latch so taps shorter than one rendered frame survive.
    if (e.code === k.jump) I.pressed |= BTN.JUMP;
    if ([k.dash, k.dash2, 'ControlRight'].includes(e.code)) I.pressed |= BTN.DASH;
    if (e.code === k.toss) I.pressed |= BTN.TOSS;
    if (e.code === k.slam) I.pressed |= BTN.SLAM;
    if (e.code === k.claw) I.pressed |= BTN.CLAW | BTN.NET;
    if (e.code === k.ping) I.pressed |= BTN.PING;
    if (e.code === k.reload) I.pressed |= BTN.RELOAD;
    if (e.code === k.w1) I.weapon = 0; if (e.code === k.w2) I.weapon = 1; if (e.code === k.w3) I.weapon = 2;
    if (e.code === k.swap) cam.side *= -1;
    opts.onKey?.(e.code, true);
  });
  on(window, 'keyup', (e) => { I.keys.delete(e.code); opts.onKey?.(e.code, false); });
  I.reset = () => {
    I.keys.clear();
    I.pressed = I.mouse = I.tb = I.joy.x = I.joy.y = 0;
    I.joy.id = I.look.id = null;
    I.sprintToggle = false;
    document.querySelectorAll('[data-btn].down').forEach((b) => b.classList.remove('down'));
    stick()?.classList.remove('on');
    const knob = stick()?.firstElementChild;
    if (knob) knob.style.transform = '';
  };
  on(window, 'blur', I.reset);
  on(canvas, 'mousedown', (e) => {
    if (!I.enabled || I.touch) return;
    if (!I.locked) { canvas.requestPointerLock?.()?.catch(() => {}); return; }
    I.mouse |= 1 << e.button;
    if (e.button === 0) I.pressed |= BTN.FIRE;
  });
  on(window, 'mouseup', (e) => { I.mouse &= ~(1 << e.button); });
  on(canvas, 'contextmenu', (e) => e.preventDefault());
  on(document, 'pointerlockchange', () => { I.locked = document.pointerLockElement === canvas; opts.onLock?.(I.locked); });
  on(window, 'mousemove', (e) => { if (I.locked && I.enabled) cam.look(e.movementX, e.movementY, opts.sens(), opts.invert()); });
  on(window, 'wheel', (e) => { if (I.locked && I.enabled) I.weapon = (I.weapon + (e.deltaY > 0 ? 1 : 2)) % 3; }, { passive: true });

  // ---- touch ----
  const stick = () => document.getElementById('stick');
  on(window, 'touchstart', (e) => {
    if (!I.enabled) return;
    for (const t of e.changedTouches) {
      const el = t.target;
      const btn = el.closest?.('[data-btn]');
      if (btn) {
        const bit = BTN[btn.dataset.btn] || 0;
        I.tb |= bit;
        // A short tap can start and end between two slow rendered frames.
        // Latch one-shot actions until the next actual simulation tick.
        I.pressed |= bit & (BTN.JUMP | BTN.DASH | BTN.FIRE | BTN.PING | BTN.TOSS | BTN.SLAM | BTN.CLAW);
        if (btn.dataset.weapon) I.weapon = +btn.dataset.weapon;
        if (bit === BTN.SPRINT) I.sprintToggle = !I.sprintToggle;
        btn.classList.add('down'); btn.dataset.tid = t.identifier;
        continue;
      }
      if (el.closest?.('.panel, button, input, select')) continue;
      if (t.clientX < innerWidth * 0.42 && I.joy.id === null) {
        I.joy.id = t.identifier; I.joy.cx = t.clientX; I.joy.cy = t.clientY;
        const s = stick(); if (s) { s.style.left = t.clientX + 'px'; s.style.top = t.clientY + 'px'; s.classList.add('on'); }
      } else if (I.look.id === null) { I.look.id = t.identifier; I.look.x = t.clientX; I.look.y = t.clientY; cam.lastTouch = performance.now(); }
    }
  }, { passive: true });
  on(window, 'touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === I.joy.id) {
        const dx = t.clientX - I.joy.cx, dy = t.clientY - I.joy.cy, r = 56, l = Math.hypot(dx, dy) || 1, k = Math.min(1, l / r);
        const strength = Math.max(0, (k - .09) / .91);
        I.joy.x = (dx / l) * strength; I.joy.y = (-dy / l) * strength;
        const knob = stick()?.firstElementChild; if (knob) knob.style.transform = `translate(${I.joy.x * r}px, ${-I.joy.y * r}px)`;
      } else if (t.identifier === I.look.id) {
        cam.look((t.clientX - I.look.x) * 1.6, (t.clientY - I.look.y) * 1.6, opts.sens(), opts.invert());
        I.look.x = t.clientX; I.look.y = t.clientY; cam.lastTouch = performance.now();
      }
    }
  }, { passive: true });
  const end = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === I.joy.id) { I.joy.id = null; I.joy.x = I.joy.y = 0; const s = stick(); if (s) { s.classList.remove('on'); s.firstElementChild.style.transform = ''; } }
      if (t.identifier === I.look.id) I.look.id = null;
      document.querySelectorAll('[data-btn].down').forEach((b) => { if (+b.dataset.tid === t.identifier) { b.classList.remove('down'); if (b.dataset.btn !== 'SPRINT') I.tb &= ~(BTN[b.dataset.btn] || 0); } });
    }
  };
  on(window, 'touchend', end, { passive: true }); on(window, 'touchcancel', I.reset, { passive: true });

  // ---- gamepad (standard mapping) ----
  // Left stick moves, right stick looks. A jump, B dash, X interact, Y toss, RT fire, LT aim, LB slam, RB next gun,
  // R3 claw, L3 sprint toggle, D-pad up ping, D-pad left/right guns, Back scores, Start pause.
  const dead = (v) => { const a = Math.abs(v || 0); return a < .16 ? 0 : Math.sign(v) * (a - .16) / .84; };
  const pad = { x: 0, y: 0, bits: 0, prev: 0, device: null };
  I.pad = pad;
  I.gamepad = (dt) => {
    const g = [...(navigator.getGamepads?.() || [])].find((p) => p?.connected && p.mapping === 'standard');
    pad.device = g || null;
    if (!g) { pad.x = pad.y = pad.bits = pad.prev = 0; return; }
    let bits = 0;
    for (let i = 0; i < 16; i++) if (g.buttons[i]?.pressed || g.buttons[i]?.value > .4) bits |= 1 << i;
    const down = bits & ~pad.prev, up = pad.prev & ~bits;
    pad.prev = bits;
    if (down & (1 << 9)) opts.onPause?.();
    if (!I.enabled) { pad.x = pad.y = pad.bits = 0; return; }
    pad.bits = bits; pad.x = dead(g.axes[0]); pad.y = -dead(g.axes[1]);
    const rx = dead(g.axes[2]), ry = dead(g.axes[3]);
    if (rx || ry) cam.look(rx * Math.abs(rx) * 1250 * dt, ry * Math.abs(ry) * 850 * dt, opts.sens(), opts.invert());
    if ((down || rx || ry || pad.x || pad.y) && !I.locked && !I.touch) opts.onLock?.(true);      // hide the click-to-play prompt
    if (down & 1) I.pressed |= BTN.JUMP;
    if (down & 2) I.pressed |= BTN.DASH;
    if (down & 8) I.pressed |= BTN.TOSS;
    if (down & 16) I.pressed |= BTN.SLAM;
    if (down & 128) I.pressed |= BTN.FIRE;
    if (down & (1 << 11)) I.pressed |= BTN.CLAW | BTN.NET;
    if (down & (1 << 12)) I.pressed |= BTN.PING;
    if (down & (1 << 10)) I.sprintToggle = !I.sprintToggle;
    if (down & (32 | (1 << 15))) I.weapon = (I.weapon + 1) % 3;
    if (down & (1 << 14)) I.weapon = (I.weapon + 2) % 3;
    if ((down | up) & (1 << 8)) opts.onKey?.('Tab', !!(down & (1 << 8)));
    if (Math.hypot(pad.x, pad.y) < .1 && !I.joy.id && !I.keys.size) I.sprintToggle = I.touch ? I.sprintToggle : false;
  };
  // Controller rumble for hits, slams and hard landings. k: 0..1.
  I.rumble = (k, ms = 180) => {
    try { pad.device?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, k), weakMagnitude: Math.min(1, k * .6) })?.catch?.(() => {}); } catch { /* unsupported */ }
  };

  // Sample the current input into a command (camera-relative stick + buttons).
  I.sample = (cmd, consume = true) => {
    const k = K(), key = (c) => I.keys.has(c);
    let mx = 0, my = 0, b = 0;
    if (I.enabled) {
      mx = (key(k.right) ? 1 : 0) - (key(k.left) ? 1 : 0) + I.joy.x + pad.x;
      my = (key(k.forward) ? 1 : 0) - (key(k.back) ? 1 : 0) + I.joy.y + pad.y;
      const l = Math.hypot(mx, my); if (l > 1) { mx /= l; my /= l; }
      if (key(k.jump)) b |= BTN.JUMP;
      if (key(k.sprint) || key('ShiftRight') || I.sprintToggle || Math.hypot(I.joy.x, I.joy.y) > 0.92) b |= BTN.SPRINT;
      if (key(k.dash) || key(k.dash2) || key('ControlRight')) b |= BTN.DASH;
      if (I.mouse & 1) b |= BTN.FIRE;
      if (I.mouse & 4) b |= BTN.AIM;
      if (I.mouse & 2) b |= BTN.AIM;
      if (key(k.interact)) b |= BTN.INTERACT;
      if (key(k.toss)) b |= BTN.TOSS;
      if (key(k.ping) || (I.mouse & 4 && false)) b |= BTN.PING;
      if (key(k.reload)) b |= BTN.RELOAD;
      if (key(k.slam)) b |= BTN.SLAM;
      if (key(k.claw)) b |= BTN.CLAW | BTN.NET;
      const g = pad.bits;
      if (g & 1) b |= BTN.JUMP;
      if (g & 2) b |= BTN.DASH;
      if (g & 4) b |= BTN.INTERACT;
      if (g & 8) b |= BTN.TOSS;
      if (g & 16) b |= BTN.SLAM;
      if (g & 64) b |= BTN.AIM;
      if (g & 128) b |= BTN.FIRE;
      if (g & (1 << 11)) b |= BTN.CLAW | BTN.NET;
      if (Math.hypot(pad.x, pad.y) > .92) b |= BTN.SPRINT;
      b |= (I.tb | I.pressed) & ~BTN.SPRINT;
    }
    if (consume) I.pressed = 0;
    cmd.mx = mx; cmd.my = my; cmd.yaw = cam.yaw; cmd.pitch = cam.pitch; cmd.b = b; cmd.w = I.weapon;
    return cmd;
  };
  I.dispose = () => cleanups.forEach((f) => f());
  I.unlock = () => { if (document.pointerLockElement) document.exitPointerLock(); };
  return I;
}
