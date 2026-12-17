// Lava sea, volcanic dusk sky (also used as the PBR environment), distant volcano + caldera rim.
import * as THREE from 'three';
import { worldUniforms } from './materials.js';

const NOISE = `
float hs(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hs(i), hs(i+vec2(1,0)), f.x), mix(hs(i+vec2(0,1)), hs(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a * vn(p); p = p * 2.03 + 1.7; a *= .5; } return s; }
`;

export function createLava(flow) {
  const seg = 32;
  const geo = new THREE.PlaneGeometry(900, 900, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uWave: { value: 1 } }]),
    fog: true,
    vertexShader: `
uniform float uTime; uniform float uWave; varying vec3 vWP;
#include <fog_pars_vertex>
void main(){
  vec3 p = position;
  float d = length(p.xz);
  p.y += uWave * (sin(p.x * .21 + uTime * .7) * .12 + cos(p.z * .17 - uTime * .5) * .1) * (1.-smoothstep(60., 400., d));
  vec4 wp = modelMatrix * vec4(p, 1.); vWP = wp.xyz;
  vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`,
    fragmentShader: `
uniform float uTime, uLavaGlow;
uniform sampler2D tFlow;
varying vec3 vWP;
#include <fog_pars_fragment>
void main(){
  vec2 p = vWP.xz * .022;
  vec2 flow = vec2(.003, .0018) * uTime;
  vec2 warp = texture2D(tFlow, p * .43 - flow).rg;
  vec4 crust = texture2D(tFlow, p + warp * .17 + flow);
  vec4 detail = texture2D(tFlow, p * 2.37 - warp * .09 + flow.yx);
  float heat = crust.r * .7 + detail.g * .3;
  float river = smoothstep(.53, .73, warp.x * .7 + crust.g * .3);
  float crack = max(crust.b, detail.b * smoothstep(.44,.74,heat));
  float edge = clamp(crack + river, 0., 1.);
  float pulse = .89 + .11 * sin(uTime * 1.5 + heat * 12.);
  vec3 hot = mix(vec3(1.7,.13,.008), vec3(6.,2.,.22), smoothstep(.42,.86,heat + crack*.15));
  vec3 cool = vec3(.012,.009,.023) + vec3(.23,.035,.016) * heat * heat;
  cool += vec3(.77,.067,.005) * river;
  vec3 col = mix(cool, hot * pulse * uLavaGlow, edge);
  gl_FragColor = vec4(col, 1.);
  #include <fog_fragment>
}`,
  });
  Object.assign(mat.uniforms, { tFlow: { value: flow }, uTime: worldUniforms.uTime, uLavaGlow: worldUniforms.uLavaGlow });
  const mesh = new THREE.Mesh(geo, mat);
  // Fill only the pixels left uncovered by opaque geometry.
  mesh.renderOrder = 1;
  return mesh;
}

export const skyUniforms = { uTime: worldUniforms.uTime, uEruption: { value: 0 }, uSunDir: { value: new THREE.Vector3(-0.72, 0.32, -0.68).normalize() } };
export function createSky(flow) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { ...skyUniforms, tFlow: { value: flow } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position = p.xyww; }`,
    fragmentShader: `
