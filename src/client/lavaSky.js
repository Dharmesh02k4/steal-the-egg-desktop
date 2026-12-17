// Lava sea, volcanic dusk sky (also used as the PBR environment), distant volcano + caldera rim.
import * as THREE from 'three';
import { worldUniforms } from './materials.js';

const NOISE = `
float hs(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 hs2(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hs(i), hs(i+vec2(1,0)), f.x), mix(hs(i+vec2(0,1)), hs(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a * vn(p); p = p * 2.03 + 1.7; a *= .5; } return s; }
vec2 vor(vec2 x){ vec2 i = floor(x), f = fract(x); float d1 = 8., d2 = 8.;
  for (int y = -1; y <= 1; y++) for (int xx = -1; xx <= 1; xx++){ vec2 g = vec2(float(xx), float(y)); vec2 o = hs2(i + g);
    float d = length(g + o - f); if (d < d1){ d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
  return vec2(d1, d2 - d1); }
`;

export function createLava(quality) {
  const seg = quality === 'low' ? 32 : 64;
  const geo = new THREE.PlaneGeometry(900, 900, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uWave: { value: quality === 'low' ? 0 : 1 } }]),
    fog: true,
    vertexShader: `
uniform float uTime; uniform float uWave; varying vec3 vWP;
#include <fog_pars_vertex>
void main(){
  vec3 p = position;
  float d = length(p.xz);
  p.y += uWave * (sin(p.x * .21 + uTime * .7) * .12 + cos(p.z * .17 - uTime * .5) * .1) * smoothstep(400., 60., d);
  vec4 wp = modelMatrix * vec4(p, 1.); vWP = wp.xyz;
  vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`,
    fragmentShader: `
uniform float uTime, uLavaGlow, uAsh; uniform vec3 uLavaColor; varying vec3 vWP;
#include <fog_pars_fragment>
${NOISE}
void main(){
  vec2 p = vWP.xz;
  vec2 flow = vec2(uTime * .035, uTime * .02);
  vec2 warp = vec2(fbm(p * .045 + flow), fbm(p * .045 - flow.yx + 4.3));
  vec2 q = p * .19 + warp * 2.6 + flow * 5.;
  vec2 v = vor(q), v2 = vor(q * 2.3 + 7.1);
  float heat = fbm(p * .08 + warp * 2. - flow * 6.);
  // Cooled crust plates drift on the flow; bright lava shows in thin cracks and hot rivers.
  float crack = 1. - smoothstep(.0, .06 + .05 * heat, v.y);
  float fine = (1. - smoothstep(.0, .035, v2.y)) * .5;
  float river = smoothstep(.6, .8, fbm(p * .028 + warp * 1.4 + flow * 2.));
  float hotMask = clamp(max(max(crack, fine * (1. - crack)), river), 0., 1.);
  float pulse = .85 + .15 * sin(uTime * 1.3 + heat * 8.);
  vec3 hot = mix(vec3(2.4, .42, .04), vec3(5.2, 1.8, .34), smoothstep(.5, .9, heat) * (.4 + .6 * crack)) * pulse * uLavaGlow;
  float shade = fbm(q * 2.1 + 3.);
  vec3 cool = mix(vec3(.016, .009, .008), vec3(.07, .03, .018), shade);
  cool += vec3(.35, .05, .01) * pow(1. - smoothstep(.0, .22, v.y), 2.) * uLavaGlow * .5;
  vec3 col = mix(cool, hot, hotMask);
  gl_FragColor = vec4(col, 1.);
  #include <fog_fragment>
}`,
  });
  Object.assign(mat.uniforms, { uTime: worldUniforms.uTime, uLavaGlow: worldUniforms.uLavaGlow, uAsh: worldUniforms.uAsh, uLavaColor: worldUniforms.uLavaColor });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -1;
  return mesh;
}

export const skyUniforms = { uTime: worldUniforms.uTime, uEruption: { value: 0 }, uSunDir: { value: new THREE.Vector3(-0.72, 0.1, -0.68).normalize() } };
export function createSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyUniforms,
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position = p.xyww; }`,
    fragmentShader: `
