// PBR textures sampled triplanar by patched MeshStandardMaterials. Every surface is generated on the
// GPU at load; High and Ultra swap rock, stone block and timber for photo-scanned sets in the same layout.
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
// Voronoi with a random value per cell in z, for jointed blocks.
vec3 vorc(vec2 x, float P){ vec2 i = floor(x), f = fract(x); float d1 = 8., d2 = 8., id = 0.;
  for (int y = -1; y <= 1; y++) for (int xx = -1; xx <= 1; xx++){ vec2 g = vec2(float(xx), float(y)); vec2 c = mod(i + g, P); vec2 o = hash2(c);
    float d = length(g + o - f); if (d < d1){ d2 = d1; d1 = d; id = hash(c + 17.3); } else if (d < d2) d2 = d; }
  return vec3(d1, d2 - d1, id); }
// Basalt: ridged, eroded relief at three scales over jointed blocks that sit at
// slightly different levels, with a scatter of small gas pits.
float ridged(float x){ x = 1. - abs(2. * x - 1.); return x * x; }
float rockH(vec2 uv){ vec2 w = vec2(fbm(uv * 4., 4.), fbm(uv * 4. + 7.3, 4.)) - .5;
  float n = fbm(uv * 4. + w * 1.2, 4.);
  float r1 = ridged(fbm(uv * 6. + w * 2.2, 6.)), r2 = ridged(fbm(uv * 14. - w * 1.5, 14.)), r3 = ridged(fbm(uv * 31. + w, 31.));
  vec3 c = vorc(uv * 7. + w * 2.4, 7.), c2 = vorc(uv * 19. + w * 3.1, 19.);
  float pit = smoothstep(.2, .06, vor(uv * 72., 72.).x) * smoothstep(.55, .7, pnoise(uv * 11. + 2., 11.));
  float h = .24 * n + .2 * r1 + .3 * r2 * (.4 + n) + .18 * r3 + .1 * c.z + .05 * c2.z;
  h *= (.72 + .28 * smoothstep(0., .03, c.y)) * (.9 + .1 * smoothstep(0., .04, c2.y));
  return clamp(h * 1.25 - .03 * pit, 0., 1.); }
// Ashlar: three dressed blocks per course with staggered joints.
vec4 brickCell(vec2 uv){ float rows = 6.; float r = floor(uv.y * rows); vec2 p = vec2(uv.x * 3. + mod(r, 2.) * .5, uv.y * rows);
  vec2 cell = floor(p); vec2 f = fract(p); return vec4(f, mod(cell, vec2(3., rows))); }
float brickH(vec2 uv){ vec4 c = brickCell(uv); vec2 f = c.xy; float rnd = hash(c.zw), rnd2 = hash(c.zw + 5.3);
  float wear = .05 + .09 * pnoise(uv * 24. + rnd, 24.);
  float m = min(min(f.x, 1. - f.x) * 2., min(f.y, 1. - f.y));
  float edge = smoothstep(.006, .022 + wear * .45, m);
  vec2 q = min(f, 1. - f) * vec2(2., 1.);
  float corner = 1. - step(.6, rnd2) * smoothstep(.3, .1, length(q) + .12 * pnoise(uv * 30., 30.));
  float chisel = fbm(vec2(uv.x * 30. + rnd * 9., uv.y * 90.), 30.);
  float pit = smoothstep(.6, .72, fbm(uv * 14. + rnd, 14.));
  vec2 v = vor(uv * 7. + rnd, 7.); float split = mix(1., smoothstep(0., .035, v.y), step(.72, rnd));
  float lump = fbm(uv * 9. + rnd * 3., 9.);
  return edge * corner * split * (.5 + .2 * rnd + .12 * chisel + .2 * lump - .22 * pit) + .07 * fbm(uv * 48., 48.); }
// Weathered timber: four planks, raised hard grain, checks and a few knots.
float woodH(vec2 uv){ float plank = floor(uv.y * 4.); float f = fract(uv.y * 4.);
  vec2 k = vec2(fract(uv.x * 2. + hash(vec2(plank, 3.))) - .5, (f - .5) * .5); float knot = smoothstep(.09, .0, length(k) - .02) * step(.5, hash(vec2(plank, 8.)));
  float g = fbm(vec2(uv.x * 2. + plank * 3.1, uv.y * 56. + plank * 7. + knot * 3.), 2.);
  float grain = 1. - abs(2. * g - 1.);
  float check = smoothstep(.75, .8, fbm(vec2(uv.x * 3. + plank, uv.y * 30.), 3.));
  float seam = smoothstep(0., .07, f) * smoothstep(1., .93, f);
  return seam * (.5 + .34 * grain - .3 * check + .1 * knot) + .06 * fbm(uv * 40., 40.); }
