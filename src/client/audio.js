import { Vector3 } from 'three';
// Procedural WebAudio: spatial SFX, ambience, adaptive music and a spoken announcer.
// Every sound is synthesised at runtime, so there are no audio files to license.

export function createAudio(getPrefs) {
  const A = { ctx: null, ready: false, music: null, intensity: 0, stinger: false, hum: null, nextBeat: 0, beat: 0 };
  let master, sfxBus, musicBus, ambBus, noise, comp;
  A.unlock = () => {
    try {
      if (!A.ctx) {
        A.ctx = new (window.AudioContext || window.webkitAudioContext)();
        comp = A.ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4; comp.connect(A.ctx.destination);
        master = A.ctx.createGain(); master.connect(comp);
        sfxBus = A.ctx.createGain(); sfxBus.connect(master);
        musicBus = A.ctx.createGain(); musicBus.connect(master);
        ambBus = A.ctx.createGain(); ambBus.connect(master);
        const len = A.ctx.sampleRate * 2, buf = A.ctx.createBuffer(1, len, A.ctx.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        noise = buf;
        startAmbience();
        A.ready = true;
        A.setVolumes();
      }
      if (A.ctx.state === 'suspended') A.ctx.resume();
    } catch { /* audio unavailable */ }
  };
  A.setVolumes = () => {
    if (!A.ctx) return;
    const p = getPrefs();
    master.gain.value = p.sound ? p.master / 100 : 0;
    sfxBus.gain.value = p.fx / 100; musicBus.gain.value = p.music / 100; ambBus.gain.value = (p.fx / 100) * 0.8;
  };
  // Listener follows the camera.
  A.listen = (cam) => {
    if (!A.ready) return;
    const L = A.ctx.listener, f = cam.getWorldDirection(tmpV);
    if (L.positionX) { L.positionX.value = cam.position.x; L.positionY.value = cam.position.y; L.positionZ.value = cam.position.z; L.forwardX.value = f.x; L.forwardY.value = f.y; L.forwardZ.value = f.z; L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0; }
    else { L.setPosition(cam.position.x, cam.position.y, cam.position.z); L.setOrientation(f.x, f.y, f.z, 0, 1, 0); }
  };
  const tmpV = new Vector3();
  function out(pos, bus = sfxBus) {
    if (!pos) return bus;
    const p = A.ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 3; p.maxDistance = 80; p.rolloffFactor = 1.2;
    if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; } else p.setPosition(pos.x, pos.y, pos.z);
    p.connect(bus);
    return p;
  }
  function env(g, t, a, peak, d) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
  function tone(freq, to, dur, vol, type = 'sine', pos = null, delay = 0, bus) {
    const t = A.ctx.currentTime + delay, o = A.ctx.createOscillator(), g = A.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    env(g, t, 0.006, vol, dur); o.connect(g); g.connect(out(pos, bus)); o.start(t); o.stop(t + dur + 0.05);
  }
  function hiss(dur, vol, f0, f1, q = 1, pos = null, type = 'bandpass', delay = 0, bus) {
    const t = A.ctx.currentTime + delay, s = A.ctx.createBufferSource(), f = A.ctx.createBiquadFilter(), g = A.ctx.createGain();
    s.buffer = noise; s.loop = true; s.playbackRate.value = 0.8 + Math.random() * 0.4;
    f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    env(g, t, Math.min(0.02, dur * 0.2), vol, dur); s.connect(f); f.connect(g); g.connect(out(pos, bus));
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  const chord = (notes, dur, vol, type = 'sine', step = 0.07, pos) => notes.forEach((n, i) => tone(n, n * 1.002, dur, vol, type, pos, i * step));

  const SFX = {
    step: (p, surface = 'stone') => surface === 'wood' ? (hiss(0.08, 0.12, 700, 300, 3, p), tone(140, 90, 0.08, 0.05, 'triangle', p)) : hiss(0.06, 0.1, 1800, 600, 1.2, p),
    jump: (p) => hiss(0.18, 0.08, 500, 1400, 0.8, p),
    land: (p, heavy) => { tone(heavy ? 95 : 130, 40, heavy ? 0.25 : 0.12, heavy ? 0.35 : 0.18, 'sine', p); hiss(0.12, heavy ? 0.2 : 0.1, 900, 200, 0.8, p, 'lowpass'); },
    dash: (p) => hiss(0.22, 0.22, 300, 2600, 0.7, p),
    mantle: (p) => { tone(260, 180, 0.16, 0.07, 'sawtooth', p); hiss(0.1, 0.06, 700, 400, 2, p); },
    glue: (p) => { tone(220, 70, 0.18, 0.3, 'sine', p); hiss(0.2, 0.12, 400, 150, 4, p, 'lowpass'); },
    splat: (p) => { hiss(0.25, 0.3, 900, 120, 1, p, 'lowpass'); tone(160, 60, 0.2, 0.2, 'sine', p); },
    smoke: (p) => { tone(320, 90, 0.12, 0.3, 'square', p); },
    smokeBurst: (p) => { tone(180, 50, 0.1, 0.25, 'sine', p); hiss(1.6, 0.25, 4000, 2500, 0.6, p, 'highpass'); },
    gust: (p) => { hiss(0.5, 0.45, 2200, 180, 0.6, p, 'lowpass'); tone(90, 40, 0.35, 0.3, 'sine', p); },
    ember: (p) => { hiss(0.3, 0.25, 1200, 400, 1.5, p); tone(120, 50, 0.25, 0.2, 'sawtooth', p); },
    emberHit: (p) => { hiss(0.35, 0.3, 1500, 200, 0.8, p, 'lowpass'); tone(80, 35, 0.3, 0.3, 'sine', p); },
    slam: (p) => { tone(70, 25, 0.7, 0.7, 'sine', p); hiss(0.6, 0.5, 600, 60, 0.6, p, 'lowpass'); },
    hitmarker: () => tone(2100, 1900, 0.05, 0.16, 'sine'),
    tag: (p) => { hiss(0.09, 0.4, 1600, 500, 1.4, p); tone(170, 90, 0.1, 0.3, 'square', p); },
    whiff: (p) => hiss(0.18, 0.12, 900, 2400, 1, p),
    busted: () => chord([784, 659, 523, 392], 0.22, 0.13, 'triangle', 0.09),
    downed: (p) => { tone(110, 40, 0.5, 0.45, 'sine', p); hiss(0.3, 0.2, 400, 80, 1, p, 'lowpass'); },
    revive: () => chord([523, 659, 784, 1046], 0.5, 0.11, 'sine', 0.08),
    immune: (p) => { tone(2400, 2380, 0.4, 0.12, 'sine', p); tone(3600, 3590, 0.3, 0.05, 'sine', p); },
    pickup: (p) => chord([660, 880, 1320], 0.35, 0.12, 'sine', 0.05, p),
    alarm: () => { for (let i = 0; i < 3; i++) { tone(880, 880, 0.22, 0.12, 'sawtooth', null, i * 0.5); tone(660, 660, 0.22, 0.12, 'sawtooth', null, i * 0.5 + 0.25); } },
    deposit: () => { chord([392, 523, 659, 784], 0.9, 0.12, 'triangle', 0.05); hiss(0.8, 0.05, 6000, 9000, 1, null, 'highpass'); },
    horn: (p) => { chord([98, 147, 196], 1.6, 0.25, 'sawtooth', 0.02, p); },
    geyserWarn: (p) => { for (let i = 0; i < 6; i++) tone(90 + Math.random() * 60, 60, 0.12, 0.12, 'sine', p, i * 0.2); },
    geyser: (p) => { hiss(1.5, 0.5, 300, 2500, 0.5, p); tone(60, 30, 1.2, 0.5, 'sine', p); },
    lava: (p) => { hiss(1.2, 0.4, 5000, 900, 0.6, p, 'highpass'); tone(100, 40, 0.4, 0.3, 'sine', p); },
    eruption: () => { hiss(5, 0.8, 200, 60, 0.4, null, 'lowpass'); tone(45, 25, 5, 0.6, 'sine'); hiss(4, 0.25, 3000, 600, 0.5, null, 'bandpass', 0.4); },
    transform: (p) => { hiss(1.2, 0.3, 200, 3000, 1, p); tone(55, 110, 1.2, 0.3, 'sawtooth', p); },
    toss: (p) => hiss(0.25, 0.12, 600, 1800, 1, p),
    catch: (p) => chord([880, 1175], 0.2, 0.1, 'sine', 0.04, p),
    flyback: () => chord([1046, 784, 523], 0.3, 0.08, 'sine', 0.08),
    extract: () => { chord([523, 659, 784, 1046, 1318], 1.2, 0.12, 'sine', 0.06); },
    zone: () => chord([330, 494, 659], 0.8, 0.08, 'sine', 0.1),
    warn: () => { tone(440, 440, 0.15, 0.1, 'square'); tone(440, 440, 0.15, 0.1, 'square', null, 0.25); },
    ui: () => tone(900, 1200, 0.05, 0.06, 'sine'),
    uiBack: () => tone(700, 500, 0.06, 0.05, 'sine'),
    count: () => tone(520, 520, 0.12, 0.1, 'sine'),
    reload: (p) => { hiss(0.05, 0.2, 3000, 2000, 2, p); hiss(0.05, 0.2, 2500, 1800, 2, p, 'bandpass', 0.3); },
    claw: (p) => { hiss(0.12, 0.3, 2500, 700, 1.2, p); },
    ping: () => tone(1320, 1320, 0.12, 0.08, 'sine'),
    heartbeat: () => { tone(62, 40, 0.14, 0.4, 'sine'); tone(58, 38, 0.12, 0.28, 'sine', null, 0.22); },
  };
  A.play = (name, pos, arg) => { if (!A.ready || !SFX[name]) return; try { SFX[name](pos, arg); } catch { /* ignore */ } };

  // ---- ambience: lava bubbling, wind, distant rumbles ----
  function startAmbience() {
    const loop = (type, f, q, vol) => {
      const s = A.ctx.createBufferSource(), fl = A.ctx.createBiquadFilter(), g = A.ctx.createGain();
      s.buffer = noise; s.loop = true; fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.value = vol;
      s.connect(fl); fl.connect(g); g.connect(ambBus); s.start();
      return { g, fl };
    };
    A.wind = loop('bandpass', 420, 0.4, 0.05);
    A.rumble = loop('lowpass', 80, 0.7, 0.12);
    A.bubbles = setInterval(() => {
      if (!A.ready || A.ctx.state !== 'running') return;
      for (let i = 0; i < 2; i++) tone(70 + Math.random() * 90, 40, 0.1 + Math.random() * 0.15, 0.04 + Math.random() * 0.04, 'sine', null, Math.random() * 0.4, ambBus);
      if (Math.random() < 0.08) { tone(38, 25, 2.5, 0.2, 'sine', null, 0, ambBus); }
      A.wind.fl.frequency.value = 300 + Math.random() * 300;
    }, 450);
  }

  // ---- adaptive music: tense loop → drums after the Eruption → stinger at 30 s ----
  const scale = [0, 3, 5, 7, 10, 12];
  A.updateMusic = (on, intensity, last30) => {
    if (!A.ready || !on) return;
    const t = A.ctx.currentTime;
    if (t < A.nextBeat - 0.05) return;
    const tempo = intensity > 0.5 ? 0.25 : 0.42, b = A.beat++;
    const root = 55 * 2 ** ((b % 64 < 32 ? 0 : -2) / 12);
    if (b % 8 === 0) tone(root, root, tempo * 8, 0.16, 'sawtooth', null, 0, musicBus);
    if (b % 4 === 2) { const n = root * 4 * 2 ** (scale[(b * 7) % scale.length] / 12); tone(n, n, tempo * 1.6, 0.045, 'triangle', null, 0, musicBus); }
    if (intensity > 0.5) {
      if (b % 4 === 0) { tone(70, 35, 0.18, 0.4, 'sine', null, 0, musicBus); }
      if (b % 4 === 2) hiss(0.12, 0.16, 1800, 900, 0.8, null, 'bandpass', 0, musicBus);
      if (b % 2 === 1) hiss(0.04, 0.05, 8000, 7000, 1, null, 'highpass', 0, musicBus);
    } else if (b % 8 === 4) tone(root * 2, root * 2, 0.3, 0.06, 'sine', null, 0, musicBus);
    if (last30 && !A.stinger) { A.stinger = true; chord([220, 261, 330, 440], 1.5, 0.12, 'sawtooth', 0.05); }
    if (!last30) A.stinger = false;
    A.nextBeat = Math.max(t, A.nextBeat) + tempo;
  };
  // Extraction beam hum (looping, positional).
  A.setHum = (pos) => {
    if (!A.ready) return;
    if (pos && !A.hum) {
      const o = A.ctx.createOscillator(), o2 = A.ctx.createOscillator(), g = A.ctx.createGain(), lfo = A.ctx.createOscillator(), lg = A.ctx.createGain();
      o.type = 'sawtooth'; o.frequency.value = 73; o2.type = 'sine'; o2.frequency.value = 146.5; g.gain.value = 0.06;
      lfo.frequency.value = 3; lg.gain.value = 0.03; lfo.connect(lg); lg.connect(g.gain);
      const p = out(pos); o.connect(g); o2.connect(g); g.connect(p); o.start(); o2.start(); lfo.start();
      A.hum = { stop: () => { o.stop(); o2.stop(); lfo.stop(); } };
    } else if (!pos && A.hum) { A.hum.stop(); A.hum = null; }
  };

  // ---- announcer: text + voice (Web Speech) ----
  let voice = null;
  const pickVoice = () => { const v = speechSynthesis.getVoices(); voice = v.find((x) => /en-GB|en_GB/.test(x.lang) && /male|daniel|george/i.test(x.name)) || v.find((x) => x.lang?.startsWith('en')) || null; };
  try { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; } catch { /* no speech */ }
  A.say = (text) => {
    const p = getPrefs();
    if (!p.voice || !p.sound || !('speechSynthesis' in window)) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      if (voice) u.voice = voice;
      u.rate = 1.05; u.pitch = 0.62; u.volume = Math.min(1, (p.master / 100) * (p.voiceVol ?? 90) / 100);
      speechSynthesis.speak(u);
    } catch { /* ignore */ }
  };
  A.dispose = () => { clearInterval(A.bubbles); try { A.ctx?.close(); } catch { /* ignore */ } };
  return A;
}
