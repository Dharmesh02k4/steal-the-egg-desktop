// WebGL renderer + post-processing chain with Low / Medium / High / Ultra presets.
import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, SMAAEffect, ToneMappingEffect, ToneMappingMode,
  LUT3DEffect, LookupTexture, NoiseEffect, VignetteEffect, DepthOfFieldEffect, BlendFunction, Effect, EffectAttribute,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { CONFIG } from '../shared/game.config.ts';

// Screen-space status overlays (06 §4) + heat haze over the lava. One merged shader.
class StatusEffect extends Effect {
  constructor() {
    super('StatusEffect', `
uniform float uBlind, uStuck, uLowHp, uRed, uGreen, uDowned, uHaze, uTime, uCB, uLava, uFlash, uEruption, uSafe;
uniform mat4 uInvProj, uInvView;
float hs(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hs(i), hs(i+vec2(1,0)), f.x), mix(hs(i+vec2(0,1)), hs(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++){ s += a * vn(p); p *= 2.03; a *= .5; } return s; }
void mainUv(inout vec2 uv) {
  if (uHaze > 0.001) {
    float d = readDepth(uv);
    if (d < 0.9999) {
      vec4 v = uInvProj * vec4(uv * 2. - 1., d * 2. - 1., 1.); v /= v.w;
      vec3 w = (uInvView * v).xyz;
      float nearLava = 1. - smoothstep(0., 3.0, w.y - uLava);
      float far = smoothstep(3., 16., length(v.xyz));
      uv += vec2(sin(w.x * 2.1 + uTime * 3.3) + sin(w.z * 1.3 - uTime * 2.1), cos(w.z * 1.7 + uTime * 2.9)) * .0018 * nearLava * far * uHaze;
    }
  }
}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = inputColor.rgb;
  vec2 q = uv - .5; q.x *= aspect;
  float r = length(q);
  float lum = dot(c, vec3(.2126, .7152, .0722));
  // Low HP + downed: desaturate, heartbeat vignette.
  float desat = max(uLowHp * .55, uDowned * .8);
  c = mix(c, vec3(lum), desat);
  float beat = pow(.5 + .5 * sin(uTime * 7.4), 8.);
  c = mix(c, c * vec3(1., .2, .18), clamp(uLowHp * smoothstep(.35, .85, r) * (.55 + .45 * beat) + uDowned * smoothstep(.2, .8, r) * .7, 0., 1.));
  // Blinded: rolling grey fog that leaves the HUD readable.
  float fog = fbm(uv * vec2(aspect, 1.) * 3. + vec2(uTime * .12, -uTime * .05));
  float clear = smoothstep(.18, .02, r) * .25;
  c = mix(c, vec3(.62, .63, .66) * (.75 + .35 * fog), uBlind * (.9 - clear));
  // Stuck: yellow goo creeping in from the edges.
  float gn = fbm(uv * 5. + vec2(0., uTime * .15));
  float goo = smoothstep(.36, .52, r + (gn - .5) * .22);
  vec3 gooC = mix(vec3(.95, .7, .08), vec3(1., .93, .45), smoothstep(.55, .8, fbm(uv * 14. + uTime * .1)));
  c = mix(c, gooC, goo * uStuck * .92);
  // Zone borders: thin pulsing red outside zones, calm teal inside.
  vec2 e = abs(uv - .5) * 2.;
  float band = smoothstep(.955, 1., max(e.x, e.y));
  float stripes = uCB > .5 ? step(.5, fract((uv.x + uv.y) * 40.)) : 1.;
  float chev = uCB > .5 ? step(.5, fract(abs(uv.x - .5) * 30. + uv.y * 30.)) : 1.;
  c = mix(c, vec3(1., .12, .08), band * uRed * (.32 + .22 * sin(uTime * 4.)) * chev);
  c = mix(c, vec3(.2, 1., .82), band * uGreen * .4 * stripes);
  c += vec3(1., .5, .3) * uFlash * (1. - r);
  c = mix(c, c * vec3(1.12, .9, .82), uEruption * .35);
  outputColor = vec4(c, inputColor.a);
}`, {
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map(['uBlind', 'uStuck', 'uLowHp', 'uRed', 'uGreen', 'uDowned', 'uHaze', 'uTime', 'uCB', 'uLava', 'uFlash', 'uEruption', 'uSafe']
        .map((k) => [k, new THREE.Uniform(0)]).concat([['uInvProj', new THREE.Uniform(new THREE.Matrix4())], ['uInvView', new THREE.Uniform(new THREE.Matrix4())]])),
    });
  }
}

