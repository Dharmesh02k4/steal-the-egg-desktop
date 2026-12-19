// Client controller: boot, scenes (menu, lobby, match), prediction loop, events, cinematics.
import * as THREE from 'three';
import { CONFIG, DT } from '../shared/game.config.ts';
import { arenaSpec, SIZES } from '../shared/arenas.js';
import { arena } from '../shared/arena.js';
import { world as collisionWorld, aimFrom, muzzle } from '../shared/match.js';
import { raycast, groundSolid } from '../shared/collision.js';
import { ROLE, LIFE, EGG, PHASE, FX, BTN } from '../shared/protocol.js';
import { aimDir, clamp, wrap, mix } from '../shared/math.js';
import { defaultQuality } from './renderBudget.js';
import { createRenderer } from './renderer.js';
import { bakeTextures, applyScans, worldUniforms } from './materials.js';
import { habitats } from './biomes.js';
import { buildWorld, updateWorld } from './world.js';
import { skyEnvironment, skyUniforms, HAZE } from './lavaSky.js';
import { createFx, updateFx, localShot, impactFx, fxEvent, colorblind } from './fx.js';
import { createPlayers } from './players.js';
import { createCameraRig } from './camera.js';
import { createInput, DEFAULT_KEYS } from './input.js';
import { createAudio } from './audio.js';
import { createHud, esc } from './hud.js';
import { openSession, predict, selfRender, interpolate, selfPlayer } from './session.js';
import { store, actions, save, loadPrefs, loadLook } from '../ui/store.js';
import { TEAM_COLORS, pose } from './characterModel.js';
import { createRagdoll } from './ragdoll.js';

const G = CONFIG.arena.ground;
const TEAM_NAME = { A: 'Obsidian', B: 'Jade' };
const KITS = [{ top: 2, cut: 0, skin: 1, glasses: 2, hair: 0, beard: 1, gender: 0 }, { top: 1, cut: 3, skin: 2, glasses: 0, hair: 1, beard: 0, gender: 1 }, { top: 4, cut: 1, skin: 3, glasses: 0, hair: 1, beard: 0, gender: 0 }, { top: 5, cut: 2, skin: 4, glasses: 0, hair: 2, beard: 0, gender: 1 }];

