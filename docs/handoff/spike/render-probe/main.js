import * as THREE from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { LightProbeGridWebGL } from 'three/addons/lighting/LightProbeGridWebGL.js';
import { EffectComposer, RenderPass, EffectPass, ToneMappingEffect, ToneMappingMode, SMAAEffect, Effect, BlendFunction } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { AerialPerspectiveEffect, PrecomputedTexturesGenerator, PrecomputedTexturesLoader, getSunLightColor, SkyMaterial } from '@takram/three-atmosphere';
import { GodraysPass } from 'three-good-godrays';
import { BatchedRenderer, ParticleSystem, ConstantValue, IntervalValue, ConstantColor, PointEmitter, RenderMode } from 'three.quarks';
import { InstancedMesh2 } from '@three.ez/instanced-mesh';
import { CloudsEffect, LocalWeather, CloudShape, CloudShapeDetail, Turbulence } from '@takram/three-clouds';
import { Ellipsoid, Geodetic, radians, STBN_TEXTURE_WIDTH, STBN_TEXTURE_HEIGHT, STBN_TEXTURE_DEPTH } from '@takram/three-geospatial';

const params = new URLSearchParams(location.search);
const mode = params.get('mode') || 'takram';       // takram | preetham
const preset = params.get('preset') || 'low';
const W = +(params.get('w') || 640), H = +(params.get('h') || 360);
const log = [];
const result = { mode, preset, errors: [], log };
window.__result = null;
window.addEventListener('error', (e) => result.errors.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => result.errors.push('rejection: ' + String(e.reason && e.reason.message || e.reason)));