// Cinematic grade: cool shadows, warm highlights, a touch more contrast.
function gradingLUT() {
  const lut = LookupTexture.createNeutral(32), d = lut.image.data, n = 32;
  for (let i = 0; i < n * n * n; i++) {
    let r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
    const max = d instanceof Uint8Array ? 255 : 1;
    r /= max; g /= max; b /= max;
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const sh = 1 - Math.min(1, l * 2.2), hi = Math.max(0, l * 1.6 - 0.6);
    r += -0.02 * sh + 0.05 * hi; g += 0.0 * sh + 0.015 * hi; b += 0.04 * sh - 0.05 * hi;
    const k = 1.08; r = (r - 0.5) * k + 0.5; g = (g - 0.5) * k + 0.5; b = (b - 0.5) * k + 0.5;
    const L2 = 0.2126 * r + 0.7152 * g + 0.0722 * b, sat = 1.08;
    r = L2 + (r - L2) * sat; g = L2 + (g - L2) * sat; b = L2 + (b - L2) * sat;
    d[i * 4] = Math.max(0, Math.min(1, r)) * max; d[i * 4 + 1] = Math.max(0, Math.min(1, g)) * max; d[i * 4 + 2] = Math.max(0, Math.min(1, b)) * max;
  }
  lut.needsUpdate = true;
  return lut;
}

export function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, depth: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.info.autoReset = false;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, 1, 0.1, 900);
  const R = { renderer, scene, camera, quality: 'high', preset: CONFIG.graphics.high, composer: null, status: new StatusEffect(), dofOn: false, fps: 60 };
  const status = R.status;
  status.uniforms.get('uLava').value = CONFIG.arena.lava;

  function build() {
    const q = R.preset;
    R.composer?.dispose();
    const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
    composer.addPass(new RenderPass(scene, camera));
    if (q.ao) {
      const ao = new N8AOPostPass(scene, camera, innerWidth, innerHeight);
      Object.assign(ao.configuration, { aoRadius: 1.6, distanceFalloff: 0.8, intensity: 2.2, color: new THREE.Color(0x0b0604), halfRes: R.quality !== 'ultra', gammaCorrection: false });
      ao.setQualityMode(R.quality === 'ultra' ? 'High' : 'Medium');
      composer.addPass(ao);
      R.ao = ao;
    } else R.ao = null;
    R.dof = new DepthOfFieldEffect(camera, { worldFocusDistance: 6, worldFocusRange: 4, bokehScale: 3.2, resolutionScale: 0.5 });
    R.dofPass = new EffectPass(camera, R.dof);
    R.dofPass.enabled = R.dofOn && q.bloom;
    composer.addPass(R.dofPass);
    const effects = [];
    if (q.bloom) effects.push(R.bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.85, luminanceSmoothing: 0.3, intensity: 1.15, radius: 0.72 }));
    effects.push(new ToneMappingEffect({ mode: ToneMappingMode.AGX }));
    effects.push(new LUT3DEffect(gradingLUT(), { blendFunction: BlendFunction.NORMAL }));
    effects.push(status);
    effects.push(new VignetteEffect({ darkness: 0.5, offset: 0.32 }));
    if (R.quality !== 'low') { const n = new NoiseEffect({ premultiply: true }); n.blendMode.opacity.value = 0.05; effects.push(n); }
    composer.addPass(new EffectPass(camera, ...effects));
    if (q.smaa) composer.addPass(new EffectPass(camera, new SMAAEffect()));
    R.composer = composer;
    resize();
  }
  function setQuality(name) {
    R.quality = name; R.preset = CONFIG.graphics[name] || CONFIG.graphics.high;
    renderer.shadowMap.enabled = R.preset.shadow > 0;
    status.uniforms.get('uHaze').value = R.preset.haze ? 1 : 0;
    scene.traverse((o) => { if (o.isMesh && o.material) o.material.needsUpdate = true; });
    R.onQuality?.(R.preset);
    build();
  }
  function resize() {
    const w = innerWidth, h = innerHeight;
    const dpr = Math.min(devicePixelRatio || 1, R.preset.pixelRatio);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    R.composer?.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  function setDof(on, target, range = 3) {
    R.dofOn = on;
    if (R.dofPass) R.dofPass.enabled = on && R.preset.bloom;
    if (on && target) { R.dof.target = target; R.dof.cocMaterial.worldFocusRange = range; }
  }
  let last = performance.now(), acc = 0, frames = 0;
  function render(dt, time) {
    status.uniforms.get('uTime').value = time;
    status.uniforms.get('uInvProj').value.copy(camera.projectionMatrixInverse);
    status.uniforms.get('uInvView').value.copy(camera.matrixWorld);
    renderer.info.reset();
    R.composer.render(dt);
    const now = performance.now(); acc += now - last; last = now; frames++;
    if (acc > 500) { R.fps = (frames * 1000) / acc; acc = 0; frames = 0; }
  }
  Object.assign(R, { build, setQuality, resize, render, setDof });
  return R;
}
