// WebGL renderer + post-processing chain with Low / Medium / High / Ultra presets.
import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, SMAAEffect, ToneMappingEffect, ToneMappingMode,
  LUT3DEffect, LookupTexture, NoiseEffect, VignetteEffect, DepthOfFieldEffect, BlendFunction, Effect, EffectAttribute,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { GodraysPass } from 'three-good-godrays';
import { pixelRatio, resolutionController } from './renderBudget.js';
import { CONFIG } from '../shared/game.config.ts';

// Screen-space status overlays (06 §4) + heat haze over the lava. One merged shader.
class StatusEffect extends Effect {
  constructor(haze) {
    super('StatusEffect', `
uniform float uBlind, uStuck, uLowHp, uRed, uGreen, uDowned, uHaze, uTime, uCB, uLava, uFlash, uEruption, uSafe;
uniform mat4 uInvProj, uInvView;
float hs(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hs(i), hs(i+vec2(1,0)), f.x), mix(hs(i+vec2(0,1)), hs(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++){ s += a * vn(p); p *= 2.03; a *= .5; } return s; }
${haze ? `void mainUv(inout vec2 uv) {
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
}` : ''}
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
  if (uBlind > .001) {
  float fog = fbm(uv * vec2(aspect, 1.) * 3. + vec2(uTime * .12, -uTime * .05));
  float clear = (1.-smoothstep(.02, .18, r)) * .25;
  c = mix(c, vec3(.62, .63, .66) * (.75 + .35 * fog), uBlind * (.9 - clear));
  }
  // Stuck: yellow goo creeping in from the edges.
  if (uStuck > .001) {
  float gn = fbm(uv * 5. + vec2(0., uTime * .15));
  float goo = smoothstep(.36, .52, r + (gn - .5) * .22);
  vec3 gooC = mix(vec3(.95, .7, .08), vec3(1., .93, .45), smoothstep(.55, .8, fbm(uv * 14. + uTime * .1)));
  c = mix(c, gooC, goo * uStuck * .92);
  }
  // Zone borders: thin pulsing red outside zones, calm teal inside.
  vec2 e = abs(uv - .5) * 2.;
  float band = smoothstep(.955, 1., max(e.x, e.y));
  float stripes = uCB > .5 ? step(.5, fract((uv.x + uv.y) * 40.)) : 1.;
  float chev = uCB > .5 ? step(.5, fract(abs(uv.x - .5) * 30. + uv.y * 30.)) : 1.;
  c = mix(c, vec3(1., .12, .08), band * uRed * (.32 + .22 * sin(uTime * 4.)) * chev);
  c = mix(c, vec3(.2, 1., .82), band * uGreen * .4 * stripes);
  c += vec3(1., .5, .3) * uFlash * (1. - r);
  c = mix(c, c * vec3(1.08, .93, .86), uEruption * .35);
  outputColor = vec4(c, inputColor.a);
}`, {
      attributes: haze ? EffectAttribute.DEPTH : EffectAttribute.NONE,
      uniforms: new Map(['uBlind', 'uStuck', 'uLowHp', 'uRed', 'uGreen', 'uDowned', 'uHaze', 'uTime', 'uCB', 'uLava', 'uFlash', 'uEruption', 'uSafe']
        .map((k) => [k, new THREE.Uniform(0)]).concat([['uInvProj', new THREE.Uniform(new THREE.Matrix4())], ['uInvView', new THREE.Uniform(new THREE.Matrix4())]])),
    });
  }
}