uniform float uTime, uEruption; uniform vec3 uSunDir; varying vec3 vDir;
uniform sampler2D tFlow;
void main(){
  vec3 d = normalize(vDir);
  float h = max(d.y,0.);
  float s = max(0., dot(d, uSunDir));
  vec3 zen = mix(vec3(.016,.046,.17), vec3(.08,.014,.062), uEruption);
  vec3 mid = mix(vec3(.13,.145,.36), vec3(.45,.069,.047), uEruption);
  vec3 horizon = mix(vec3(1.74,.49,.11),vec3(2.1,.26,.046),uEruption);
  vec3 col = mix(horizon, mid, smoothstep(.035,.32,h));
  col = mix(col, zen, smoothstep(.28,.8,h));
  // Layered ash catches the low sun. A second, offset sample creates the
  // illuminated edges without marching a volume on mobile.
  vec2 uv = d.xz * .078 / (.17 + h);
  vec2 wind = vec2(.0017, .0006) * uTime;
  vec2 w = texture2D(tFlow, uv + wind).rg;
  uv += .026*w;
  vec2 n = texture2D(tFlow, uv*1.8 - wind).rg;
  float mass = w.g * .53 + n.r * .32 + .15 * texture2D(tFlow, uv * 5. - wind).g;
  float cloud = smoothstep(.39,.59,mass) * smoothstep(.01,.17,h);
  float silver = max(0., texture2D(tFlow, uv*1.8-wind+.012*uSunDir.xz).r - n.r);
  vec3 body = mix(vec3(.044,.054,.16), vec3(.66,.26,.17), (1.-h)*.6 + .32*pow(s,4.));
  body *= .42 + 1.4 * (1.-mass);
  body += vec3(1.8,.69,.26) * (silver + .25*(1.-cloud)) * (.4 + pow(s,6.));
  col = mix(col, body, cloud);
  col += (1.-.79*cloud) * vec3(1.,.55,.24) * (pow(s,10.)*.75 + pow(s,130.)*1.8 + 6.*smoothstep(.9993,.99949,s));
  col += vec3(.65,.143,.035) * pow(max(0.,dot(d,normalize(vec3(-.55,.22,-.83)))),24.) * (1.+3.*uEruption);
  gl_FragColor = vec4(col,1.);
}`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(700, 32, 16), mat);
  sky.frustumCulled = false; sky.renderOrder = 2;
  return sky;
}

// Environment map rendered from the procedural sky (HDRI-style IBL matched to the dusk).
export function skyEnvironment(renderer, flow) {
  const pm = new THREE.PMREMGenerator(renderer);
  const scene = new THREE.Scene();
  const sky = createSky(flow); sky.scale.setScalar(0.1);
  scene.add(sky);
  const lava = new THREE.Mesh(new THREE.CircleGeometry(60, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.5, 0.08) }));
  lava.rotation.x = -Math.PI / 2; lava.position.y = -12; scene.add(lava);
  const rt = pm.fromScene(scene, 0.02);
  pm.dispose(); sky.geometry.dispose(); sky.material.dispose(); lava.geometry.dispose(); lava.material.dispose();
  return rt;
}

// Distant volcano and the caldera's cliff ring framing the arena.
export function createBackdrop(flow) {
  const g = new THREE.Group();
  const rand = mulberry(77);
  // Caldera rim: displaced ring of cliffs.
  const ring = new THREE.CylinderGeometry(175, 205, 70, 240, 5, true);
  const p = ring.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = Math.atan2(v.z, v.x), h = (v.y + 35) / 70;
    const n = Math.sin(a * 7) * 6 + Math.sin(a * 17 + 1.3) * 3 + Math.sin(a * 43) * 1.2 + (rand() - .5) * 1.5;
    const top = 1 + 0.35 * Math.sin(a * 3 + .5) + .2 * Math.sin(a * 9);
    v.y = (h * 57 - 31) * top + 4 + h*h*(n*1.12 + (rand()-.5)*8.);
    const k = 1 + (n / 180) * (0.4 + h);
    v.x *= k; v.z *= k;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  ring.computeVertexNormals();
  // The cliff band is always distant. Fake aerial perspective by height
  // instead of running a close-up rock material through exponential fog.
  const rim = new THREE.Mesh(ring, new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { tFlow: { value: flow }, uEruption: skyUniforms.uEruption },
    vertexShader: `varying vec3 vP; varying vec3 vN;
      void main() { vP=position; vN=normal; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec3 vP; varying vec3 vN;
      uniform sampler2D tFlow; uniform float uEruption;
      void main(){
        float a = atan(vP.z,vP.x);
        vec2 ridge = texture2D(tFlow, vec2(a * 1.91, vP.y * .008)).rg;
        float key = max(0., dot(normalize(-vN), normalize(vec3(-.62,.25,-.64))));
        vec3 rock = mix(vec3(.025,.023,.071),vec3(.26,.094,.097),key);
        rock *= .32 + ridge.r * 1.15 + .4*ridge.g;
        vec3 mist = mix(vec3(.63,.199,.098),vec3(.2,.082,.14),smoothstep(1.,18.,vP.y));
        vec3 col = mix(mist, rock, smoothstep(-6.,30.,vP.y+ridge.r*12.));
        gl_FragColor = vec4(col * mix(vec3(1.),vec3(1.8,.7,.53),uEruption),1.);
      }`,
  }));
  rim.receiveShadow = false; rim.castShadow = false;
  g.add(rim);
  // Volcano cone with a glowing crater and lava rivers.
  const cone = new THREE.CylinderGeometry(12, 114, 144, 72, 12, true);
  const sinRidge = (a, t) => (Math.sin(a * 8) + .7 * Math.sin(a * 13)) * 2.8 * t;
  const cp = cone.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    v.fromBufferAttribute(cp, i);
    const a = Math.atan2(v.z, v.x), t = (v.y + 72) / 144;
    const k = 1 + (Math.sin(a * 11) * .04 + Math.sin(a * 29 + v.y * .05) * .02) * (1 - t);
    v.y += sinRidge(a, t);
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
  float t = (vP.y + 72.) / 144.; float a = atan(vP.z, vP.x);
  vec3 rock = vec3(.07, .045, .052) * (.1 + 1.4 * fbm(vec2(a * 20., vP.y * .08)));
  float river = smoothstep(.93, .99, sin(a * 9. + fbm(vec2(a * 4., vP.y * .03)) * 6.)) * smoothstep(.3, .94, t) * smoothstep(.0, .3, t);
  float flow = .6 + .4 * fbm(vec2(a * 30., vP.y * .2 + uTime * .8));
  vec3 col = rock + vec3(4., .9, .1) * river * flow * uLavaGlow;
  col += vec3(2.5, .5, .05) * smoothstep(.956, 1., t) * (.6 + .4 * sin(uTime * 2. + a * 5.)) * uLavaGlow;
  gl_FragColor = vec4(col, 1.);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(.19,.083,.15), .37);
}`,
  });
  const volcano = new THREE.Mesh(cone, volcanoMat);
  volcano.position.set(-145, 11, -237);
  g.add(volcano);
  return g;
}
export function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
