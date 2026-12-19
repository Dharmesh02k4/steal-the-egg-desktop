// All gameplay tuning in one place (05-tech §6). Units: meters, seconds, m/s, HP.
// The same object is imported by the host's room worker (authority), the client
// (prediction, HUD) and the tests, so a change here changes every side at once.
//
// Rules that 01-core-gameplay.md would normally define (it was not provided) are
// marked "derived" and kept here so they can be tuned without code changes.

export const CONFIG = {
  match: {
    rounds: 2,
    heistSec: 150,
    overtimeMaxSec: 15,
    eruptionSec: 10,
    escapeSec: 180,
    preRoundSec: 8, // role + vault pick
    roundResultSec: 8,
    suddenDeath: true, // derived: tie after 2 rounds → one short Heist each side
    suddenDeathHeistSec: 60,
    teamSize: 4,
  },
  score: { stolen: 1, extracted: 2 }, // derived
  mvp: { steal: 3, extract: 5, bust: 2, down: 2, execute: 1, secure: 2, revive: 2, hit: 1, damage: 0.02 },

  egg: {
    pickupSec: 1.2, dropPickupSec: 0.6, secureSec: 2, extractSec: 3, tossRange: 14,
    interactRange: 1.6, catchRange: 1.3, flyBackSec: 1.2, tossApexMin: 1.2,
    alarmRevealSec: 3, // Nest Alarm: carrier outlined through walls
  },
  stealer: { hp: 100, bustRespawnSec: 5, carrySpeedMul: 0.9, carryJumpMul: 0.85, spawnProtectSec: 2 },
  protector: {
    tagRange: 2.2, tagCooldown: 0.8, tagWindup: 0.15, tagArcDeg: 120, lavaRespawnSec: 3, spawnProtectSec: 2,
    snareNet: { enabled: false, range: 15, speed: 30, rootSec: 1.5, cooldown: 14, immunitySec: 3 },
  },
  hunter: {
    blasterDmg: 18, blasterMag: 8, blasterInterval: 0.4, blasterReload: 1.6, blasterSpeed: 45, blasterSplash: 1.0,
    slamDmg: 30, slamCd: 12, slamRadius: 4, slamLeapVy: 9, slamDiveVy: -24, slamKnockback: 5,
    clawDmg: 25, clawCd: 0.8, clawRange: 2.2,
    executeSec: 2,
    lavaRespawnSec: 6, graceSec: 5,
  },

  glue: {
    stuckSecP1: 10, stuckSecP2: 6, cooldown: 15, immunitySec: 5, stuckTagRange: 1.2,
    speed: 28, gravity: 9.8, splash: 1.2, puddleRadius: 1, puddleSec: 5, slowMul: 0.6, slowLinger: 0.5,
  },
  smoke: { blindSecP1: 5, blindSecP2: 4, cloudRadius: 5, cloudSec: 7, cooldown: 18, speed: 35, gravity: 6, immunitySec: 3 },
  gust: { range: 6, coneDeg: 40, knockback: 6, knockUp: 2, staggerSec: 0.5, cooldown: 9 },
  projectile: { maxLife: 3, hitRadius: 0.35, muzzleUp: 1.35, muzzleRight: 0.35, aimDist: 40 },

  // Phase 2 zones (derived schedule, seconds after the Escape starts).
  zones: {
    healPerSec: 20,
    radius: 7,
    warnSec: 10,
    schedule: [
      { opensAt: 0, closesAt: 50, site: 'isle' },
      { opensAt: 40, closesAt: 95, site: 'isle' },
      { opensAt: 85, closesAt: 140, site: 'vault' },
      { opensAt: 130, closesAt: 180, site: 'nearExtraction' },
    ],
  },
  extraction: { arriveAt: 90, warnSec: 10, radius: 3.5 },
  lavaRise: { at: 135, warnSec: 10, rise: 1.5, riseSec: 6, dps: 15 },
  geyser: { period: 20, radius: 2, damage: 40, launchVy: 13, telegraph: 1.5 },
  down: { bleedOutSec: 15, reviveSec: 3, reviveSecInZone: 1.5, reviveHp: 40, reviveRange: 1.8, crawlSpeed: 1.1 },

  move: {
    walk: 4.5, sprint: 7.5, accel: 60, decel: 50, airControl: 0.35, knockAirControl: 0.15,
    turnRate: 720, // deg/s, character mesh
    jumpHeight: 1.4, apexTime: 0.35, fallMul: 1.6, apexHangMul: 0.6, apexHangVy: 1.5, jumpCut: 0.5, maxFall: 25,
    coyote: 0.12, buffer: 0.12,
    dashDist: 5, dashTime: 0.18, dashCd: 3, dashCarryMul: 1.5,
    mantleMin: 0.6, mantleAirMin: 0.15, mantleMax: 1.3, mantleSec: 0.35, mantleMinVy: -3, mantleReach: 0.45,
    radius: 0.4, height: 1.8, stepHeight: 0.35, snapDown: 0.3, slopeLimitDeg: 45,
    stamina: 100, sprintDrain: 18, staminaRegen: 30, regenDelay: 0.8, sprintRestart: 20,
    maxSubstep: 0.18,
  },

  camera: {
    distance: 4.5, shoulder: 0.6, height: 1.55, fov: 70, sprintFov: 78, fovEase: 0.25,
    followLerp: 15, landDip: 0.08, hardLandVy: 9, pitchMin: -1.2, pitchMax: 1.1, collisionPad: 0.25,
    mobileFollow: 2.2,
  },

  arena: {
    lava: 0, ground: 5, // lava sea surface and island walk level (m)
    killDepth: 0.6, // feet this far below the lava surface = lava death
    nest: { r: 18, tier2R: 11, tier2: 1.0, altarR: 4.5, altar: 1.5 },
    vault: { dist: 48, w: 20, d: 16, circleR: 3 },
    bridge: { w: 4, rail: 0.6 },
    rope: { w: 2.2, gap: 1.8 },
    isle: { dist: 48, r: 6.5, low: 1.2, high: 2.0 },
    stones: { count: 5, r: 0.95, gaps: [2.4, 2.5, 2.6, 3.4], hardRise: 0.8 },
  },

  net: {
    tickHz: 60, // shared simulation step (physics 60 Hz)
    snapshotEvery: 2, // 30 Hz state sends (05-tech §3)
    sendHz: 30, // client input frames
    interpDelay: 0.1, // remote player interpolation buffer
    maxRewind: 0.2, // lag compensation cap
    queueMax: 4, // server input queue before catch-up
    errorDecay: 10, // client correction smoothing (1/s)
    snapDistance: 3, // corrections above this snap
  },

  bots: {
    difficulty: 1, // 0 easy, 1 normal, 2 hard
    reaction: [0.6, 0.35, 0.18],
    aimSpread: [0.12, 0.06, 0.025],
    fireRange: [14, 20, 24],
    hunterRange: [11, 15, 19], // Ember Blaster engagement distance per difficulty
    hunterSpreadMul: 2.4, // Hunters spray; Stealer guns are single, deliberate shots
    burst: [2, 3, 5], burstPause: [1.1, 0.8, 0.5], // shots before a breather
    names: ['Ash', 'Basalt', 'Cinder', 'Dune', 'Ember', 'Flint', 'Garnet', 'Hale'],
  },

  graphics: {
    // Quality presets scale shadows, post FX, texture size, particles and LOD.
    low: { pixelRatio: 1, maxPixels: 960000, shadow: 0, ao: false, bloom: false, smaa: false, msaa: 0, sharpen: 0, godrays: false, haze: false, texture: 256, particles: 0.35, lod: 0 },
    medium: { pixelRatio: 1.15, maxPixels: 1152000, shadow: 1024, ao: false, bloom: true, smaa: false, msaa: 0, sharpen: 0.18, godrays: false, haze: false, texture: 512, particles: 0.6, lod: 1 },
    high: { pixelRatio: 1.5, maxPixels: 2560000, shadow: 2048, ao: true, bloom: true, smaa: true, msaa: 4, sharpen: 0.22, godrays: true, haze: true, texture: 1024, particles: 1, lod: 2 },
    ultra: { pixelRatio: 2, maxPixels: 8294400, shadow: 4096, ao: true, bloom: true, smaa: true, msaa: 4, sharpen: 0.28, godrays: true, haze: true, texture: 1024, particles: 1.4, lod: 2 },
    shadowSpan: 70,
  },
} as const;

export type Config = typeof CONFIG;

// Derived movement constants (04 §2): rise gravity = 2h/t², jump velocity = 2h/t.
export const RISE_G = (2 * CONFIG.move.jumpHeight) / (CONFIG.move.apexTime * CONFIG.move.apexTime);
export const JUMP_V = (2 * CONFIG.move.jumpHeight) / CONFIG.move.apexTime;
export const FALL_G = RISE_G * CONFIG.move.fallMul;
export const DT = 1 / CONFIG.net.tickHz;
