// Imperative HUD updates (06 §3–§5). Elements come from ui/Hud.jsx.
import { CONFIG } from '../shared/game.config.ts';
import { arena } from '../shared/arena.js';
import { ROLE, LIFE, EGG, PHASE, FX } from '../shared/protocol.js';

const $ = (id) => document.getElementById(id);
const TEAM_HEX = { A: '#9b73ff', B: '#2ee0c8' };
const EGG_STATE = ['nest', 'carried', 'vault', 'dropped', 'tossed', 'extracted', 'secured', 'lost', 'flyback'];
const fmt = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

export function createHud() {
  const H = { feed: [], dirs: [], announceUntil: 0, hitUntil: 0, mapBg: null, cache: new Map(), immuneUntil: 0, safeUntil: 0 };
  const set = (id, key, val) => {
    const k = id + '.' + key;
    if (H.cache.get(k) === val) return;
    H.cache.set(k, val);
    const el = $(id); if (!el) return;
    if (key === 'text') el.textContent = val;
    else if (key === 'show') el.classList.toggle('on', !!val);
    else if (key.startsWith('data-')) el.setAttribute(key, val);
    else if (key === 'width') el.style.width = val;
    else if (key === 'transform') el.style.transform = val;
    else if (key === 'style') el.setAttribute('style', val);
    else el.setAttribute(key, val);
  };
  H.set = set;
  const ring = (id, frac) => {
    const el = $(id); if (!el) return;
    const c = +el.getAttribute('stroke-dasharray');
    const v = (c * (1 - Math.max(0, Math.min(1, frac)))).toFixed(1);
    if (H.cache.get(id) !== v) { H.cache.set(id, v); el.setAttribute('stroke-dashoffset', v); }
  };
  H.reset = () => { H.cache.clear(); H.feed = []; const kf = $('killfeed'); if (kf) kf.innerHTML = ''; };

  // Pre-rendered top-down arena image (real 3D render captured at boot).
  H.setMapImage = (img) => { H.mapBg = img; };
  const A = arena(), MAP = 120;
  const toMap = (x, z, s) => [s / 2 + (x / MAP) * s, s / 2 + (z / MAP) * s];

  H.announce = (text, sub = '', secs = 2.2) => {
    set('announceTxt', 'text', text); set('announceSub', 'text', sub);
    // Restart on the compositor without forcing layout after the text changes.
    H.banner?.cancel();
    H.banner = $('announce')?.animate([
      { opacity: 0, transform: 'translateX(-50%) scale(1.35)' },
      { opacity: 1, transform: 'translateX(-50%) scale(1)', offset: .12 },
      { opacity: 1, offset: .78 },
      { opacity: 0, transform: 'translate(-50%, -10px)' },
    ], { duration: secs * 1000, easing: 'ease-out' });
    H.announceUntil = performance.now() + secs * 1000;
  };
  H.killfeed = (html, cls = '') => {
    const kf = $('killfeed'); if (!kf) return;
    const d = document.createElement('div'); d.className = 'kf ' + cls; d.innerHTML = html; kf.prepend(d);
    H.feed.push({ el: d, until: performance.now() + 6000 });
    while (kf.children.length > 5) kf.lastChild.remove();
  };
  H.hit = () => { H.hitUntil = performance.now() + 180; };
  H.damageFrom = (angle) => {
    const box = $('dmgDirs'); if (!box) return;
    const d = document.createElement('i'); d.className = 'dmg'; box.appendChild(d);
    H.dirs.push({ el: d, angle, until: performance.now() + 1100 });
  };
  H.immune = () => { H.immuneUntil = performance.now() + 900; };
  H.safe = () => { H.safeUntil = performance.now() + 700; };

  /**
   * ctx: { M (match view), me, frames (views), self (render pos), priv, camYaw, project(x,y,z)->{x,y,on}, names, teams, pings, myTeam, fps, latency, scoreboard }
   */
  H.update = (ctx) => {
    const { M, me, priv } = ctx, f = M?.frames?.[me];
    const now = performance.now();
    if (!M || !f) return;
    set('hud', 'data-phase', String(M.phase));
    // Top: timer, phase, eggs, score.
    const left = M.phase === PHASE.OVERTIME ? CONFIG.match.overtimeMaxSec - M.t : M.len - M.t;
    set('timer', 'text', M.phase === PHASE.END ? '0:00' : fmt(left));
    set('phaseName', 'text', ['Pre-round', 'Heist', 'Overtime', 'Eruption', 'Escape', 'Round over'][M.phase] + (M.suddenDeath ? ' · SD' : ''));
    set('timer', 'class', left < 30 && (M.phase === PHASE.HEIST || M.phase === PHASE.ESCAPE) ? 'urgent' : M.phase === PHASE.OVERTIME ? 'urgent' : '');
    M.eggs.forEach((e, i) => set('egg' + i, 'data-s', EGG_STATE[e.state]));
    set('scoreA', 'text', String(M.score.A)); set('scoreB', 'text', String(M.score.B));
    // Bars.
    const P2 = M.phase === PHASE.ESCAPE;
    set('hpFill', 'width', Math.max(0, f.hp) + '%');
    set('hpNum', 'text', String(Math.ceil(f.hp)));
    set('bars', 'data-p2', P2 && f.role === ROLE.STEALER ? '1' : '0');
    if (priv) {
      const stam = ctx.selfMv ? ctx.selfMv.stamina : priv.mv.stamina;
      set('stFill', 'width', (stam / CONFIG.move.stamina) * 100 + '%');
      set('stFill', 'data-ex', ctx.selfMv?.exhausted ? '1' : '0');
      const cd = ctx.cd || priv.cd, C = CONFIG;
      const dashCd = ctx.selfMv ? ctx.selfMv.dashCd : priv.mv.dashCd, dashMax = C.move.dashCd * (f.egg >= 0 ? C.move.dashCarryMul : 1);
      for (const id of ['kDash', 'kDash2', 'kDash3']) { ring(id + 'Ring', 1 - dashCd / dashMax); set(id, 'data-ready', dashCd <= 0 ? '1' : '0'); }
      if (f.role === ROLE.STEALER) {
        [['wGlue', cd.glue, C.glue.cooldown], ['wSmoke', cd.smoke, C.smoke.cooldown], ['wGust', cd.gust, C.gust.cooldown]].forEach(([id, v, max], i) => {
          ring(id + 'Ring', 1 - v / max); set(id, 'data-ready', v <= 0 ? '1' : '0'); set(id, 'data-sel', ctx.weapon === i ? '1' : '0');
        });
      } else if (f.role === ROLE.PROTECTOR) { ring('kTagRing', 1 - cd.tag / C.protector.tagCooldown); set('kTag', 'data-ready', cd.tag <= 0 ? '1' : '0'); }
      else {
        set('ammoNum', 'text', String(priv.ammo)); set('ammoState', 'text', priv.reload > 0 ? 'Reloading…' : 'Ember Blaster');
        ring('kSlamRing', 1 - cd.slam / C.hunter.slamCd); set('kSlam', 'data-ready', cd.slam <= 0 ? '1' : '0');
        ring('kClawRing', 1 - cd.claw / C.hunter.clawCd); set('kClaw', 'data-ready', cd.claw <= 0 ? '1' : '0');
      }
      // Status overlays (text parts; the screen shaders live in the post effect).
      const stuck = priv.fx[FX.STUCK];
      set('stuckBox', 'show', stuck > 0);
      if (stuck > 0) { set('stuckNum', 'text', String(Math.ceil(stuck))); ring('stuckRing', stuck / (P2 ? C.glue.stuckSecP2 : C.glue.stuckSecP1)); }
      set('blindTag', 'show', priv.fx[FX.BLIND] > 0);
      set('immuneTag', 'show', now < H.immuneUntil || (priv.imm[FX.STUCK] > 0 && priv.imm[FX.STUCK] < 4.6 && f.role !== ROLE.STEALER));
      set('safeTag', 'show', f.zone && P2 && f.role === ROLE.STEALER);
    }
    set('downedBox', 'show', f.life === LIFE.DOWNED);
    if (f.life === LIFE.DOWNED) set('bleedNum', 'text', String(Math.ceil(f.timer)));
    // Interact / revive / secure / extract ring.
    const prog = f.prog, label = ['', 'Taking egg', 'Picking up', 'Reviving', 'Executing', 'Securing'][f.inter] || (prog > 0 ? 'Extracting' : '');
    set('interact', 'show', prog > 0);
    if (prog > 0) { ring('interactRing', prog); set('interactTxt', 'text', label); }
    set('hitmark', 'show', now < H.hitUntil);
    set('announce', 'data-live', now < H.announceUntil ? '1' : '0');
    // Spectating / respawn note.
    const spec = f.life === LIFE.RESPAWNING ? `Respawning in ${Math.ceil(f.timer)}…` : f.life === LIFE.ELIMINATED ? `Eliminated · spectating ${ctx.spectating || ''}` : f.life === LIFE.ESCAPED ? `Escaped! Spectating ${ctx.spectating || ''}` : '';
    set('spectate', 'text', spec); set('spectate', 'show', !!spec);
    // Off-screen arrow: nearest egg (P1) or active zone / extraction (P2).
    let target = null, tlabel = '';
    if (M.phase === PHASE.HEIST || M.phase === PHASE.OVERTIME) {
      if (f.role === ROLE.STEALER && f.egg >= 0) { let bd = 1e9; for (const v of A.vaults) { const d = Math.hypot(v.x - ctx.self.x, v.z - ctx.self.z); if (d < bd) { bd = d; target = { x: v.x, y: CONFIG.arena.ground + 1, z: v.z }; } } tlabel = 'Vault'; }
      else { let bd = 1e9; for (const e of M.eggs) { if (e.state === EGG.VAULT || (e.state === EGG.CARRIED && e.carrier === me)) continue; const d = Math.hypot(e.x - ctx.self.x, e.z - ctx.self.z); if (d < bd) { bd = d; target = e; } } tlabel = 'Egg'; }
    } else if (P2 && f.role === ROLE.STEALER) {
      const X = M.extraction, arrived = X && M.t >= X.at;
      if (arrived && (f.egg >= 0 || !M.zones.some((z) => z.state === 1 || z.state === 2))) { const s = A.isles[X.isle]; target = { x: s.x, y: CONFIG.arena.ground + 2, z: s.z }; tlabel = 'Extraction'; }
      else { let bd = 1e9; for (const z of M.zones) { if (z.state !== 1 && z.state !== 2) continue; const s = z.kind ? A.vaults[z.idx] : A.isles[z.idx], d = Math.hypot(s.x - ctx.self.x, s.z - ctx.self.z); if (d < bd) { bd = d; target = { x: s.x, y: CONFIG.arena.ground + 1, z: s.z }; } } tlabel = 'Safe zone'; }
    } else if (P2) {
      let bd = 1e9; for (const e of M.eggs) { if (e.state !== EGG.DROPPED) continue; const d = Math.hypot(e.x - ctx.self.x, e.z - ctx.self.z); if (d < bd) { bd = d; target = e; } } tlabel = 'Dropped egg';
    }
    const arrow = $('arrow');
    if (arrow) {
      let show = false;
      if (target && f.life === LIFE.ALIVE) {
        const p = ctx.project(target.x, (target.y || 5) + 0.5, target.z);
        const margin = 60, inView = p.on && p.x > margin && p.x < innerWidth - margin && p.y > margin && p.y < innerHeight - margin;
        if (!inView) {
          show = true;
          let dx = p.x - innerWidth / 2, dy = p.y - innerHeight / 2;
          if (!p.on) { dx = -dx; dy = -dy; if (Math.abs(dy) < 1) dy = 1; }
          const ang = Math.atan2(dy, dx), r = Math.min(innerWidth, innerHeight) * 0.38;
          set('arrow', 'transform', `translate(${(innerWidth / 2 + Math.cos(ang) * r) | 0}px, ${(innerHeight / 2 + Math.sin(ang) * r) | 0}px) translate(-50%,-50%)`);
          const svg = arrow.firstElementChild; svg.style.transform = `rotate(${ang + Math.PI / 2}rad)`;
          set('arrowTxt', 'text', tlabel + ' · ' + Math.round(Math.hypot(target.x - ctx.self.x, target.z - ctx.self.z)) + 'm');
        }
      }
      set('arrow', 'show', show);
    }
    // Killfeed fade, damage direction wedges.
    for (const k of H.feed) if (now > k.until) k.el.classList.add('out');
    H.feed = H.feed.filter((k) => { if (now > k.until + 600) { k.el.remove(); return false; } return true; });
    H.dirs = H.dirs.filter((d) => {
      if (now > d.until) { d.el.remove(); return false; }
      const rel = d.angle - ctx.camYaw;
      d.el.style.transform = `translate(-50%,-50%) rotate(${-rel}rad) translateY(-120px)`;
      d.el.style.opacity = String((d.until - now) / 1100);
      return true;
    });
    set('netTag', 'text', (ctx.mode === 'solo' ? 'Solo' : ctx.latency + ' ms') + (ctx.showFps ? ' · ' + Math.round(ctx.fps) + ' fps · ' + Math.round(ctx.scale * 100) + '%' : ''));
    if (!H.nextMap || performance.now() >= H.nextMap) {
      drawMinimap(ctx);
      H.nextMap = performance.now() + 50;
    }
    if (ctx.scoreboard) drawScoreboard(ctx);
    set('scoreboard', 'show', !!ctx.scoreboard);
  };

  let mapAcc = 0;
  function drawMinimap(ctx) {
    const cv = $('minimap'); if (!cv) return;
    if ((mapAcc = (mapAcc + 1) % 2)) return;
    const g = cv.getContext('2d'), s = cv.width, { M, me } = ctx, f = M.frames[me];
    g.clearRect(0, 0, s, s);
    g.save();
    g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 2, 0, Math.PI * 2); g.clip();
    if (H.mapBg) g.drawImage(H.mapBg, 0, 0, s, s); else { g.fillStyle = '#1a0d08'; g.fillRect(0, 0, s, s); }
    g.fillStyle = 'rgba(10,6,6,.25)'; g.fillRect(0, 0, s, s);
    const P2 = M.phase === PHASE.ESCAPE;
    // Vaults (P1), zones + extraction (P2).
    if (!P2) for (const v of A.vaults) { const [x, y] = toMap(v.x, v.z, s); g.strokeStyle = 'rgba(255,200,90,.9)'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 5, 0, 7); g.stroke(); }
    if (P2) {
      for (const z of M.zones) {
        if (z.state !== 1 && z.state !== 2) continue;
        const site = z.kind ? A.vaults[z.idx] : A.isles[z.idx], [x, y] = toMap(site.x, site.z, s);
        g.fillStyle = z.state === 2 ? 'rgba(255,120,90,.28)' : 'rgba(60,255,200,.28)'; g.strokeStyle = z.state === 2 ? '#ff7a5a' : '#3cffc8';
        g.beginPath(); g.arc(x, y, (CONFIG.zones.radius / MAP) * s, 0, 7); g.fill(); g.stroke();
      }
      if (M.extraction && M.t >= M.extraction.at - CONFIG.extraction.warnSec) {
        const site = A.isles[M.extraction.isle], [x, y] = toMap(site.x, site.z, s);
        g.strokeStyle = '#7fd8ff'; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, 7 + Math.sin(performance.now() / 200) * 2, 0, 7); g.stroke();
        g.fillStyle = '#7fd8ff'; g.font = 'bold 10px Barlow Condensed, sans-serif'; g.textAlign = 'center'; g.fillText('EXTRACT', x, y - 11);
      }
    }
    // Eggs.
    for (const e of M.eggs) {
      if ([EGG.EXTRACTED, EGG.SECURED, EGG.LOST].includes(e.state)) continue;
      if (e.state === EGG.CARRIED) continue;
      const [x, y] = toMap(e.x, e.z, s); g.fillStyle = '#ffc23a'; g.beginPath(); g.ellipse(x, y, 3, 4, 0, 0, 7); g.fill();
    }
    // Players: teammates always; enemies when revealed (Nest Alarm) or nearby.
    M.frames.forEach((p, i) => {
      if (p.life === LIFE.RESPAWNING || p.life === LIFE.ELIMINATED || p.life === LIFE.ESCAPED) return;
      const v = ctx.frames?.[i] || p, mate = ctx.teams[i] === ctx.myTeam;
      const near = Math.hypot(v.x - ctx.self.x, v.z - ctx.self.z) < 14;
      if (!mate && !p.reveal && !near) return;
      const [x, y] = toMap(i === me ? ctx.self.x : v.x, i === me ? ctx.self.z : v.z, s);
      if (i === me) {
        g.save(); g.translate(x, y); g.rotate(-ctx.camYaw + Math.PI);
        g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -6); g.lineTo(4.5, 5); g.lineTo(0, 2.5); g.lineTo(-4.5, 5); g.closePath(); g.fill(); g.restore();
        return;
      }
      g.fillStyle = mate ? TEAM_HEX[ctx.teams[i]] : '#ff4a3a';
      g.beginPath(); g.arc(x, y, p.egg >= 0 ? 4.5 : 3.2, 0, 7); g.fill();
      if (p.egg >= 0) { g.strokeStyle = '#ffc23a'; g.lineWidth = 2; g.stroke(); }
      if (p.life === LIFE.DOWNED) { g.strokeStyle = '#ff4040'; g.lineWidth = 2; g.beginPath(); g.moveTo(x - 5, y); g.lineTo(x + 5, y); g.moveTo(x, y - 5); g.lineTo(x, y + 5); g.stroke(); }
    });
    for (const p of ctx.pings) { const [x, y] = toMap(p.x, p.z, s); g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 5 + ((performance.now() / 120) % 6), 0, 7); g.stroke(); }
    g.restore();
    g.strokeStyle = 'rgba(255,220,170,.35)'; g.lineWidth = 2; g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 2, 0, 7); g.stroke();
    void f;
  }
  function drawScoreboard(ctx) {
    const el = $('scoreboard'); if (!el) return;
    const key = JSON.stringify([ctx.M.score, ctx.M.frames.map((f) => [f.life, f.egg, f.hp | 0])]);
    if (H.cache.get('sb') === key) return; H.cache.set('sb', key);
    const rows = (t) => ctx.names.map((n, i) => ({ n, i })).filter((r) => ctx.teams[r.i] === t).map(({ n, i }) => {
      const f = ctx.M.frames[i];
      const st = ['', 'Downed', 'Out', 'Escaped', 'Respawning'][f.life] || (f.egg >= 0 ? 'Carrying' : '');
      return `<tr class="${i === ctx.me ? 'self' : ''}"><td>${esc(n)}</td><td>${['Stealer', 'Protector', 'Hunter'][f.role]}</td><td>${st}</td></tr>`;
    }).join('');
    el.innerHTML = `<div class="sbCols"><div class="teamA"><h4>Obsidian · ${ctx.M.score.A}</h4><table>${rows('A')}</table></div><div class="teamB"><h4>Jade · ${ctx.M.score.B}</h4><table>${rows('B')}</table></div></div>`;
  }
  return H;
}
export const esc = (s) => String(s).replace(/[&<>"']/g, (k) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[k]));