float H(vec2 uv){ if (uMode < 2) return rockH(uv); if (uMode < 4) return brickH(uv); return woodH(uv); }
void main(){
  vec2 uv = vUv;
  // A seamless flow tile shared by the clouds and lava. Pay for the noise
  // octaves and Voronoi search only once, including on the lowest preset.
  // rg: two flow fields, b: distance to the nearest plate boundary, a: distance to the plate centre.
  if (uMode == 6) {
    vec2 flow = vec2(fbm(uv*6., 6.), fbm(uv*6.+3.1, 6.));
    vec2 v = vor(uv*9. + flow*1.1, 9.);
    gl_FragColor = vec4(flow, clamp(v.y * 2.2, 0., 1.), v.x);
    return;
  }
  float h = H(uv);
  if (uMode == 0 || uMode == 2 || uMode == 4) {
    vec3 col; float ao = .4 + .6 * smoothstep(0., .5, h);
    if (uMode == 0) {
      float n = fbm(uv * 5. + 3., 5.), fine = fbm(uv * 40. + 1., 40.);
      col = mix(vec3(.028, .029, .032), vec3(.098, .096, .093), n * .65 + fine * .35);
      // Oxidised iron staining and pale mineral crust in sheltered hollows.
      col = mix(col, vec3(.092, .066, .05), smoothstep(.55, .85, fbm(uv * 3. + 9., 3.)) * .3);
      col = mix(col, vec3(.2, .185, .15), smoothstep(.62, .8, fbm(uv * 7. + 4., 7.)) * smoothstep(.2, .5, h) * .4);
      col *= .74 + .36 * smoothstep(.05, .55, h);
    } else if (uMode == 2) {
      vec4 c = brickCell(uv); float rnd = hash(c.zw), rnd2 = hash(c.zw + 2.7);
      col = mix(vec3(.07, .072, .076), vec3(.165, .162, .155), rnd) * (.72 + .5 * fbm(uv * 10., 10.));
      col = mix(col, col * vec3(1.16, .98, .82), step(.7, rnd2) * .5);
      // Soot runs down from the top joint of each course, ash packs the joints.
      col *= 1. - .35 * smoothstep(.55, 1., c.y) * fbm(vec2(uv.x * 40., uv.y * 4.), 4.);
      col *= .78 + .4 * fbm(uv * 26. + 5., 26.);
      col = mix(vec3(.04, .038, .036), col, smoothstep(.03, .16, h));
    } else {
      float plank = hash(vec2(floor(uv.y * 4.), 1.));
      float g = fbm(vec2(uv.x * 3., uv.y * 60.), 3.);
      col = mix(vec3(.07, .05, .034), vec3(.2, .15, .1), g * .65 + plank * .35);
      // Sun-bleached, silvered fibres on the raised grain.
      col = mix(col, vec3(.21, .2, .185), smoothstep(.45, .8, h) * .45);
      col *= .5 + .5 * smoothstep(.0, .35, h);
    }
    gl_FragColor = vec4(col, ao);
  } else {
    float e = uTexel * (uMode == 1 ? 1.5 : 1.);
    float hx = H(uv + vec2(e, 0.)) - H(uv - vec2(e, 0.)), hy = H(uv + vec2(0., e)) - H(uv - vec2(0., e));
    float k = uMode == 1 ? 3.8 : uMode == 3 ? 5.5 : 3.2;
    vec3 n = normalize(vec3(-hx * k / (2. * e) * .02, -hy * k / (2. * e) * .02, 1.));
    float rough = uMode == 1 ? mix(.97, .74, h) : uMode == 3 ? mix(.96, .8, h) : mix(.94, .78, h);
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

// Photo-scanned replacements packed by tools/terrain.py: A = albedo + occlusion, N = normal xy + roughness + height.
const scanUrls = {
  rockA: new URL('../../assets/terrain/rockA.webp', import.meta.url), rockN: new URL('../../assets/terrain/rockN.webp', import.meta.url),
  brickA: new URL('../../assets/terrain/brickA.webp', import.meta.url), brickN: new URL('../../assets/terrain/brickN.webp', import.meta.url),
  woodA: new URL('../../assets/terrain/woodA.webp', import.meta.url), woodN: new URL('../../assets/terrain/woodN.webp', import.meta.url),
};
let scans = null;
export async function loadScans() {
  try {
    const entries = await Promise.all(Object.entries(scanUrls).map(async ([name, href]) => {
      const response = await fetch(href);
      if (!response.ok) throw new Error('Terrain texture HTTP ' + response.status);
      return [name, await createImageBitmap(await response.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })];
    }));
    scans = Object.fromEntries(entries);
  } catch (e) { console.warn('Scanned terrain textures unavailable, using generated ones.', e); scans = null; }
}
// Replace the generated sets in place. Call before any surfaceMaterial is created.
export function applyScans(tex) {
  if (!scans) return false;
  for (const [name, bitmap] of Object.entries(scans)) {
    const t = new THREE.Texture(bitmap);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; t.premultiplyAlpha = false;
    t.colorSpace = name.endsWith('A') ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
    tex[name] = t;
  }
  return true;
}

// Shared uniforms (lava level, glow, time) so the whole world reacts to the Eruption.
export const worldUniforms = {
  uFloor: { value: new THREE.Color() }, uCoverage: { value: 0 },
  uLava: { value: 0 }, uLavaGlow: { value: 1 }, uTime: { value: 0 }, uAsh: { value: 0 },
  uLavaColor: { value: new THREE.Color(1.0, 0.32, 0.06) },
  uSea: { value: 0 },      // 0 lava, 1 water (Sunlit Harbor)
};

/**
 * kind: 'rock' | 'brick' | 'wood'. space: 'world' or 'object' (object keeps bricks aligned to rotated meshes).
 * stretch elongates the side projections vertically, which turns the fracture pattern into cliff jointing.
 */
export function surfaceMaterial(tex, { kind = 'rock', space = 'world', scale = 0.25, tint = 0xffffff, ash = 0, glow = 1, cracks = 1, metal = 0, rough = 1, sway = false, stretch = 1, bump = 0.8, bumpTop = bump } = {}) {
  const A = tex[kind + 'A'], N = tex[kind + 'N'];
  const m = new THREE.MeshStandardMaterial({ color: tint, roughness: rough, metalness: metal, envMapIntensity: 0.85 });
  m.userData.terrain = true;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, worldUniforms, { tWeather: { value: tex.flow }, tContact: { value: tex.contact }, tA: { value: A }, tN: { value: N }, uScale: { value: scale }, uAshAmt: { value: ash }, uGlowAmt: { value: glow }, uCracks: { value: cracks }, uStretch: { value: stretch }, uBump: { value: new THREE.Vector2(bump, bumpTop) } });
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
uniform sampler2D tWeather; uniform vec3 uFloor; uniform float uCoverage;
uniform sampler2D tContact; uniform sampler2D tA; uniform sampler2D tN; uniform float uScale, uAshAmt, uGlowAmt, uCracks, uStretch, uLava, uLavaGlow, uTime, uAsh; uniform vec3 uLavaColor; uniform vec2 uBump;
vec4 triA; vec4 triN; vec3 triW; vec2 triX, triY, triZ;
void triplanar(){
  vec3 n = normalize(vTN); vec3 w = pow(abs(n), vec3(4.)); w /= (w.x + w.y + w.z);
  vec3 p = vTP * uScale; vec2 side = vec2(1., uStretch);
  #ifdef SIMPLE_SURFACE
    // Dominant-axis projection on the mobile path, two texture fetches.
    vec2 st = w.y >= max(w.x, w.z) ? p.xz : (w.x > w.z ? p.zy : p.xy) * side;
    triA = texture2D(tA, st);
    triN = texture2D(tN, st);
    triX = triY = triZ = triN.xy * 2. - 1.;
  #else
    vec4 ax = texture2D(tA, p.zy * side), ay = texture2D(tA, p.xz), az = texture2D(tA, p.xy * side);
    vec4 nx = texture2D(tN, p.zy * side), ny = texture2D(tN, p.xz), nz = texture2D(tN, p.xy * side);
    triA = ax * w.x + ay * w.y + az * w.z; triN = nx * w.x + ny * w.y + nz * w.z;
    triX = nx.xy * 2. - 1.; triY = ny.xy * 2. - 1.; triZ = nz.xy * 2. - 1.;
    // One low-frequency fetch breaks up the tile repeat across a whole island.
    float macro = texture2D(tN, vWP.xz * uScale * .137 + vWP.y * uScale * .09).a;
    triA.rgb *= .76 + .6 * macro;
  #endif
  triW = w;
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
  triplanar();
  vec3 wn = normalize(vWN);
  diffuseColor.rgb *= triA.rgb;
  float shade = texture2D(tContact, vWP.xz / 128. + .5).r;
  diffuseColor.rgb *= mix(1., shade, smoothstep(.56, .96, wn.y));
  // Bedding layers show on the cliff faces of world-space rock.
  if (uStretch < 1. && wn.y < .85) {
    float bed = sin(vWP.y * 2.9 + sin(vWP.y * 1.1 + vWP.x * .13 + vWP.z * .11) * 2.3 + triN.a * 3.);
    diffuseColor.rgb *= mix(.64 + .1 * bed, 1., smoothstep(.35, .85, wn.y));
  }
  // Fallen ash settles in the hollows of upward faces.
  float ashMask = smoothstep(.55, .95, wn.y) * smoothstep(.62, .3, triN.a + (.5 - uAshAmt) * .6) * (uAshAmt + uAsh * .5) * 1.6;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.155, .147, .138) * (.7 + .6 * triN.a), clamp(ashMask, 0., .9));
  // Moss, sand or snow settles unevenly into seams and shaded margins.
  if (uCoverage > 0. && uCracks > 0.) {
    vec2 weather = texture2D(tWeather, vWP.xz * .041 + vWP.y * .017).rg;
    float amount = .46 * weather.x + .25 * weather.y + .29 * (1. - triN.a);
    float deposited = smoothstep(.42, .65, amount + .13 * (1. - shade) + .21 * (uCoverage - .65));
    float cover = deposited * mix(.14, 1., smoothstep(.15, .95, wn.y)) * uCoverage;
    vec3 grain = uFloor * (.32 + triN.a * .96) * triA.a * shade;
    diffuseColor.rgb = mix(diffuseColor.rgb * vec3(1.26, 1.32, 1.18), grain, cover * (1. - .45 * uAsh));
  }
  // Scorched and soot-stained just above the lava.
  float scorch = 1. - smoothstep(uLava + .2, uLava + 3.2, vWP.y);
  diffuseColor.rgb *= 1. - .55 * scorch * uCracks;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor *= triN.b;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    vec3 n0 = normalize(vTN);
    vec3 pn = normalize(n0 + triW.x * vec3(0., triX.y, triX.x) * sign(n0.x) + triW.y * vec3(triY.x, 0., triY.y) + triW.z * vec3(triZ.x, triZ.y, 0.) * sign(n0.z));
    pn = normalize(mix(n0, pn, mix(uBump.x, uBump.y, smoothstep(.6, .95, n0.y))));
    ${obj ? 'pn = normalize(mat3(modelMatrix) * pn);' : ''}
    ${loc ? 'float cr = cos(vRot), sr = sin(vRot); pn = normalize(vec3(cr * pn.x + sr * pn.z, pn.y, -sr * pn.x + cr * pn.z));' : ''}
    normal = normalize((viewMatrix * vec4(pn, 0.)).xyz);
  }`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
  #ifdef SIMPLE_SURFACE
    // The mobile path has no environment map: stand in for its sky and haze light.
    reflectedLight.indirectDiffuse += diffuseColor.rgb * mix(vec3(.07, .055, .045), vec3(.115, .112, .12), .5 + .5 * wn.y);
  #endif
  reflectedLight.indirectDiffuse *= triA.a; reflectedLight.indirectSpecular *= triA.a;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    // Light from the lava lake: reflected by the albedo, strongest on faces
    // that look down at it and fading with height.
    float above = max(0., vWP.y - uLava);
    float facing = clamp(.42 - wn.y * .58, 0., 1.);
    float bounce = facing * exp(-above * .42);
    totalEmissiveRadiance += uLavaColor * diffuseColor.rgb * bounce * 1.9 * uGlowAmt * uLavaGlow;
    // Fractures still glow within a couple of metres of the surface.
    float crack = (1. - smoothstep(.1, .19, triN.a)) * scorch * scorch * uCracks;
    float pulse = .7 + .3 * sin(uTime * 1.7 + vWP.x * .3 + vWP.z * .2);
    totalEmissiveRadiance += uLavaColor * 4.5 * crack * pulse * uLavaGlow;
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
