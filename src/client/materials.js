// Procedural PBR textures baked on the GPU at load, sampled triplanar by patched
// MeshStandardMaterials. No downloaded textures: every surface is generated here.
import * as THREE from 'three';

const BAKE_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
const BAKE_FS = `
precision highp float;
varying vec2 vUv; uniform int uMode; uniform float uSeed; uniform float uTexel;
float hash(vec2 p){ return fract(sin(dot(p + uSeed, vec2(127.1, 311.7))) * 43758.5453); }
vec2 hash2(vec2 p){ return fract(sin(vec2(dot(p + uSeed, vec2(127.1, 311.7)), dot(p + uSeed, vec2(269.5, 183.3)))) * 43758.5453); }
float pnoise(vec2 x, float P){ vec2 i = floor(x), f = fract(x); vec2 u = f*f*(3.-2.*f);
  float a = hash(mod(i, P)), b = hash(mod(i + vec2(1,0), P)), c = hash(mod(i + vec2(0,1), P)), d = hash(mod(i + vec2(1,1), P));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y); }
float fbm(vec2 x, float P){ float s = 0., a = .5; for (int i = 0; i < 6; i++){ s += a * pnoise(x, P); x *= 2.; P *= 2.; a *= .5; } return s; }
// Periodic Voronoi: x = distance to nearest, y = distance to edge.
vec2 vor(vec2 x, float P){ vec2 i = floor(x), f = fract(x); float d1 = 8., d2 = 8.;
  for (int y = -1; y <= 1; y++) for (int xx = -1; xx <= 1; xx++){ vec2 g = vec2(float(xx), float(y)); vec2 o = hash2(mod(i + g, P));
    float d = length(g + o - f); if (d < d1){ d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
  return vec2(d1, d2 - d1); }
// Height functions per material.
float rockH(vec2 uv){ vec2 w = vec2(fbm(uv * 4., 4.), fbm(uv * 4. + 7.3, 4.)) * .35;
  vec2 v = vor(uv * 5. + w * 5., 5.); float n = fbm(uv * 8. + w, 8.);
  float crack = smoothstep(0., .035, v.y);
  return .72 * n * (.8 + .2 * crack) + .14 * crack + .14 * fbm(uv * 32., 32.); }
vec4 brickCell(vec2 uv){ float rows = 6.; float r = floor(uv.y * rows); vec2 p = vec2(uv.x * 3. + mod(r, 2.) * .5, uv.y * rows);
  vec2 cell = floor(p); vec2 f = fract(p); return vec4(f, mod(cell, vec2(3., rows))); }
float brickH(vec2 uv){ vec4 c = brickCell(uv); vec2 f = c.xy; float rnd = hash(c.zw);
  float m = min(min(f.x, 1. - f.x) * 3. * 1.6, min(f.y, 1. - f.y) * 1.6);
  float edge = smoothstep(0., .09 + .05 * pnoise(uv * 40., 40.), m);
  float chip = smoothstep(.62, .7, fbm(uv * 12. + rnd, 12.)) * .5;
  return edge * (.75 + .25 * rnd) - chip * edge + .12 * fbm(uv * 24., 24.); }
float woodH(vec2 uv){ float plank = floor(uv.y * 4.); float g = fbm(vec2(uv.x * 2., uv.y * 40. + plank * 7.), 2.);
  float f = fract(uv.y * 4.); float seam = smoothstep(0., .06, f) * smoothstep(1., .94, f);
  return seam * (.6 + .4 * g) + .05 * fbm(uv * 30., 30.); }
float H(vec2 uv){ if (uMode < 2) return rockH(uv); if (uMode < 4) return brickH(uv); return woodH(uv); }
void main(){
  vec2 uv = vUv;
  // A seamless flow tile shared by the clouds and lava. Pay for the noise
  // octaves and Voronoi search only once, including on the lowest preset.
  if (uMode == 6) {
    vec2 flow = vec2(fbm(uv*6., 6.), fbm(uv*6.+3.1, 6.));
    vec2 v = vor(uv*9. + flow*1.1, 9.);
    gl_FragColor = vec4(flow, 1. - smoothstep(.0, .105, v.y), v.x);
    return;
  }
  float h = H(uv);
  if (uMode == 0 || uMode == 2 || uMode == 4) {
    vec3 col; float ao = .55 + .45 * h;
    if (uMode == 0) {
      float n = fbm(uv * 5. + 3., 5.), fl = step(.82, hash(floor(uv * 256.)));
      col = mix(vec3(.052, .047, .045), vec3(.13, .115, .1), n);
      col = mix(col, vec3(.2, .08, .05), smoothstep(.62, .78, fbm(uv * 3. + 9., 3.)) * .5);
      col += fl * .03;
    } else if (uMode == 2) {
      vec4 c = brickCell(uv); float rnd = hash(c.zw);
      col = mix(vec3(.2, .175, .15), vec3(.33, .29, .24), rnd) * (.8 + .3 * fbm(uv * 10., 10.));
      col = mix(vec3(.08, .07, .06), col, smoothstep(.05, .2, h));
    } else {
      float g = fbm(vec2(uv.x * 3., uv.y * 60.), 3.); float plank = hash(vec2(floor(uv.y * 4.), 1.));
      col = mix(vec3(.16, .1, .055), vec3(.34, .22, .12), g * .7 + plank * .3);
      col *= .7 + .3 * smoothstep(.0, .3, h);
    }
    gl_FragColor = vec4(col, ao);
  } else {
    float e = uTexel * (uMode == 1 ? 1.5 : 1.);
    float hx = H(uv + vec2(e, 0.)) - H(uv - vec2(e, 0.)), hy = H(uv + vec2(0., e)) - H(uv - vec2(0., e));
    float k = uMode == 1 ? 3.5 : uMode == 3 ? 5. : 2.5;
    vec3 n = normalize(vec3(-hx * k / (2. * e) * .02, -hy * k / (2. * e) * .02, 1.));
    float rough = uMode == 1 ? mix(.95, .7, h) : uMode == 3 ? mix(.95, .78, h) : mix(.9, .72, h);
    gl_FragColor = vec4(n.xy * .5 + .5, rough, h);
  }
}`;