async function main() {
  const canvas = document.getElementById('c');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, depth: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const gl = renderer.getContext();
  result.renderer = gl.getParameter(gl.VERSION);
  result.floatLinear = !!gl.getExtension('OES_texture_float_linear');
  result.colorFloat = !!gl.getExtension('EXT_color_buffer_float');

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, W / H, 0.1, 900);
  camera.position.set(0, 3.2, 14); camera.lookAt(0, 6.5, -30);

  // --- world: ground + pillars, one material with an onBeforeCompile hook like the game's
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshStandardMaterial({ color: 0x6f6a5c, roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const hooked = new THREE.MeshStandardMaterial({ color: 0x8a7f72, roughness: 0.8 });
  hooked.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= 0.9;'); };
  const rnd = (() => { let a = 7; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; })();
  for (let i = 0; i < 40; i++) {
    const h = 2 + rnd() * 9, m = new THREE.Mesh(new THREE.BoxGeometry(1.5 + rnd() * 2, h, 1.5 + rnd() * 2), hooked);
    m.position.set((rnd() - .5) * 70, h / 2, -rnd() * 80 + 6); m.castShadow = m.receiveShadow = true; scene.add(m);
  }
  const emissive = new THREE.Mesh(new THREE.BoxGeometry(6, 0.4, 6), new THREE.MeshStandardMaterial({ color: 0, emissive: new THREE.Color(4, 0.7, 0.05) }));
  emissive.position.set(-4, 0.2, -6); scene.add(emissive);

  // --- sun: r186+ SunLight with two built-in cascades
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, radians(90 - 24), radians(-35));
  const sun = new SunLight(0xfff0dc, 3.5);
  const hemi = new THREE.HemisphereLight(0x9fb4d6, 0x3a3128, 0.5);
  sun.position.copy(sunDir); sun.castShadow = true;
  sun.shadow.camera.far = 80; sun.shadow.mapSize.setScalar(1024); sun.shadow.normalBias = 0.04; sun.shadow.radius = 2;
  scene.add(sun);
  scene.add(hemi);

  const msaa = +(params.get('msaa') || 0);
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: msaa });
  result.msaa = msaa;
  composer.addPass(new RenderPass(scene, camera));
  const ao = new N8AOPostPass(scene, camera, W, H);
  Object.assign(ao.configuration, { aoRadius: 1.5, distanceFalloff: 0.8, intensity: 2.5, halfRes: true, gammaCorrection: false });
  ao.setQualityMode('Low');
  composer.addPass(ao);

  let exposure = 1;
  if (mode === 'takram') {
    // place the arena on the WGS84 ellipsoid: x north, y up, z east
    const worldToECEF = new THREE.Matrix4();
    Ellipsoid.WGS84.getNorthUpEastFrame(new Geodetic(radians(-155.6), radians(19.4), +(params.get('alt') || 30)).toECEF(), worldToECEF);
    const sunECEF = sunDir.clone().transformDirection(worldToECEF);

    const aerial = new AerialPerspectiveEffect(camera);
    aerial.sky = true; aerial.sunLight = false; aerial.skyLight = false;
    aerial.worldToECEFMatrix.copy(worldToECEF); aerial.sunDirection.copy(sunECEF);

    const useClouds = params.get('clouds') !== '0';
    const clouds = new CloudsEffect(camera);
    clouds.qualityPreset = preset;
    clouds.coverage = 0.42;
    clouds.worldToECEFMatrix.copy(worldToECEF); clouds.sunDirection.copy(sunECEF);
    clouds.localWeatherVelocity.set(0.001, 0);
    clouds.localWeatherTexture = new LocalWeather();
    clouds.shapeTexture = new CloudShape();
    clouds.shapeDetailTexture = new CloudShapeDetail();
    clouds.turbulenceTexture = new Turbulence();
    // white-noise stand-in for the 128x128x64 STBN volume (stbn.bin is not in the npm tarballs)
    const n = STBN_TEXTURE_WIDTH * STBN_TEXTURE_HEIGHT * STBN_TEXTURE_DEPTH, data = new Uint8Array(n);
    for (let i = 0; i < n; i++) data[i] = (rnd() * 256) | 0;
    const stbn = new THREE.Data3DTexture(data, STBN_TEXTURE_WIDTH, STBN_TEXTURE_HEIGHT, STBN_TEXTURE_DEPTH);
    stbn.format = THREE.RedFormat; stbn.type = THREE.UnsignedByteType; stbn.minFilter = stbn.magFilter = THREE.NearestFilter;
    stbn.wrapS = stbn.wrapT = stbn.wrapR = THREE.RepeatWrapping; stbn.needsUpdate = true;
    if (params.get('stbn') !== '0') { clouds.stbnTexture = stbn; aerial.stbnTexture = stbn; }
    clouds.events.addEventListener('change', (e) => {
      if (e.property === 'atmosphereOverlay') aerial.overlay = clouds.atmosphereOverlay;
      if (e.property === 'atmosphereShadow') aerial.shadow = clouds.atmosphereShadow;
      if (e.property === 'atmosphereShadowLength') aerial.shadowLength = clouds.atmosphereShadowLength;
    });
    const t0 = performance.now();
    let textures;
    if (params.get('lut') === 'load') {
      textures = await new Promise((res, rej) => new PrecomputedTexturesLoader().setType(renderer).load('/atmosphere', res, undefined, rej));
      result.lutSource = 'exr';
    } else {
      textures = await new PrecomputedTexturesGenerator(renderer).update();
      gl.finish(); result.lutSource = 'generated';
    }
    result.lutMs = Math.round(performance.now() - t0);
    Object.assign(aerial, textures); Object.assign(clouds, textures);
    result.lutType = textures.scatteringTexture.type === THREE.FloatType ? 'float' : 'half';
    // sun colour in the atmosphere's own radiometric scale, from the transmittance LUT (CPU sampling)
    try {
      const c = getSunLightColor(textures.transmittanceTexture, new THREE.Vector3().applyMatrix4(worldToECEF), sunECEF, new THREE.Color());
      result.sunColor = [c.r, c.g, c.b].map((v) => Math.round(v * 1000) / 1000);
      sun.color.copy(c); sun.intensity = 1; hemi.intensity = 0.06;
    } catch (e) { result.errors.push('getSunLightColor: ' + e.message); sun.intensity = 1.2; hemi.intensity = 0.06; }
    emissive.material.emissive.multiplyScalar(0.1);
    if (params.get('env') === '1') {
      // IBL: physically based sky (no sun disc, no clouds) -> cube -> PMREM, once per arena / time of day
      const skyMat = new SkyMaterial({ sun: false, moon: false });
      Object.assign(skyMat, textures);
      skyMat.worldToECEFMatrix.copy(worldToECEF); skyMat.sunDirection.copy(sunECEF);
      const skyMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), skyMat); skyMesh.frustumCulled = false;
      const envScene = new THREE.Scene(); envScene.add(skyMesh);
      const pm = new THREE.PMREMGenerator(renderer);
      const te = performance.now();
      scene.environment = pm.fromScene(envScene, 0, 0.1, 1000).texture; gl.finish();
      result.envMs = Math.round(performance.now() - te); scene.environmentIntensity = 1; hemi.intensity = 0;
      const mirror = new THREE.Mesh(new THREE.SphereGeometry(1.1, 48, 24), new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.02 }));
      mirror.position.set(-2.6, 2.4, 8.5); scene.add(mirror);
      const rough = new THREE.Mesh(new THREE.SphereGeometry(1.1, 48, 24), new THREE.MeshStandardMaterial({ color: 0xb0b0b0, metalness: 0, roughness: 0.6 }));
      rough.position.set(2.6, 2.4, 8.5); rough.castShadow = true; scene.add(rough);
    }
    composer.addPass(useClouds ? new EffectPass(camera, clouds, aerial) : new EffectPass(camera, aerial));
    exposure = +(params.get('exp') || 10);
    window.__clouds = clouds; window.__aerial = aerial;
  } else {
    const sky = new Sky(); sky.scale.setScalar(800); scene.add(sky);
    const u = sky.material.uniforms;
    u.turbidity.value = 3; u.rayleigh.value = 1.6; u.sunPosition.value.copy(sunDir);
    u.cloudCoverage.value = 0.45; u.cloudDensity.value = 0.5; u.cloudElevation.value = 0.5;
    const pm = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene();
    u.showSunDisc.value = 0; envScene.add(sky);
    const t0 = performance.now();
    scene.environment = pm.fromScene(envScene).texture; gl.finish();
    result.pmremMs = Math.round(performance.now() - t0);
    u.showSunDisc.value = 1; scene.add(sky); scene.environmentIntensity = 0.5;
    exposure = +(params.get('exp') || 0.5);
  }


  // --- optional library compatibility checks on three r187
  let batch = null;
  if (params.get('gr') === '1') {
    try {
      const gl2 = new THREE.DirectionalLight(0xffffff, 0.001);
      gl2.position.copy(sunDir).multiplyScalar(80); gl2.target.position.set(0, 0, -30); gl2.castShadow = true;
      gl2.shadow.mapSize.setScalar(1024); const c = gl2.shadow.camera; c.left = c.bottom = -60; c.right = c.top = 60; c.near = 1; c.far = 200;
      scene.add(gl2, gl2.target);
      const gr = new GodraysPass(gl2, camera, { density: 1 / 128, maxDensity: 0.5, edgeStrength: 2, edgeRadius: 2, distanceAttenuation: 2, color: new THREE.Color(0xffffff), raymarchSteps: 40, blur: true, gammaCorrection: false });
      composer.addPass(gr); result.godrays = 'ok';
    } catch (e) { result.godrays = 'FAILED: ' + e.message; }
  }
  if (params.get('fx') === '1') {
    try {
      batch = new BatchedRenderer(); scene.add(batch);
      const ps = new ParticleSystem({ duration: 2, looping: true, startLife: new IntervalValue(1, 2), startSpeed: new IntervalValue(2, 5), startSize: new ConstantValue(0.5),
        startColor: new ConstantColor(new THREE.Vector4(2, 0.8, 0.15, 1)), worldSpace: true, maxParticle: 400, emissionOverTime: new ConstantValue(120), shape: new PointEmitter(),
        material: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), renderMode: RenderMode.BillBoard });
      ps.emitter.position.set(5, 1, -3); scene.add(ps.emitter); batch.addSystem(ps); result.quarks = 'ok';
    } catch (e) { result.quarks = 'FAILED: ' + e.message; }
  }
  if (params.get('grass') === '1') {
    try {
      // 7-vertex tapered blade (5 triangles), instanced; wind in a chained onBeforeCompile
      const bw = 0.035, pos = [-bw, 0, 0, bw, 0, 0, -bw * .8, .33, 0, bw * .8, .33, 0, -bw * .5, .66, 0, bw * .5, .66, 0, 0, 1, 0];
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6]); g.computeVertexNormals();
      const gm = new THREE.MeshStandardMaterial({ color: 0x5f8a3a, roughness: 0.75, side: THREE.DoubleSide });
      gm.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = { value: 0 }; gm.userData.sh = sh;
        sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\n float bend = position.y * position.y; transformed.x += bend * 0.25 * sin(uTime * 1.7 + float(gl_InstanceID) * 0.37);');
      };
      const count = +(params.get('blades') || 20000);
      const grass = new InstancedMesh2(g, gm, { capacity: count });
      grass.addInstances(count, (o) => {
        o.position.set((rnd() - .5) * 60, 0, -rnd() * 60 + 8); o.scale.set(1, 0.25 + rnd() * 0.3, 1); o.rotateY(rnd() * 6.283);
      });
      grass.computeBVH({ margin: 0 }); grass.receiveShadow = true; scene.add(grass);
      result.grass = { instances: count, ok: true };
      window.__grass = grass;
    } catch (e) { result.grass = 'FAILED: ' + (e.stack || e.message).slice(0, 300); }
  }

  class Exposure extends Effect {
    constructor(v) { super('Exposure', 'uniform float e; void mainImage(const in vec4 i, const in vec2 uv, out vec4 o){ o = vec4(i.rgb * e, i.a); }', { blendFunction: BlendFunction.NORMAL, uniforms: new Map([['e', new THREE.Uniform(v)]]) }); }
  }
  composer.addPass(new EffectPass(camera, new Exposure(exposure), new ToneMappingEffect({ mode: ToneMappingMode.AGX })));
  composer.addPass(new EffectPass(camera, new SMAAEffect()));
  composer.setSize(W, H);

  // --- probe-grid GI (first-party, WebGLRenderer)
  let probes = null;
  if (params.get('probes') !== '0') {
    probes = new LightProbeGridWebGL(80, 14, 90, 6, 3, 6);
    probes.position.set(0, 7, -35); scene.add(probes);
    const t0 = performance.now();
    probes.bake(renderer, scene, { cubemapSize: 8, near: 0.1, far: 300, bounces: 1 });
    gl.finish();
    result.probeBakeMs = Math.round(performance.now() - t0);
    result.probeCount = 6 * 3 * 6;
  }

  const frames = +(params.get('frames') || 40), times = [];
  const px = new Uint8Array(4);
  for (let i = 0; i < frames; i++) {
    const t = performance.now();
    if (batch) batch.update(1 / 60);
    composer.render(1 / 60);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    times.push(performance.now() - t);
    await new Promise(requestAnimationFrame);
  }
  times.sort((a, b) => a - b);
  result.medianFrameMs = Math.round(times[times.length >> 1] * 10) / 10;
  if (window.__grass) result.grass.visibleInstances = window.__grass.count;
  result.calls = renderer.info.render.calls; result.programs = renderer.info.programs.length;
  result.textures = renderer.info.memory.textures;
  const errs = [];
  for (const p of renderer.info.programs) { const d = p.diagnostics; if (d && !d.runnable) errs.push(p.name + ': ' + (d.programLog || '').slice(0, 200)); }
  result.programErrors = errs;
}
main().catch((e) => { result.errors.push(String(e && e.stack || e).slice(0, 600)); }).finally(() => { window.__result = result; });