export function mountGame() {
  let disposed = false, raf = 0;
  const canvas = document.getElementById('game');
  if (!canvas.getContext('webgl2', { antialias: false, stencil: false, powerPreference: 'high-performance' })) { store.set({ loading: 'This game needs WebGL 2. Enable hardware acceleration in your browser to play.' }); return () => {}; }
  let prefs = loadPrefs(), look = loadLook();
  const touch = matchMedia('(pointer: coarse)').matches;
  if (!CONFIG.graphics[prefs.quality]?.pixelRatio) {
    // The desktop app targets gaming PCs: start on High there; the web build still probes the device.
    prefs.quality = globalThis.eggDesktop?.desktop ? 'high' : defaultQuality(touch, navigator.hardwareConcurrency || 4, navigator.deviceMemory || 4);
  }
  const qOverride = new URLSearchParams(location.search).get('quality');
  if (CONFIG.graphics[qOverride]?.pixelRatio) prefs.quality = qOverride;
  prefs.arenaId = arenaSpec(prefs.arenaId).id;
  if (!SIZES.includes(prefs.teamSize)) prefs.teamSize = CONFIG.match.teamSize;
  store.set({ prefs, look, touch });

  const R = createRenderer(canvas);
  R.quality = prefs.quality; R.preset = CONFIG.graphics[prefs.quality];
  const scene = R.scene, camera = R.camera;
  let A = arena(prefs.arenaId), world = collisionWorld(A.spec.id);
  store.set({ loading: 'Forging the caldera…' });
  const tex = bakeTextures(R.renderer, R.preset.texture);
  if (R.preset.texture >= 1024) applyScans(tex);
  let W = buildWorld(R, tex, A);
  // ---- lighting: low sun through ash haze, sky light from the environment map, lava light from below ----
  const sunDir = new THREE.Vector3(-0.62, 0.46, -0.64).normalize();
  const sun = new THREE.DirectionalLight(new THREE.Color(1.0, 0.76, 0.55), 3.6);
  sun.castShadow = true;
  const span = CONFIG.graphics.shadowSpan / 2;
  Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 260 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.035; sun.shadow.radius = 2.5;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0x9ea6b6, 0x2a211c, 0.55); scene.add(hemi);
  const lavaUp = new THREE.DirectionalLight(new THREE.Color(1, 0.36, 0.08), 0.5); lavaUp.position.set(0.2, -1, 0.1); scene.add(lavaUp, lavaUp.target);
  const fill = new THREE.DirectionalLight(0xb9c6dc, .42); fill.position.set(0.7, 0.4, 0.8); scene.add(fill);
  scene.fog = new THREE.FogExp2(0, 0.0064); scene.fog.color.copy(HAZE);
  function lightArena() {
    const h = habitats[A.spec.id];
    scene.fog.color.copy(HAZE);
    scene.fog.density = h.density;
    sun.color.setHex(h.light);
    sun.intensity = h.tree ? 4.15 : 3.6;
    hemi.color.setHex(h.tree ? h.haze : 0x9ea6b6);
    hemi.intensity = h.tree ? 1.06 : .55;
    fill.intensity = h.tree ? 1.08 : .42;
    const water = h.sea === 'water';
    lavaUp.intensity = water ? 0 : .5;
    R.hazeScale = water ? 0 : 1;      // no heat shimmer over water
    R.shaftScale = water ? .35 : 1;   // a clear day: thinner sun shafts
    if (R.status) R.status.uniforms.get('uHaze').value = R.preset.haze ? R.hazeScale : 0;
  }
  lightArena();
  let envRT = skyEnvironment(R.renderer, tex.flow, R.preset.lod ? 256 : 128); scene.environment = envRT.texture; scene.environmentIntensity = 0.58;
  const braziers = [];
  W.braziers.slice(0, 4).forEach((b) => { const l = new THREE.PointLight(0xff8a3a, 8, 9, 2); l.position.set(b.x, b.y + 0.3, b.z); scene.add(l); braziers.push(l); });
  R.sun = sun;
  const applyQuality = (q) => {
    sun.castShadow = q.shadow > 0;
    sun.shadow.map?.dispose(); sun.shadow.map = null;
    if (q.shadow) sun.shadow.mapSize.set(q.shadow, q.shadow);
    canvas.dataset.quality = R.quality;
    braziers.forEach((l) => { l.visible = q.shadow >= 2048; });
    lavaUp.visible = q.lod > 0;
    F?.setScale(q.particles); F?.setLights(q.shadow >= 2048);
    PL && (PL.high = q.shadow >= 2048);
    R.onQualityWorld?.(q);
  };
  R.onQuality = applyQuality;
  let F = null, PL = null;
  F = createFx(R, R.preset);
  PL = createPlayers(R, document.getElementById('labels'));
  R.setAdaptive(prefs.adaptive);
  R.setQuality(prefs.quality);

  const cam = createCameraRig(camera, world);
  cam.shakeOn = prefs.shake; cam.follow = touch;
  const audio = createAudio(() => prefs);
  const hud = createHud();
  const input = createInput(canvas, cam, {
    keys: () => DEFAULT_KEYS, sens: () => prefs.sens, invert: () => prefs.invert,
    onLock: (l) => store.set({ locked: l }),
    onPause: () => { if (mode !== 'match') return; const o = store.get().overlay; if (!o) actions.overlay('pause'); else if (o === 'pause') actions.overlay(null); },
    onKey: (code, down) => {
      if (code === 'Tab') store.set({ scoreboard: down });
      if (code === 'Escape' && down && S && mode === 'match') { /* pointer lock exit also opens the menu */ }
    },
  });
  { const shake = cam.addShake; cam.addShake = (k) => { shake(k); input.rumble(k); }; }
  addEventListener('keydown', onEsc);
  function onEsc(e) {
    if (e.code !== 'Escape') return;
    const st = store.get();
    if (st.overlay) { actions.overlay(st.overlay === 'settings' || st.overlay === 'how' ? (mode === 'match' ? 'pause' : null) : null); return; }
    if (mode === 'match') actions.overlay('pause');
  }
  // Only an unexpected unlock (the player pressed Esc) opens the match menu.
  let quietUnlock = false;
  const unlock = () => { if (document.pointerLockElement) { quietUnlock = true; input.unlock(); } };
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement) return;
    if (quietUnlock) { quietUnlock = false; return; }
    if (mode === 'match' && !store.get().overlay && !touch && S?.view && !finalShown && !cine) actions.overlay('pause');
  });

  // ---- minimap background: real top-down render of the arena ----
  function captureMap() {
    const oc = new THREE.OrthographicCamera(-60, 60, 60, -60, 1, 200);
    oc.position.set(0, 120, 0); oc.up.set(0, 0, -1); oc.lookAt(0, 0, 0);
    const size = R.preset.lod ? 512 : 256, rt = new THREE.WebGLRenderTarget(size, size);
    updateWorld(W, time, CONFIG.arena.lava);
    const prevFog = scene.fog; scene.fog = null; W.sky.visible = false;
    // Exclude rigs, projectiles and transient FX, even after changing arenas.
    const hidden = scene.children.filter((o) => o !== W.root && !o.isLight && o.visible);
    hidden.forEach((o) => { o.visible = false; });
    oc.updateMatrixWorld();
    R.cullProps(oc, false);
    R.renderer.setRenderTarget(rt); R.renderer.render(scene, oc);
    hidden.forEach((o) => { o.visible = true; }); R.renderer.setRenderTarget(null);
    scene.fog = prevFog; W.sky.visible = true;
    const px = new Uint8Array(size * size * 4); R.renderer.readRenderTargetPixels(rt, 0, 0, size, size, px);
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d'), img = g.createImageData(size, size);
    // Flip Y and apply a simple tone curve (render targets are linear).
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const s = ((size - 1 - y) * size + x) * 4, d = (y * size + x) * 4;
      for (let k = 0; k < 3; k++) { const v = px[s + k] / 255; img.data[d + k] = Math.min(255, Math.pow(v / (v + 0.35) * 1.35, 1 / 2.2) * 255); }
      img.data[d + 3] = 255;
    }
    g.putImageData(img, 0, 0); rt.dispose();
    hud.setMapImage(c, A);
  }

  // ---------------- state ----------------
  let mode = 'menu', S = null, time = 0, last = performance.now(), cine = null, lastPhase = -1, finalShown = false, eruption = 0, lastRoomPhase = '';
  const pings = [], localImpacts = [];
  const localCd = { glue: 0, smoke: 0, gust: 0, blaster: 0, tag: 0 };
  let localAmmo = CONFIG.hunter.blasterMag, aiming = false, lastFireB = 0, menuLineup = null, spectateSeat = -1;

  function selectArena(id) {
    const next = arena(id);
    if (next === A) return;
    A = next;
    world = cam.world = collisionWorld(A.spec.id);
    if (S) S.world = world;
    W.dispose();
    W = buildWorld(R, tex, A);
    W.braziers.slice(0, 4).forEach((b, i) => braziers[i].position.set(b.x, b.y + .3, b.z));
    lightArena();
    envRT.dispose();
    envRT = skyEnvironment(R.renderer, tex.flow, R.preset.lod ? 256 : 128);
    scene.environment = envRT.texture;
    R.onQualityWorld(R.preset);
    mapDirty = true;
  }
  let mapDirty = true;
  function setMenuScene() {
    mode = 'menu'; PL.clear(); hud.reset();
    eruption = skyUniforms.uEruption.value = worldUniforms.uAsh.value = 0;
    worldUniforms.uLavaGlow.value = 1;
    selectArena(prefs.arenaId);
    scene.environmentIntensity = .58;
    for (const key of ['uBlind', 'uStuck', 'uLowHp', 'uRed', 'uGreen', 'uDowned', 'uFlash', 'uEruption']) {
      R.status.uniforms.get(key).value = 0;
    }
    menuLineup = [{ look, team: 'A', name: 'You' }, { look: KITS[0], team: 'B', name: '' }, { look: KITS[1], team: 'A', name: '' }, { look: KITS[3], team: 'B', name: '' }];
    PL.ensure(menuLineup, [0, 1, 0, 1], 0, { heroHigh: true });
    R.setDof(true, new THREE.Vector3(0.5, A.altar.y + 1.25, 1.75), 1.7);
    store.set({ screen: 'menu', lobby: null, preround: null, results: null, final: null, cinematic: false, hudMode: 'none' });
    input.enabled = false; input.reset(); unlock();
  }
  function setLobbyScene() {
    mode = 'lobby'; finalShown = false;
    store.set({ screen: 'lobby', preround: null, results: null, final: null, cinematic: false, hudMode: 'none', overlay: null });
    input.enabled = false; input.reset(); unlock();
    R.setDof(true, new THREE.Vector3(0, A.altar.y + 1.1, 0.6), 4);
  }

  // ---------------- actions for the UI ----------------
  Object.assign(actions, {
    sound: (n) => { audio.unlock(); audio.play(n === 'ui' ? 'ui' : n); },
    overlay: (o) => { if (o) input.reset(); store.set({ overlay: o }); if (!o && mode === 'match' && !touch) canvas.requestPointerLock?.()?.catch(() => {}); },
    quickPlay: () => { audio.unlock(); startSession('solo', true, prefs.name || 'You'); },
    openJoin: (create) => store.set({ connecting: { create, info: '', busy: false } }),
    cancelConnect: () => { if (S) leaveSession(true); store.set({ connecting: null }); },
    connect: (create, name, code) => { prefs.name = name; save('prefs2', prefs); audio.unlock(); startSession('online', create, name, code); },
    leave: () => { leaveSession(true); },
    ready: (on) => S?.send({ k: 'ready', on }),
    team: (t) => S?.send({ k: 'team', team: t }),
    bot: (team, add) => S?.send({ k: 'bot', team, add }),
    settings: (o) => S?.send({ k: 'settings', ...o }),
    start: () => S?.send({ k: 'start' }),
    pickVault: (v) => S?.send({ k: 'pick', vault: v }),
    backToRoom: () => { if (S?.mode === 'solo') S.autoStarted = false; S?.send({ k: 'lobby' }); },
    setPref: (k, v) => {
      prefs = { ...prefs, [k]: v }; save('prefs2', prefs); store.set({ prefs });
      if (k === 'quality' && R.quality !== v) { R.setQuality(v); R.warmup(F.warmup); }
      if (k === 'arenaId') selectArena(v);
      if (k === 'adaptive') R.setAdaptive(v);
      if (k === 'shake') cam.shakeOn = v;
      audio.setVolumes();
    },
    setLook: (k, v) => {
      look = { ...look, [k]: v };
      if (k === 'gender' && look.gender !== store.get().look.gender) Object.assign(look, v ? { cut: 3, glasses: 0, beard: 0 } : { cut: 0, glasses: 1, beard: 0 });
      save('hero', look); store.set({ look });
      if (mode === 'menu') { menuLineup[0].look = look; PL.ensure(menuLineup, [0, 1, 0, 1], 0, { heroHigh: true }); }
    },
  });

  function startSession(kind, create, name, code) {
    if (S) leaveSession(false);
    store.set({ connecting: kind === 'online' ? { create, info: 'Connecting…', busy: true, code } : null, error: '' });
    S = openSession({
      mode: kind, code, name, look, create, arenaId: prefs.arenaId, teamSize: prefs.teamSize,
      onMessage: (m) => onMessage(m),
      onStatus: (k, v) => {
        if (k === 'progress') store.set((s) => ({ connecting: s.connecting ? { ...s.connecting, info: v } : null }));
        if (k === 'link') store.set((s) => ({ net: s.net ? { ...s.net, status: { local: 'This browser only', direct: 'Online', server: 'Game server', pending: 'Connecting…' }[v] || v } : s.net }));
        if (k === 'lost') hud.announce('Reconnecting…', '', 2);
      },
      onFail: (why) => { leaveSession(false); store.set({ error: why, connecting: null }); setMenuScene(); },
    });
    S.world = world;
    store.set({ net: { mode: kind, code: S.code, slot: -1, status: kind === 'solo' ? 'Solo' : 'Connecting…' } });
  }
  function leaveSession(voluntary) {
    if (!S) return;
    try { S.close(voluntary); } catch { /* already closed */ }
    S = null; cine = null; finalShown = false; lastPhase = -1;
    store.set({ net: null, connecting: null, overlay: null, preround: null, results: null, final: null });
    audio.setHum(null);
    setMenuScene();
  }

  function onMessage(m) {
    if (!S) return;
    if (m.k === 'welcome') { store.set((s) => ({ net: { ...s.net, slot: m.seat }, connecting: null })); return; }
    if (m.k === 'lobby') {
      if (m.phase === 'lobby') {
        eruption = skyUniforms.uEruption.value = worldUniforms.uAsh.value = 0;
        worldUniforms.uLavaGlow.value = 1;
      }
      selectArena(m.arenaId);
      if (m.phase === 'play' && mapDirty) {
        captureMap();
        mapDirty = false;
      }
      if (m.phase === 'lobby') {
        if (S.mode === 'solo' && !S.autoStarted) { S.autoStarted = true; S.send({ k: 'start' }); return; }
        store.set({ lobby: m });
        if (mode !== 'lobby') setLobbyScene();
        const lineup = [...m.teams.A, ...m.teams.B].map((r) => ({ look: r.look, team: r.team, name: r.name }));
        PL.ensure(lineup, lineup.map(() => 0), -1, {});
        lobbyLineup = lineup; lobbyReady = [...m.teams.A, ...m.teams.B].map((r) => r.ready);
      } else if (m.phase === 'final' && m.final) showFinal(m);
      return;
    }
    if (m.k === 'state') onState(m);
  }
  let lobbyLineup = [], lobbyReady = [], lastLineup, lastQuality;

  function onState(m) {
    const T = S.table, M = S.view;
    if (!T || !M) return;
    if (S.newRound) {
      S.newRound = false;
      lastLineup = null;
      mode = 'match'; finalShown = false; cine = null; hud.reset();
      store.set({ screen: 'match', eggCount: M.eggs.length, results: null, final: null, overlay: null });
      input.enabled = true;
      if (!touch && navigator.userActivation?.isActive) canvas.requestPointerLock?.()?.catch(() => {});
      lastPhase = -1;
      R.setDof(false);
    }
    // Roles can change mid-round (Eruption), so keep rigs in sync.
    if (lastLineup !== T.lineup || lastQuality !== R.quality || M.frames.some((f, i) => f.role !== PL.list[i]?.role)) {
      PL.ensure(T.lineup, M.frames.map((f) => f.role), S.me);
      lastLineup = T.lineup;
      lastQuality = R.quality;
    }
    const role = M.frames[S.me]?.role;
    const hudMode = ['stealer', 'protector', 'hunter'][role];
    if (hudMode && hudMode !== store.get().hudMode) store.set({ hudMode });
    handleEvents(M.events, M);
    if (M.phase !== PHASE.PRE && store.get().preround) store.set({ preround: null });
    if (M.phase !== lastPhase) onPhase(M.phase, lastPhase, M);
    lastPhase = M.phase;
    // Round results overlay.
    if (m.phase === 'result' && M.result) store.set({ results: { ...M.result, round: M.round, eggCount: M.eggs.length, suddenDeath: M.suddenDeath, left: M.until / 1000 } });
    else if (store.get().results && m.phase !== 'result') store.set({ results: null });
    lastRoomPhase = m.phase;
  }

  function onPhase(ph, prev, M) {
    const me = M.frames[S.me], team = S.table.lineup[S.me]?.team;
    if (ph === PHASE.PRE) {
      eruption = 0; skyUniforms.uEruption.value = 0; worldUniforms.uLavaGlow.value = 1; worldUniforms.uAsh.value = 0;
      scene.environmentIntensity = .58;
      const p = S.view.frames[S.me];
      cam.snap(p, p.facing);
    }
    if (ph === PHASE.HEIST) {
      const p = S.pred.mv; cam.snap(p, p.facing); cam.pitch = -0.12;
      hud.announce(me.role === ROLE.STEALER ? 'Steal the eggs!' : 'Guard the nest!', M.suddenDeath ? 'Sudden death' : '');
      audio.say(me.role === ROLE.STEALER ? 'Steal the eggs!' : 'Guard the nest!');
      store.set({ preround: null });
    }
    if (ph === PHASE.OVERTIME) { hud.announce('Overtime!', 'An egg is still in play'); audio.say('Overtime!'); }
    if (ph === PHASE.ERUPTION) { startEruption(M); }
    if (ph === PHASE.ESCAPE) {
      cine = null; store.set({ cinematic: false }); R.setDof(false);
      const p = S.pred.mv; cam.snap(p, p.facing);
      hud.announce(me.role === ROLE.STEALER ? 'Escape the caldera!' : 'Hunt them down!', me.role === ROLE.HUNTER ? 'Released in 5 s' : 'Reach the safe zones');
    }
    if (ph === PHASE.END) { store.set({ cinematic: false }); }
    void team;
  }

  // ---------------- Eruption cinematic: 10 s camera cut sequence ----------------
  function startEruption(M) {
    cine = { t0: performance.now(), M };
    store.set({ cinematic: true, preround: null });
    audio.play('eruption'); audio.say('Eruption!');
    hud.announce('ERUPTION!', 'The Protectors become Hunters', 3.5);
    cam.addShake(1.2);
    unlock();
  }
  function updateCinematic(dt) {
    const t = window.__egg?.cineT ?? (performance.now() - cine.t0) / 1000, L = CONFIG.match.eruptionSec;
    eruption = Math.min(1, t / 3);
    skyUniforms.uEruption.value = eruption; worldUniforms.uLavaGlow.value = 1 + eruption * 0.8; worldUniforms.uAsh.value = eruption;
    scene.environmentIntensity = .58 - .23 * eruption;
    let pos, look, focus = 4;
    if (t < 2.6) { // wide: caldera + volcano
      const k = t / 2.6; pos = new THREE.Vector3(48 - k * 6, 26 + k * 4, 42); look = new THREE.Vector3(-60, 30, -110); focus = 60;
      if (Math.random() < 0.3) cam.addShake(0.1);
    } else if (t < 6.2) { // orbit the hunters transforming at the Nest
      const k = (t - 2.6) / 3.6, a = 0.6 + k * 1.4; pos = new THREE.Vector3(Math.sin(a) * 8.5, A.altar.y + 2.2 - k * 0.6, Math.cos(a) * 8.5); look = new THREE.Vector3(0, A.altar.y + 1.1, 0); focus = 8.5;
      if (!cine.burst) { cine.burst = true; S.view.frames.forEach((f, i) => { if (f.role === ROLE.HUNTER) { fxEvent.transform(F, f); audio.play('transform', f); } }); }
    } else if (t < 8.6) { // zone reveal
      const z = S.view.zones[0], site = z ? (z.kind ? A.vaults[z.idx] : A.isles[z.idx]) : A.isles[0];
      const k = (t - 6.2) / 2.4; pos = new THREE.Vector3(site.x * 0.55, 30 - k * 6, site.z * 0.55 + 10); look = new THREE.Vector3(site.x, G, site.z); focus = 30;
      if (!cine.zoneSaid) { cine.zoneSaid = true; hud.announce('Safe zone revealed', 'Green zones heal and protect Stealers'); }
    } else { // swoop back behind the player
      const p = S.pred.mv, k = clamp((t - 8.6) / (L - 8.6)), d = aimDir(cam.yaw, cam.pitch);
      const end = new THREE.Vector3(p.x - d.x * 4.5, p.y + 1.6 - d.y * 4.5, p.z - d.z * 4.5);
      pos = (cine.from ||= camera.position.clone()).clone().lerp(end, k * k * (3 - 2 * k)); look = new THREE.Vector3(p.x, p.y + 1.4, p.z); focus = 5;
    }
    camera.position.lerp(pos, 1 - Math.exp(-dt * 4)); camera.lookAt(look);
    R.setDof(true, look, focus * 0.4);
  }

  // ---------------- events → FX / audio / HUD ----------------
  const nameOf = (i) => esc(S?.table?.lineup[i]?.name ?? '?');
  const teamOf = (i) => S?.table?.lineup[i]?.team;
  const posOf = (i) => { const f = S.view.frames[i]; return f ? { x: f.x, y: f.y, z: f.z } : null; };
  const who = (i) => `<b class="team${teamOf(i)}">${nameOf(i)}</b>`;
  function handleEvents(list, M) {
    const me = S.me, myTeam = teamOf(me);
    for (const e of list) {
      const [type, a, b, c] = e;
      const p = Number.isInteger(a) && M.frames[a] ? posOf(a) : null;
      switch (type) {
        case 'jump': if (a !== me) audio.play('jump', p); break;
        case 'land': if (a !== me) { audio.play('land', p, b > 12); fxEvent.dust(F, p, b > 12 ? 1.4 : 0.8); } break;
        case 'dash': if (a !== me) { audio.play('dash', p); fxEvent.dash(F, p, { x: M.frames[a].vx / 28, z: M.frames[a].vz / 28 }); } break;
        case 'mantle': if (a !== me) audio.play('mantle', p); break;
        case 'fire': if (a !== me) { audio.play(['glue', 'smoke', 'ember', 'smoke'][b] || 'gust', p); if (b === 9) { const f = M.frames[a], d = aimDir(f.yaw, f.pitch); fxEvent.gust(F, { x: f.x, y: f.y + 1.3, z: f.z }, d); } } break;
        case 'impact': {
          const x = b / 10, y = c / 10, z = e[4] / 10;
          if (localImpacts.some((l) => Math.hypot(l.x - x, l.y - y, l.z - z) < 2.5 && performance.now() - l.t < 600)) break;
          impactFx(F, a, x, y, z); audio.play(['splat', 'smokeBurst', 'emberHit', 'tag'][a], { x, y, z });
          break;
        }
        case 'fx': {
          const kind = b === FX.STUCK ? 'glued' : b === FX.BLIND ? 'smoked' : b === FX.ROOT ? 'netted' : '';
          if (kind) hud.killfeed(`${c >= 0 ? who(c) : ''} ${kind} ${who(a)}`, teamOf(a) === myTeam ? 'bad' : 'good');
          if (c === me) { hud.hit(); audio.play('hitmarker'); }
          if (a === me) { cam.addShake(0.35); audio.play(b === FX.STUCK ? 'splat' : 'smokeBurst', p); }
          PL.flash(a);
          break;
        }
        case 'immune': if (a === me || teamOf(a) !== myTeam) { audio.play('immune', p); if (a !== me) hud.immune(); } break;
        case 'gusted': hud.killfeed(`${who(b)} gusted ${who(a)}`); if (b === me) { hud.hit(); audio.play('hitmarker'); } if (a === me) cam.addShake(0.6); break;
        case 'swing': audio.play('whiff', p); break;
        case 'bust': hud.killfeed(`${who(b)} busted ${who(a)}`, teamOf(a) === myTeam ? 'bad' : 'good'); audio.play('tag', p); fxEvent.bust(F, p); if (a === me) { audio.play('busted'); hud.announce('Busted!', 'Respawning at your vault'); cam.addShake(0.5); } if (b === me) { hud.hit(); } break;
        case 'pickup': audio.play('pickup', p); fxEvent.sparkle(F, { x: p.x, y: p.y + 1.2, z: p.z }); if (c === 1) { hud.announce('Egg taken!', nameOf(b)); audio.say('Egg taken!'); } break;
        case 'alarm': audio.play('alarm'); if (myTeam !== teamOf(a)) hud.killfeed(`Nest alarm · ${who(a)} is carrying an egg`, 'warn'); break;
        case 'deposit': audio.play('deposit'); hud.announce('Egg delivered!', `${nameOf(b)} · ${'NESW'[c]} vault`); audio.say('Egg delivered!'); break;
        case 'toss': audio.play('toss', posOf(b)); break;
        case 'catch': audio.play('catch', posOf(b)); break;
        case 'intercept': case 'recover': hud.killfeed(`${who(b)} recovered an egg`, teamOf(b) === myTeam ? 'good' : 'bad'); break;
        case 'flyback': audio.play('flyback'); break;
        case 'overtime': break;
        case 'released': hud.announce('Hunters released!'); audio.say('Hunters released!'); break;
        case 'zoneOpen': audio.play('zone'); if (a > 0) hud.killfeed('A new safe zone is open', 'good'); break;
        case 'zoneWarn': hud.announce('Zone closing!', '10 seconds'); audio.say('Zone closing!'); audio.play('warn'); break;
        case 'extractionWarn': hud.announce('Extraction inbound!', `Skyship to the ${A.isles[a].name} isle`); audio.say('Extraction inbound!'); break;
        case 'extractionArrive': audio.play('horn', { x: A.isles[a].x, y: G + 10, z: A.isles[a].z }); hud.killfeed('The skyship has landed · stand in the beam for 3 s', 'good'); break;
        case 'lavaWarn': hud.announce('Lava rising!', 'Low walkways will flood'); audio.say('Lava rising!'); break;
        case 'lavaRise': cam.addShake(0.8); break;
        case 'geyserWarn': { const g = A.isles[a].geyser; fxEvent.geyserWarn(F, g); audio.play('geyserWarn', g); break; }
        case 'geyser': { const g = A.isles[a].geyser; fxEvent.geyser(F, g); audio.play('geyser', g); if (S.pred.mv && Math.hypot(S.pred.mv.x - g.x, S.pred.mv.z - g.z) < 10) cam.addShake(0.5); break; }
        case 'dmg': {
          if (a === me) {
            cam.addShake(Math.min(0.6, b / 40));
            if (c >= 0) { const s = M.frames[c]; hud.damageFrom(Math.atan2(-(s.x - S.pred.mv.x), -(s.z - S.pred.mv.z))); }
            PL.flash(a);
          }
          if (c === me) { hud.hit(); audio.play('hitmarker'); }
          if (c >= 0 && a !== me) fxEvent.hit(F, p);
          break;
        }
        case 'down': hud.killfeed(`${c !== undefined && b >= 0 ? who(b) : 'The caldera'} downed ${who(a)}`, teamOf(a) === myTeam ? 'bad' : 'good'); audio.play('downed', p); break;
        case 'revive': hud.killfeed(`${who(b)} revived ${who(a)}`, teamOf(a) === myTeam ? 'good' : 'bad'); audio.play('revive'); fxEvent.revive(F, p); break;
        case 'execute': hud.killfeed(`${who(b)} executed ${who(a)}`, teamOf(a) === myTeam ? 'bad' : 'good'); break;
        case 'secure': hud.killfeed(`${who(b)} secured an egg`, teamOf(b) === myTeam ? 'good' : 'bad'); hud.announce('Egg lost!'); audio.say('Egg lost!'); break;
        case 'extract': hud.killfeed(`${who(b)} extracted an egg!`, teamOf(b) === myTeam ? 'good' : 'bad'); hud.announce('Egg extracted!', nameOf(b)); audio.say('Egg extracted!'); audio.play('extract'); break;
        case 'eggLost': if (M.phase === PHASE.ESCAPE) { hud.announce('Egg lost!'); audio.say('Egg lost!'); } break;
        case 'escaped': if (a === me) hud.announce('You escaped!'); break;
        case 'elim': if (a === me) hud.announce('Eliminated', 'Spectating your team'); break;
        case 'lastStand': hud.announce('Last Stand!', nameOf(a)); audio.say('Last stand!'); break;
        case 'lava': { const q = { x: b / 10, y: c / 10, z: e[4] / 10 }; fxEvent.lava(F, q); audio.play('lava', q); hud.killfeed(`${who(a)} fell into the lava`, teamOf(a) === myTeam ? 'bad' : 'good'); if (a === me) cam.addShake(0.6); break; }
        case 'slamStart': audio.play('jump', p); break;
        case 'slam': { const q = { x: b / 10, y: c / 10, z: e[4] / 10 }; fxEvent.slam(F, q); audio.play('slam', q); const d = Math.hypot(q.x - S.pred.mv.x, q.z - S.pred.mv.z); if (d < 12) cam.addShake(1 - d / 12); break; }
        case 'claw': audio.play('claw', p); break;
        case 'reload': audio.play('reload', p); break;
        case 'ping': if (teamOf(a) === myTeam) { pings.push({ x: b / 10, y: c / 10, z: e[4] / 10, until: performance.now() + 4500 }); audio.play('ping'); } break;
        case 'safe': if (a === me) hud.safe(); break;
        case 'roundEnd': audio.play('deposit'); break;
        default: break;
      }
    }
  }

  // ---------------- local prediction of shots (cosmetic) ----------------
  function onPredictStep(ev, cmd) {
    const mv = S.pred.mv, me = S.view.frames[S.me];
    if (ev.jump) audio.play('jump');
    if (ev.land && ev.landVy > 4) { audio.play('land', null, ev.landVy > 12); fxEvent.dust(F, mv, ev.landVy > 12 ? 1.4 : 0.7); cam.land(ev.landVy); }
    if (ev.dash) { audio.play('dash'); fxEvent.dash(F, mv, { x: mv.dashX, z: mv.dashZ }); }
    if (ev.mantle) audio.play('mantle');
    for (const k in localCd) localCd[k] = Math.max(0, localCd[k] - DT);
    if (!me || me.life !== LIFE.ALIVE || ![PHASE.HEIST, PHASE.OVERTIME, PHASE.ESCAPE].includes(S.view.phase)) return;
    const priv = S.private, age = (performance.now() - priv.recvAt) / 1000;
    const ready = (k) => localCd[k] <= 0 && priv.cd[k] - age <= 0.05;
    const fire = cmd.b & BTN.FIRE;
    aiming = !!(cmd.b & (BTN.AIM | BTN.FIRE));
    if (!fire || mv.stagger > 0 || mv.mantleT > 0) return;
    const shooter = { mv, cmd };
    if (me.role === ROLE.STEALER) {
      const w = cmd.w, k = ['glue', 'smoke', 'gust'][w];
      if (!ready(k)) return;
      localCd[k] = CONFIG[k].cooldown;
      const { o, d } = aimFrom(world, shooter, cmd);
      fxEvent.muzzle(F, o, w);
      if (w === 2) { fxEvent.gust(F, o, d); audio.play('gust'); }
      else {
        const sp = w === 0 ? CONFIG.glue.speed : CONFIG.smoke.speed, g = w === 0 ? CONFIG.glue.gravity : CONFIG.smoke.gravity;
        const loft = Math.min(0.25, Math.max(0, (0.5 * g * 18) / (sp * sp))), l = Math.hypot(d.x, d.y + loft, d.z);
        localShot(F, w, o, { x: (d.x / l) * sp, y: ((d.y + loft) / l) * sp, z: (d.z / l) * sp }, g);
        audio.play(w === 0 ? 'glue' : 'smoke');
      }
    } else if (me.role === ROLE.HUNTER) {
      if (!ready('blaster') || priv.ammo <= 0 || priv.reload - age > 0) return;
      localCd.blaster = CONFIG.hunter.blasterInterval;
      const { o, d } = aimFrom(world, shooter, cmd), sp = CONFIG.hunter.blasterSpeed;
      fxEvent.muzzle(F, o, 2); localShot(F, 2, o, { x: d.x * sp, y: d.y * sp, z: d.z * sp }, 0); audio.play('ember');
    }
  }
  const rayCb = (from, nx, ny, nz) => {
    const dx = nx - from.x, dy = ny - from.y, dz = nz - from.z, L = Math.hypot(dx, dy, dz) || 1;
    const h = raycast(world, from.x, from.y, from.z, dx / L, dy / L, dz / L, L);
    if (h) return { x: from.x + (dx / L) * h.t, y: from.y + (dy / L) * h.t, z: from.z + (dz / L) * h.t };
    // Hit any other player capsule (cosmetic).
    for (const [i, f] of (S?.view?.frames || []).entries()) {
      if (i === S.me || teamOf(i) === teamOf(S.me) || f.life !== LIFE.ALIVE) continue;
      const v = lastViews?.[i] || f;
      if (Math.hypot(nx - v.x, nz - v.z) < 0.7 && ny > v.y && ny < v.y + 1.9) return { x: nx, y: ny, z: nz };
    }
    return null;
  };
  let lastViews = null;

  // ---------------- final results + MVP staging ----------------
  function showFinal(m) {
    if (finalShown) return;
    finalShown = true; mode = 'final'; input.enabled = false; unlock(); cine = null;
    const f = m.final, L = m.lineup, M = C.mvp;
    const scoreOf = (s) => s.steal * M.steal + s.extract * M.extract + s.bust * M.bust + s.down * M.down + s.execute * M.execute + s.secure * M.secure + s.revive * M.revive + s.hit * M.hit + s.damage * M.damage;
    const mvps = ['A', 'B'].map((t) => {
      const cands = f.stats.filter((s) => L[s.seat]?.team === t).sort((a, b) => scoreOf(b) - scoreOf(a));
      const s = cands[0]; if (!s) return null;
      const lines = [['Eggs stolen', s.steal], ['Eggs extracted', s.extract], ['Busts', s.bust], ['Downs', s.down], ['Revives', s.revive], ['Hits', s.hit], ['Secures', s.secure]].filter((l) => l[1] > 0).slice(0, 4);
      if (!lines.length) lines.push(['Score', Math.round(scoreOf(s))]);
      return { seat: s.seat, team: t, name: L[s.seat].name, lines, x: 0 };
    }).filter(Boolean);
    finalStage = { mvps, winner: f.winner, lineup: L };
    const rows = f.stats.map((s) => ({ ...s, name: L[s.seat]?.name, team: L[s.seat]?.team, me: s.seat === S?.me }));
    PL.ensure(L.map((l) => ({ look: l.look, team: l.team, name: l.name })), L.map(() => 0), -1, {});
    store.set({ final: { winner: f.winner, score: f.score, mvps, rows }, results: null, screen: 'final', hudMode: 'none', overlay: null, preround: null, cinematic: false });
    R.setDof(true, new THREE.Vector3(0, A.altar.y + 1.1, 2.2), 1.6);
    audio.play('extract');
    audio.say(f.winner ? `${TEAM_NAME[f.winner]} win!` : 'Draw!');
  }
  const C = CONFIG;
  let finalStage = null;

  // ---------------- per-frame ----------------
  const emotes = [];
  function frame(now) {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    if (window.__egg?.freeze) return;      // tools pose and render the scene themselves
    const dt = clamp((now - last) / 1000, 0, 0.1); last = now; time += dt;
    input.gamepad(dt);
    let views = null;
    if (mode === 'menu') views = menuFrame(dt);
    else if (mode === 'lobby') views = lobbyFrame(dt);
    else if (mode === 'final') views = finalFrame(dt);
    else if (mode === 'match' && S?.view) views = matchFrame(dt);
    if (mode !== 'match') camera.updateMatrixWorld();
    if (views) PL.update(views, { world, fx: F, onStep, occluded, realShadows: R.preset.shadow > 0, t: time, dt, me: mode === 'match' ? S?.me : -1, myTeam: mode === 'match' ? teamOf(S?.me) : null, camera, eruption: 1, emotes, phase: S?.view?.phase, menu: mode !== 'match', aiming, noTags: mode !== 'match' || !!cine, hidden: (i) => mode === 'menu' && i >= menuLineup.length });
    fxOpts.layout = A;
    fxOpts.menu = mode === 'menu';
    updateFx(F, mode === 'match' && S?.view ? fxView() : null, dt, fxOpts);
    F.ambient(camera.position, dt, mode === 'match' ? eruption : 0.15);
    F.braziers(W.braziers, dt);
    updateWorld(W, time, mode === 'match' ? S?.view?.lava ?? CONFIG.arena.lava : CONFIG.arena.lava);
    // Shadow camera follows the focus point (snapped to texels to avoid shimmer).
    const focus = mode === 'match' && S?.pred ? S.pred.mv : { x: 0, y: G, z: 0 };
    const texel = CONFIG.graphics.shadowSpan / (R.preset.shadow || 1024);
    const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
    sun.target.position.set(fx, G, fz); sun.position.set(fx + sunDir.x * 120, G + sunDir.y * 120, fz + sunDir.z * 120);
    audio.listen(camera);
    R.render(dt, time);
  }
  // Line of sight from the camera to a character's chest (for through-wall outlines).
  function occluded(v) {
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    const dx = v.x - cx, dy = v.y + 1.1 - cy, dz = v.z - cz, L = Math.hypot(dx, dy, dz);
    if (L < 1) return false;
    return !!raycast(world, cx, cy, cz, dx / L, dy / L, dz / L, L - 0.5);
  }
  // Footsteps: own player always, others within earshot; wood on rope-bridge planks.
  function onStep(i, v, speed) {
    if (mode !== 'match' && mode !== 'menu') return;
    if (i !== S?.me && camera.position.distanceTo(new THREE.Vector3(v.x, v.y, v.z)) > 24) return;
    const s = groundSolid(world, v.x, v.z, v.y + 0.05);
    audio.play('step', i === S?.me ? null : { x: v.x, y: v.y, z: v.z }, s?.kind === 'planks' || s?.kind === 'crate' ? 'wood' : 'stone');
    void speed;
  }
  let nextBeat = 0;
  const fxOpts = {
    canvas, camPos: camera.position,
    me: -1, localShots: true, raycast: rayCb,
    eggAnchor: (seat) => PL.eggAnchor(seat),
    onLocalImpact: (L) => { localImpacts.push({ x: L.mesh.position.x, y: L.mesh.position.y, z: L.mesh.position.z, t: performance.now() }); while (localImpacts.length > 12) localImpacts.shift(); audio.play(['splat', 'smokeBurst', 'emberHit'][L.type], L.mesh.position); },
  };
  function fxView() {
    fxOpts.me = S.me;
    fxOpts.projectileAge = clamp((S.tickEst - S.view.tick) * DT, 0, CONFIG.net.snapshotEvery * DT);
    return S.view;
  }

  function menuFrame(dt) {
    // Close hero shot: the camera drifts on a slow arc, hero framed on the right third.
    const hero = new THREE.Vector3(0.5, A.altar.y, 1.6), a = .41 + Math.sin(time * .07) * .13, r = (camera.aspect < .95 ? 3.45 : 2.69) + Math.sin(time * .11) * .075;
    camera.position.set(hero.x + Math.sin(a) * r, hero.y + 1.24 + Math.sin(time * 0.3) * 0.05, hero.z + Math.cos(a) * r);
    const side = new THREE.Vector3(-Math.cos(a), 0, Math.sin(a));
    const offset = camera.aspect < .95 ? .04 : Math.min(1.1, camera.aspect * .48);
    camera.lookAt(hero.x + side.x * offset, hero.y + (camera.aspect < .95 ? .93 : 1.27), hero.z + side.z * offset);
    if (camera.fov !== 42) { camera.fov = 42; camera.updateProjectionMatrix(); }
    const spots = [[0.5, 1.6, 0.3], [-2.45, -.3, .8], [1.4, -2.1, -.6], [-.7, -2.4, 2.6]];
    return menuLineup.map((l, i) => ({ x: spots[i][0], y: A.altar.y, z: spots[i][1], facing: Math.atan2(camera.position.x - spots[i][0], camera.position.z - spots[i][1]) * 0.6 + spots[i][2] * 0.4, vx: 0, vz: 0, vy: 0, grounded: true, life: 0, role: i % 2, weapon: 0, act: 0, egg: i === 0 ? 0 : -1, yaw: 0, pitch: 0, flags: 1 }));
  }
  function lobbyFrame() {
    if (camera.fov !== 48) { camera.fov = 48; camera.updateProjectionMatrix(); }
    camera.position.set(0, A.altar.y + 1.75, 7.4 + Math.sin(time * 0.2) * 0.15); camera.lookAt(0, A.altar.y + 1.55, 0);
    const nA = lobbyLineup.filter((l) => l.team === 'A').length;
    return lobbyLineup.map((l, i) => {
      const k = l.team === 'A' ? i : i - nA, x = l.team === 'A' ? -0.75 - k * 0.82 : 0.75 + k * 0.82;
      emotes[i] = lobbyReady[i] ? (Math.floor(time / 4 + i) % 3 === 0 ? 'win' : null) : null;
      return { x, y: A.altar.y, z: 0.9 - k * 0.35, facing: Math.atan2(-x * 0.12, 1), vx: 0, vz: 0, vy: 0, grounded: true, life: 0, role: 0, weapon: 0, act: 0, egg: -1, yaw: 0, pitch: 0, flags: 1 };
    });
  }
  function finalFrame() {
    const st = finalStage; if (!st) return null;
    if (camera.fov !== 50) { camera.fov = 50; camera.updateProjectionMatrix(); }
    camera.position.set(0, A.altar.y + 1.55, 6.4); camera.lookAt(0, A.altar.y + 1.25, 0.8);
    const mv = new Set(st.mvps.map((m) => m.seat));
    const pos = [];
    let k = 0;
    st.lineup.forEach((l, i) => {
      const isMvp = mv.has(i), x = isMvp ? (l.team === 'A' ? -1.25 : 1.25) : ((k++ - (st.lineup.length - mv.size - 1) / 2) * 1.15);
      const z = isMvp ? 2.2 : -0.9;
      emotes[i] = st.winner === l.team ? 'win' : st.winner ? 'lose' : null;
      pos.push({ x, y: A.altar.y, z, facing: 0, vx: 0, vz: 0, vy: 0, grounded: true, life: 0, role: 0, weapon: 0, act: 0, egg: -1, yaw: 0, pitch: 0, flags: 1 });
    });
    // Place MVP cards under their characters.
    const cards = st.mvps.map((m) => { const p = pos[m.seat], v = new THREE.Vector3(p.x + (p.x < 0 ? -0.9 : 0.9), p.y, p.z).project(camera); return (v.x * 0.5 + 0.5) * innerWidth; });
    if (cards.some((x, i) => Math.abs(x - st.mvps[i].x) > 2)) { st.mvps.forEach((m, i) => { m.x = cards[i]; }); store.set((s) => ({ final: s.final ? { ...s.final, mvps: st.mvps.map((m) => ({ ...m })) } : null })); }
    return pos;
  }

  function matchFrame(dt) {
    const M = S.view, me = S.me, f = M.frames[me];
    if (!f) return null;
    // Own prediction at a fixed 60 Hz; remote players interpolated 100 ms back.
    const controlling = !store.get().overlay && !cine;
    input.enabled = controlling;
    predict(S, dt, (c) => input.sample(c), onPredictStep);
    const views = interpolate(S, dt) || M.frames;
    lastViews = views;
    const self = selfRender(S), pmv = S.pred.mv;
    views[me] = { ...f, x: self.x, y: self.y, z: self.z, facing: self.facing, vx: pmv.vx, vy: pmv.vy, vz: pmv.vz, grounded: pmv.grounded, sprint: pmv.sprinting, dash: pmv.dashT > 0, mantle: pmv.mantleT > 0, mantleProgress: 1 - pmv.mantleT / (pmv.mantleLen || 1), ground: pmv.ground, yaw: cam.yaw, pitch: cam.pitch, weapon: f.role === ROLE.STEALER ? input.weapon : f.weapon };
    // Status overlays → post shader.
    const st = R.status.uniforms, priv = S.private;
    const P2 = M.phase === PHASE.ESCAPE, stealer = f.role === ROLE.STEALER;
    const lerpU = (k, v, s = 6) => { const u = st.get(k); u.value += (v - u.value) * Math.min(1, dt * s); };
    lerpU('uStuck', priv?.fx[FX.STUCK] > 0 ? 1 : 0, 8);
    lerpU('uBlind', priv?.fx[FX.BLIND] > 0 ? 1 : 0, 4);
    lerpU('uLowHp', P2 && stealer && f.life === LIFE.ALIVE && f.hp < 35 ? 1 - f.hp / 35 : 0, 3);
    lerpU('uDowned', f.life === LIFE.DOWNED ? 1 : 0, 3);
    lerpU('uRed', P2 && stealer && f.life === LIFE.ALIVE && !f.zone ? 1 : 0, 3);
    lerpU('uGreen', P2 && stealer && f.zone ? 1 : 0, 3);
    lerpU('uEruption', M.phase >= PHASE.ERUPTION && M.phase !== PHASE.END ? 1 : eruption, 1);
    st.get('uCB').value = prefs.colorblind ? 1 : 0; colorblind.value = prefs.colorblind ? 1 : 0;
    st.get('uLava').value = M.lava;
    // Camera: cinematic, spectating, pre-round overview or shoulder.
    const dead = f.life === LIFE.RESPAWNING || f.life === LIFE.ELIMINATED || f.life === LIFE.ESCAPED;
    if (cine) updateCinematic(dt);
    else if (S.phase === 'result') {
      const t = time * 0.05;
      camera.position.lerp(new THREE.Vector3(Math.sin(t) * 24, 16, Math.cos(t) * 24), 1 - Math.exp(-dt * 1.5)); camera.lookAt(0, A.altar.y, 0);
    } else if (M.phase === PHASE.PRE) {
      const t = time * 0.08;
      camera.position.lerp(new THREE.Vector3(Math.sin(t) * 62, 58, Math.cos(t) * 62), 1 - Math.exp(-dt * 2)); camera.lookAt(0, 0, 0);
      if (camera.fov !== 55) { camera.fov = 55; camera.updateProjectionMatrix(); }
      updatePreround(M, f);
    } else if (dead && (f.life !== LIFE.RESPAWNING || f.timer > 0)) {
      // Spectate a living teammate (or watch the respawn point).
      if (f.life !== LIFE.RESPAWNING) {
        if (spectateSeat < 0 || views[spectateSeat]?.life > LIFE.DOWNED || teamOf(spectateSeat) !== teamOf(me)) spectateSeat = views.findIndex((v, i) => i !== me && teamOf(i) === teamOf(me) && v.life <= LIFE.DOWNED);
        const v = views[spectateSeat] || views[me];
        cam.update(dt, v, false, false);
      } else cam.update(dt, self, false, false);
    } else {
      if (camera.fov === 55) { camera.fov = CONFIG.camera.fov; camera.updateProjectionMatrix(); }
      const moving = Math.hypot(pmv.vx, pmv.vz) > 0.5 ? Math.atan2(-pmv.vx, -pmv.vz) : undefined;
      cam.update(dt, self, pmv.sprinting && Math.hypot(pmv.vx, pmv.vz) > 5, aiming && !!(lastFireB & BTN.AIM), moving);
      if (pmv.sprinting && Math.hypot(pmv.vx, pmv.vz) > 6 && Math.random() < dt * 20 * R.preset.particles) {
        // Sprint speed lines near the camera.
        const d = aimDir(cam.yaw, 0), r = (Math.random() - 0.5) * 3;
        F.add.spawn(camera.position.x + d.x * 3 + d.z * r, camera.position.y - 0.5 + Math.random(), camera.position.z + d.z * 3 - d.x * r, -d.x * 14, 0, -d.z * 14, 0.18, 0.05, 1.4, 1.4, 1.5, 0.4, { drag: 0 });
      }
    }
    lastFireB = input.sample({}, false).b;
    // Hunter heat shimmer particles.
    views.forEach((v, i) => { if (v.role === ROLE.HUNTER && v.life === LIFE.ALIVE) fxEvent.heat(F, v, dt); });
    // Extraction hum + music.
    const X = M.extraction;
    audio.setHum(P2 && X && M.t >= X.at ? { x: A.isles[X.isle].x, y: G + 2, z: A.isles[X.isle].z } : null);
    const left = M.len - M.t;
    audio.updateMusic(M.phase === PHASE.HEIST || M.phase === PHASE.OVERTIME || M.phase === PHASE.ESCAPE, P2 || M.phase === PHASE.OVERTIME ? 1 : 0, (M.phase === PHASE.HEIST || P2) && left < 30);
    // Low HP heartbeat (06 §4).
    if (P2 && stealer && f.life === LIFE.ALIVE && f.hp < 35 && time > nextBeat) { audio.play('heartbeat'); nextBeat = time + 0.55 + f.hp / 60; }
    // Pings expire.
    for (let i = pings.length - 1; i >= 0; i--) if (performance.now() > pings[i].until) pings.splice(i, 1);
    // HUD.
    camera.updateMatrixWorld();
    const project = (x, y, z) => { const v = new THREE.Vector3(x, y, z).project(camera); return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight, on: v.z < 1 }; };
    const age = priv ? (performance.now() - priv.recvAt) / 1000 : 0;
    const cd = priv ? Object.fromEntries(Object.entries(priv.cd).map(([k, v]) => [k, Math.max(0, v - age, localCd[k] || 0)])) : null;
    hud.update({
      M, me, priv, cd, self, selfMv: pmv, camYaw: cam.yaw, project, frames: views, weapon: input.weapon, pings,
      teams: S.table.lineup.map((l) => l.team), names: S.table.lineup.map((l) => l.name), myTeam: teamOf(me),
      fps: R.fps, scale: R.scale, latency: S.latency, mode: S.mode, showFps: prefs.fps, scoreboard: store.get().scoreboard,
      spectating: spectateSeat >= 0 ? S.table.lineup[spectateSeat]?.name : '',
    });
    emotes.length = 0;
    if (cine) views.forEach((v, i) => { if (v.role === ROLE.HUNTER) emotes[i] = (performance.now() - cine.t0) / 1000 < 6.4 ? 'transform' : null; });
    if (M.phase === PHASE.END && M.result) views.forEach((v, i) => { emotes[i] = teamOf(i) === M.result.stealerTeam ? (M.result.points > 0 ? 'win' : 'lose') : (M.result.points > 0 ? 'lose' : 'win'); });
    return views;
  }

  function updatePreround(M, f) {
    const me = S.me, team = teamOf(me);
    const counts = [0, 0, 0, 0];
    let myVault = 0;
    M.frames.forEach((p, i) => {
      if (p.role !== ROLE.STEALER) return;
      let best = 0, bd = 1e9; A.vaults.forEach((v, k) => { const d = Math.hypot(p.x - v.x, p.z - v.z); if (d < bd) { bd = d; best = k; } });
      counts[best]++; if (i === me) myVault = best;
    });
    const pr = { role: f.role, team, round: M.round, suddenDeath: M.suddenDeath, left: M.len - M.t, vault: myVault, counts };
    const old = store.get().preround;
    if (!old || Math.ceil(old.left) !== Math.ceil(pr.left) || old.vault !== pr.vault || old.counts.join() !== counts.join()) {
      if (old && Math.ceil(old.left) !== Math.ceil(pr.left) && pr.left < 4) audio.play('count');
      store.set({ preround: pr });
    }
  }

  // ---------------- boot ----------------
  const onResize = () => R.resize();
  addEventListener('resize', onResize);
  store.set({ loading: 'Lighting the lava…' });
  document.fonts?.ready.then(() => {
    if (disposed) return;
    setMenuScene();
    R.warmup(F.warmup);
    // Invite links open the join dialog with the code filled in.
    const m = location.hash.match(/^#room=([A-HJ-NP-Z2-9]{6})$/i);
    if (m) store.set({ connecting: { create: false, info: '', busy: false, code: m[1].toUpperCase() } });
    raf = requestAnimationFrame(frame);
  });
  addEventListener('pointerdown', () => audio.unlock(), { once: true });
  window.__egg = { R, S: () => S, store, actions, input, cam, anim: { pose, createRagdoll }, get arena() { return A; }, F, fxEvent, aimDir };

  return () => {
    disposed = true; cancelAnimationFrame(raf);
    removeEventListener('resize', onResize); removeEventListener('keydown', onEsc);
    input.dispose(); audio.dispose();
    if (S) try { S.close(false); } catch { /* ignore */ }
    W.dispose(); envRT.dispose(); R.composer?.dispose(); R.renderer.dispose();
  };
  void mix; void wrap; void muzzle; void selfPlayer; void EGG; void TEAM_COLORS;
}