uniform float uTime, uEruption; uniform vec3 uSunDir; varying vec3 vDir;
${NOISE}
void main(){
  vec3 d = normalize(vDir); float y = d.y;
  vec3 zen = mix(vec3(.035, .04, .09), vec3(.05, .012, .01), uEruption);
  vec3 mid = mix(vec3(.22, .09, .13), vec3(.28, .04, .02), uEruption);
  vec3 hor = mix(vec3(1.1, .38, .14), vec3(1.4, .22, .05), uEruption);
  vec3 col = mix(hor, mid, smoothstep(-.02, .18, y));
  col = mix(col, zen, smoothstep(.15, .7, y));
  col = mix(col, vec3(.6, .14, .05) * (1. + uEruption), smoothstep(.02, -.25, y));
  float s = max(0., dot(d, uSunDir));
  col += vec3(2.6, 1.1, .45) * pow(s, 400.) * (1. - uEruption * .8) + vec3(.9, .35, .12) * pow(s, 8.) * .5;
  // Ash clouds drifting across the dusk.
  vec2 uv = d.xz / max(.08, y + .15);
  float c = fbm(uv * 1.3 + vec2(uTime * .006, uTime * .003));
  float c2 = fbm(uv * 3.1 - vec2(uTime * .01, 0.));
  float cloud = smoothstep(.42, .8, c * .7 + c2 * .4) * smoothstep(-.05, .25, y);
  vec3 cc = mix(vec3(.11, .05, .05), vec3(.5, .18, .1), pow(s, 3.) + .25 * smoothstep(.3, -.05, y));
  col = mix(col, cc * (1. + uEruption * .6), cloud * (.85 + uEruption * .15));
  // Volcano glow on the horizon behind the caldera.
  vec3 vdir = normalize(vec3(-.55, .04, -.83));
  col += vec3(1.6, .35, .06) * pow(max(0., dot(d, vdir)), 22.) * (.6 + uEruption * 1.8);
  gl_FragColor = vec4(col, 1.);
}`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(700, 48, 24), mat);
  sky.frustumCulled = false; sky.renderOrder = -10;
  return sky;
}

// Environment map rendered from the procedural sky (HDRI-style IBL matched to the dusk).
export function skyEnvironment(renderer, prev) {
  const pm = new THREE.PMREMGenerator(renderer);
  const scene = new THREE.Scene();
  const sky = createSky(); sky.scale.setScalar(0.1);
  scene.add(sky);
  const lava = new THREE.Mesh(new THREE.CircleGeometry(60, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.5, 0.08) }));
  lava.rotation.x = -Math.PI / 2; lava.position.y = -12; scene.add(lava);
  const rt = pm.fromScene(scene, 0.02);
  prev?.dispose();
  pm.dispose(); sky.geometry.dispose(); sky.material.dispose(); lava.geometry.dispose(); lava.material.dispose();
  return rt;
}

// Distant volcano and the caldera's cliff ring framing the arena.
export function createBackdrop(rockMat) {
  const g = new THREE.Group();
  const rand = mulberry(77);
  // Caldera rim: displaced ring of cliffs.
  const ring = new THREE.CylinderGeometry(175, 205, 70, 160, 12, true);
  const p = ring.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = Math.atan2(v.z, v.x), h = (v.y + 35) / 70;
    const n = Math.sin(a * 7) * 6 + Math.sin(a * 17 + 1.3) * 3 + Math.sin(a * 43) * 1.2 + (rand() - .5) * 1.5;
    const top = 1 + 0.35 * Math.sin(a * 3 + .5) + .2 * Math.sin(a * 9);
    v.y = (h * 70 - 35) * top + 8;
    const k = 1 + (n / 180) * (0.4 + h);
    v.x *= k; v.z *= k;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  ring.computeVertexNormals();
  const rim = new THREE.Mesh(ring, rockMat); rim.material.side = THREE.DoubleSide;
  rim.receiveShadow = false; rim.castShadow = false;
  g.add(rim);
  // Volcano cone with a glowing crater and lava rivers.
  const cone = new THREE.ConeGeometry(160, 190, 96, 16, true);
  const cp = cone.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    v.fromBufferAttribute(cp, i);
    const a = Math.atan2(v.z, v.x), t = (v.y + 95) / 190;
    const k = 1 + (Math.sin(a * 11) * .04 + Math.sin(a * 29 + v.y * .05) * .02) * (1 - t);
    if (t > .92) v.y = 95 * .84 + (t - .92) * 30; // truncated top: crater
    cp.setXYZ(i, v.x * k, v.y, v.z * k);
  }
  cone.computeVertexNormals();
  const volcanoMat = new THREE.ShaderMaterial({
    uniforms: { uTime: worldUniforms.uTime, uLavaGlow: worldUniforms.uLavaGlow, ...THREE.UniformsLib.fog }, fog: true,
    vertexShader: `varying vec3 vP; varying vec3 vN;
#include <fog_pars_vertex>
void main(){ vP = position; vN = normal; vec4 mvPosition = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`,
    fragmentShader: `uniform float uTime, uLavaGlow; varying vec3 vP; varying vec3 vN;
#include <fog_pars_fragment>
${NOISE}
void main(){
  float t = (vP.y + 95.) / 190.; float a = atan(vP.z, vP.x);
  vec3 rock = vec3(.035, .028, .026) * (.6 + .6 * fbm(vec2(a * 20., vP.y * .08)));
  float river = smoothstep(.93, .99, sin(a * 9. + fbm(vec2(a * 4., vP.y * .03)) * 6.)) * smoothstep(.95, .4, t) * smoothstep(.0, .3, t);
  float flow = .6 + .4 * fbm(vec2(a * 30., vP.y * .2 + uTime * .8));
  vec3 col = rock + vec3(4., .9, .1) * river * flow * uLavaGlow;
  col += vec3(2.5, .5, .05) * smoothstep(.8, .92, t) * (.6 + .4 * sin(uTime * 2. + a * 5.)) * uLavaGlow;
  gl_FragColor = vec4(col, 1.);
  #include <fog_fragment>
}`,
  });
  const volcano = new THREE.Mesh(cone, volcanoMat);
  volcano.position.set(-260, 40, -420);
  g.add(volcano);
  return g;
}
export function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