// Contrast-adaptive sharpening as the last step: restores the detail lost to resolution scaling and
// bloom without ringing, because the result is clamped to the range of the neighbouring pixels.
class SharpenEffect extends Effect {
  constructor(amount) {
    super('SharpenEffect', `uniform float amount;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = inputColor.rgb;
  vec3 n = texture2D(inputBuffer, uv + vec2(0., texelSize.y)).rgb, s = texture2D(inputBuffer, uv - vec2(0., texelSize.y)).rgb;
  vec3 e = texture2D(inputBuffer, uv + vec2(texelSize.x, 0.)).rgb, w = texture2D(inputBuffer, uv - vec2(texelSize.x, 0.)).rgb;
  vec3 lo = min(c, min(min(n, s), min(e, w))), hi = max(c, max(max(n, s), max(e, w)));
  outputColor = vec4(clamp(c + (c * 4. - n - s - e - w) * amount, lo, hi), inputColor.a);
}`, { attributes: EffectAttribute.CONVOLUTION, uniforms: new Map([['amount', new THREE.Uniform(amount)]]) });
  }
}

// Neutral filmic grade: a gentle contrast curve, slightly reduced saturation
// and only a trace of warmth in the highlights. No colour cast in the shadows.
function gradingLUT() {
  const lut = LookupTexture.createNeutral(32), d = lut.image.data, n = 32;
  for (let i = 0; i < n * n * n; i++) {
    let r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
    const max = d instanceof Uint8Array ? 255 : 1;
    r /= max; g /= max; b /= max;
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const hi = Math.max(0, l * 1.6 - 0.6);
    r += 0.018 * hi; g += 0.006 * hi; b -= 0.02 * hi;
    const k = 1.1; r = (r - 0.46) * k + 0.46; g = (g - 0.46) * k + 0.46; b = (b - 0.46) * k + 0.46;
    const L2 = 0.2126 * r + 0.7152 * g + 0.0722 * b, sat = 0.94;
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
  const budget = resolutionController();
  const hdr = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
  const R = { renderer, scene, camera, quality: 'high', preset: CONFIG.graphics.high, composer: null, status: null, dofOn: false, fps: 60, adaptive: true };
  let focusTarget = null, focusRange = 3;

  function build() {
    const q = R.preset;
    const status = new StatusEffect(q.haze);
    status.uniforms.get('uLava').value = CONFIG.arena.lava;
    if (R.status) for (const [key, u] of R.status.uniforms) status.uniforms.get(key).value = u.value;
    status.uniforms.get('uHaze').value = q.haze ? (R.hazeScale ?? 1) : 0;
    R.status = status;
    R.composer?.dispose();
    // Multisampling resolves geometry edges before any post effect sees them; SMAA is the fallback.
    const samples = q.msaa && hdr ? Math.min(q.msaa, renderer.capabilities.maxSamples || 0) : 0;
    const composer = new EffectComposer(renderer, { frameBufferType: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType, multisampling: samples });
    composer.addPass(new RenderPass(scene, camera));
    R.godrays = null;
    if (q.godrays && hdr && R.sun?.castShadow) {
      // Shafts of sunlight through the scenery, marched against the sun's own shadow map.
      R.godrays = new GodraysPass(R.sun, camera, { density: .0045 * (R.shaftScale ?? 1), maxDensity: .38 * (R.shaftScale ?? 1), distanceAttenuation: 1.6, edgeStrength: 2, edgeRadius: 2, color: R.sun.color, raymarchSteps: R.quality === 'ultra' ? 64 : 40, blur: true, gammaCorrection: false });
      composer.addPass(R.godrays);
    }
    if (q.ao && hdr) {
      const ao = new N8AOPostPass(scene, camera, innerWidth, innerHeight);
      Object.assign(ao.configuration, { aoRadius: 1.9, distanceFalloff: 0.8, intensity: 2.6, color: new THREE.Color(0x050403), halfRes: R.quality !== 'ultra', gammaCorrection: false });
      ao.setQualityMode(R.quality === 'ultra' ? 'High' : 'Medium');
      composer.addPass(ao);
      R.ao = ao;
    } else R.ao = null;
    R.dof = R.dofPass = R.bloom = null;
    if (hdr && q.lod >= 2) {
      R.dof = new DepthOfFieldEffect(camera, { worldFocusDistance: 6, worldFocusRange: 4, bokehScale: 2.3, resolutionScale: .5 });
      R.dofPass = new EffectPass(camera, R.dof);
      composer.addPass(R.dofPass);
      setDof(R.dofOn, focusTarget, focusRange);
    }
    const effects = [];
    if (q.bloom && hdr) effects.push(R.bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.0, luminanceSmoothing: 0.35, intensity: .5, radius: .62, levels: q.lod === 1 ? 4 : 6 }));
    if (!q.lod && hdr) {
      // Mobile film curve, fused with the HUD pass. Avoid logarithmic AgX
      // and the 3D colour lookup on every fragment on the smallest GPUs.
      effects.push(new Effect('MobileFilm', `
        void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
          vec3 x = max(vec3(0.), inputColor.rgb - .004);
          vec3 c = (x * (1.6*x + .55)) / (x * (1.6*x + 1.34) + .74);
          outputColor = vec4(mix(c, vec3(dot(c, vec3(.213,.715,.072))), .09), inputColor.a);
        }`, { blendFunction: BlendFunction.NORMAL }));
    } else {
      if (hdr) effects.push(new ToneMappingEffect({ mode: ToneMappingMode.AGX }));
      effects.push(new LUT3DEffect(gradingLUT(), { blendFunction: BlendFunction.NORMAL }));
    }
    effects.push(status);
    effects.push(new VignetteEffect({ darkness: 0.36, offset: 0.34 }));
    if (q.lod >= 2) { const n = new NoiseEffect({ premultiply: true }); n.blendMode.opacity.value = 0.022; effects.push(n); }
    composer.addPass(new EffectPass(camera, ...effects));
    if (q.smaa && !samples) composer.addPass(new EffectPass(camera, new SMAAEffect()));
    if (q.sharpen) composer.addPass(new EffectPass(camera, new SharpenEffect(q.sharpen)));
    R.composer = composer;
    resize();
  }
  function setQuality(name) {
    R.quality = name; R.preset = CONFIG.graphics[name] || CONFIG.graphics.high;
    renderer.shadowMap.enabled = R.preset.shadow > 0;
    budget.reset();
    scene.traverse((o) => { if (o.isMesh && o.material) o.material.needsUpdate = true; });
    R.onQuality?.(R.preset);
    build();
  }
  function resize() {
    const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
    const dpr = pixelRatio(R.preset, w, h, devicePixelRatio || 1, budget.scale);
    renderer.setDrawingBufferSize(w, h, dpr);
    R.scale = budget.scale;
    R.composer?.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  function setDof(on, target, range = 3) {
    R.dofOn = on; focusTarget = target; focusRange = range;
    if (R.dofPass) R.dofPass.enabled = on && R.preset.bloom;
    if (R.dof && on && target) { R.dof.target = target; R.dof.cocMaterial.worldFocusRange = range; }
  }
  function setAdaptive(on) {
    R.adaptive = on;
    budget.reset();
    if (R.composer) resize();
  }
  // Match the composer's render target and lights, including materials on hidden
  // meshes (goo, outlines, zones) and those created lazily during a fight.
  function warmup(extra) {
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(R.composer.inputBuffer);
    try {
      renderer.compile(scene, camera);
      renderer.compile(extra, camera, scene);
    } finally {
      renderer.setRenderTarget(previous);
    }
  }
  let last = 0, acc = 0, frames = 0;
  function render(dt, time) {
    const status = R.status;
    const now = performance.now(), interval = now - last;
    if (R.adaptive && last && !document.hidden && budget.sample(interval)) resize();
    status.uniforms.get('uTime').value = time;
    status.uniforms.get('uInvProj').value.copy(camera.projectionMatrixInverse);
    status.uniforms.get('uInvView').value.copy(camera.matrixWorld);
    renderer.info.reset();
    R.cullProps?.(camera, renderer.shadowMap.enabled);
    R.composer.render(dt);
    if (last) { acc += interval; frames++; }
    last = now;
    if (acc > 500) { R.fps = (frames * 1000) / acc; acc = 0; frames = 0; }
  }
  Object.assign(R, { build, setQuality, resize, render, setDof, setAdaptive, warmup });
  return R;
}