export function bakeTextures(renderer, size) {
  const scene = new THREE.Scene(), cam = new THREE.Camera();
  const mat = new THREE.ShaderMaterial({ vertexShader: BAKE_VS, fragmentShader: BAKE_FS, uniforms: { uMode: { value: 0 }, uSeed: { value: 3.1 }, uTexel: { value: 1 / size } }, depthTest: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  scene.add(quad);
  const out = {};
  const prev = renderer.getRenderTarget();
  ['rockA', 'rockN', 'brickA', 'brickN', 'woodA', 'woodN', 'flow'].forEach((name, mode) => {
    const dim = mode === 6 ? 512 : size;
    const rt = new THREE.WebGLRenderTarget(dim, dim, { type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: size <= 512 || mode === 6 ? 1 : 4 });
    mat.uniforms.uMode.value = mode;
    renderer.setRenderTarget(rt);
    renderer.render(scene, cam);
    out[name] = rt.texture;
  });
  renderer.setRenderTarget(prev);
  mat.dispose(); quad.geometry.dispose();
  return out;
}

// Shared uniforms (lava level, glow, time) so the whole world reacts to the Eruption.
export const worldUniforms = {
  uLava: { value: 0 }, uLavaGlow: { value: 1 }, uTime: { value: 0 }, uAsh: { value: 0 },
  uLavaColor: { value: new THREE.Color(1.0, 0.32, 0.06) },
};

/**
 * kind: 'rock' | 'brick' | 'wood'. space: 'world' or 'object' (object keeps bricks aligned to rotated meshes).
 */
export function surfaceMaterial(tex, { kind = 'rock', space = 'world', scale = 0.25, tint = 0xffffff, ash = 0, glow = 1, cracks = 1, metal = 0, rough = 1, sway = false } = {}) {
  const A = tex[kind + 'A'], N = tex[kind + 'N'];
  const m = new THREE.MeshStandardMaterial({ color: tint, roughness: rough, metalness: metal, envMapIntensity: 0.7 });
  m.userData.terrain = true;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, worldUniforms, { tContact: { value: tex.contact }, tA: { value: A }, tN: { value: N }, uScale: { value: scale }, uAshAmt: { value: ash }, uGlowAmt: { value: glow }, uCracks: { value: cracks } });
    const obj = space === 'object', loc = space === 'local';
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTP; varying vec3 vTN; varying vec3 vWP; varying vec3 vWN; varying float vRot;' + (loc ? '\nattribute vec3 tpos; attribute vec3 tnor; attribute float trot;' : '') + (sway ? '\nattribute vec4 sway; uniform float uTime;' : ''))
      .replace('#include <begin_vertex>', '#include <begin_vertex>' + (sway ? `
  { float k = sin(3.14159 * sway.x); float ph = sway.w + uTime * 1.25;
    transformed.x += sway.y * sin(ph) * .07 * k; transformed.z += sway.z * sin(ph) * .07 * k; transformed.y += cos(ph * 1.3) * .035 * k; }` : ''))
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
  mat4 mW = modelMatrix;
  #ifdef USE_INSTANCING
    mW = modelMatrix * instanceMatrix;
  #endif
  vec4 wp4 = mW * vec4(transformed, 1.0);
  vWP = wp4.xyz; vWN = normalize(mat3(mW) * objectNormal);
  vTP = ${loc ? 'tpos' : obj ? 'transformed' : 'vWP'}; vTN = ${loc ? 'tnor' : obj ? 'objectNormal' : 'vWN'}; vRot = ${loc ? 'trot' : '0.0'};`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vTP; varying vec3 vTN; varying vec3 vWP; varying vec3 vWN; varying float vRot;
uniform sampler2D tContact; uniform sampler2D tA; uniform sampler2D tN; uniform float uScale, uAshAmt, uGlowAmt, uCracks, uLava, uLavaGlow, uTime, uAsh; uniform vec3 uLavaColor;
vec4 triA; vec4 triN; vec3 triW; vec2 triX, triY, triZ;
void triplanar(){
  vec3 n = normalize(vTN); vec3 w = pow(abs(n), vec3(4.)); w /= (w.x + w.y + w.z);
  vec3 p = vTP * uScale;
  #ifdef SIMPLE_SURFACE
    // Dominant-axis projection on the mobile path, two texture fetches.
    vec2 st = w.y >= max(w.x, w.z) ? p.xz : (w.x > w.z ? p.zy : p.xy);
    triA = texture2D(tA, st);
    triN = texture2D(tN, st);
    triX = triY = triZ = triN.xy * 2. - 1.;
  #else
    vec4 ax = texture2D(tA, p.zy), ay = texture2D(tA, p.xz), az = texture2D(tA, p.xy);
    vec4 nx = texture2D(tN, p.zy), ny = texture2D(tN, p.xz), nz = texture2D(tN, p.xy);
    triA = ax * w.x + ay * w.y + az * w.z; triN = nx * w.x + ny * w.y + nz * w.z;
    triX = nx.xy * 2. - 1.; triY = ny.xy * 2. - 1.; triZ = nz.xy * 2. - 1.;
  #endif
  triW = w;
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
  triplanar();
  vec3 wn = normalize(vWN);
  diffuseColor.rgb *= triA.rgb;
  float shade = texture2D(tContact, vWP.xz / 128. + .5).r;
  diffuseColor.rgb *= mix(1., shade, smoothstep(.56, .96, wn.y));
  float ashMask = smoothstep(.55, .95, wn.y) * smoothstep(.35, .65, triN.a + (uAshAmt - .5) * .6) * (uAshAmt + uAsh * .5);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.19, .18, .175) * (.75 + .5 * triN.a), clamp(ashMask, 0., .85));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor *= triN.b;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    vec3 n0 = normalize(vTN);
    vec3 pn = normalize(n0 + triW.x * vec3(0., triX.y, triX.x) * sign(n0.x) + triW.y * vec3(triY.x, 0., triY.y) + triW.z * vec3(triZ.x, triZ.y, 0.) * sign(n0.z));
    pn = normalize(mix(n0, pn, .64));
    ${obj ? 'pn = normalize(mat3(modelMatrix) * pn);' : ''}
    ${loc ? 'float cr = cos(vRot), sr = sin(vRot); pn = normalize(vec3(cr * pn.x + sr * pn.z, pn.y, -sr * pn.x + cr * pn.z));' : ''}
    normal = normalize((viewMatrix * vec4(pn, 0.)).xyz);
  }`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
  reflectedLight.indirectDiffuse *= triA.a; reflectedLight.indirectSpecular *= triA.a;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    float above = max(0., vWP.y - uLava);
    float bounce = exp(-above * .42) * (.35 + .65 * clamp(-wn.y * .8 + .4, 0., 1.));
    totalEmissiveRadiance += uLavaColor * bounce * .55 * uGlowAmt * uLavaGlow * (diffuseColor.r + diffuseColor.g + .05) * 2.2;
    float crack = (1. - smoothstep(.12, .2, triN.a)) * (1. - smoothstep(uLava + .2, uLava + 3.2, vWP.y)) * uCracks;
    float pulse = .7 + .3 * sin(uTime * 1.7 + vWP.x * .3 + vWP.z * .2);
    totalEmissiveRadiance += uLavaColor * 5.5 * crack * pulse * uLavaGlow;
  }`);
  };
  m.customProgramCacheKey = () => 'surf-' + kind + '-' + space + (sway ? '-sway' : '');
  // Keep both variants so a live preset change never rebuilds terrain buffers.
  const simple = new THREE.MeshLambertMaterial({ color: tint });
  simple.defines = { SIMPLE_SURFACE: 1 };
  simple.onBeforeCompile = m.onBeforeCompile;
  simple.customProgramCacheKey = m.customProgramCacheKey;
  m.userData.simple = simple;
  return m;
}
