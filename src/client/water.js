// Sunlit Harbor: a sea of water instead of lava, green coastal hills and moored ships.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { worldUniforms } from './materials.js';
import { HAZE, skyUniforms, mulberry } from './lavaSky.js';

// Same footprint and interface as the lava lake (material.uniforms.uWave, renderOrder), so the rising
// tide, the kill depth and the quality switch work unchanged.
export function createWater(flow) {
  const geo = new THREE.PlaneGeometry(900, 900, 96, 96);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uWave: { value: 1 } }]),
    fog: true,
    vertexShader: `
uniform float uTime, uWave; varying vec3 vWP;
#include <fog_pars_vertex>
void main(){
  vec3 p = position;
  float calm = 1. - smoothstep(120., 420., length(p.xz));
  p.y += uWave * calm * (sin(p.x * .11 + uTime * .8) * .1 + sin(p.z * .16 - uTime * .62 + p.x * .05) * .08 + sin((p.x + p.z) * .31 + uTime * 1.3) * .03);
  vec4 wp = modelMatrix * vec4(p, 1.); vWP = wp.xyz;
  vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`,
    fragmentShader: `
uniform float uTime, uEruption; uniform sampler2D tFlow; uniform vec3 uSunDir, uZenith, uHaze, uSunColor;
varying vec3 vWP;
#include <fog_pars_fragment>
// Three layers of drifting ripples; the flow tile is seamless.
float height(vec2 q){
  return texture2D(tFlow, q * .043 + vec2(.012, .007) * uTime).r
       + .55 * texture2D(tFlow, q * .117 - vec2(.016, -.011) * uTime).g
       + .28 * texture2D(tFlow, q * .33 + vec2(-.024, .029) * uTime).r;
}
vec3 skyColor(vec3 r){
  float up = clamp(r.y, 0., 1.);
  vec3 c = mix(mix(uHaze, uZenith, .3), uZenith * .92, pow(up, .5));
  // Soft cloud banks, read from the same tile along the reflected ray.
  vec2 cu = r.xz / (r.y + .28) * .11 + vec2(.004, .002) * uTime;
  float cloud = smoothstep(.5, .74, texture2D(tFlow, cu).r * .6 + texture2D(tFlow, cu * 2.7).g * .4);
  return mix(c, vec3(1.02, .99, .95), cloud * .75 * smoothstep(.02, .3, up));
}
void main(){
  vec2 p = vWP.xz;
  float dist = length(cameraPosition - vWP);
  float e = .32 + dist * .004, k = 1.25 / (1. + dist * .006);          // ripples flatten toward the horizon
  float h0 = height(p);
  vec3 n = normalize(vec3((height(p - vec2(e, 0.)) - height(p + vec2(e, 0.))) * k, 1., (height(p - vec2(0., e)) - height(p + vec2(0., e))) * k));
  vec3 v = normalize(cameraPosition - vWP);
  float fres = .02 + .98 * pow(1. - max(dot(n, v), 0.), 5.);
  vec3 r = reflect(-v, n); r.y = abs(r.y);
  vec3 sky = skyColor(r);
  // Body colour: turquoise over the shallows around the arena, deep blue outside the harbour.
  float deep = smoothstep(35., 190., length(p));
  vec3 body = mix(vec3(.008, .17, .19), vec3(.003, .04, .1), deep);
  body *= .72 + .5 * max(dot(n, normalize(uSunDir)), 0.);                           // sunlit faces of the ripples
  body += vec3(.0, .09, .075) * smoothstep(1.05, 1.5, h0) * (1. - deep * .6);       // light through the crests
  float sunDot = max(dot(r, normalize(uSunDir)), 0.);
  vec3 sun = uSunColor * (pow(sunDot, 380.) * 30. + pow(sunDot, 38.) * .7);
  vec3 col = mix(body, sky, fres) + sun;
  // Thin foam lines drifting with the swell.
  vec4 cell = texture2D(tFlow, p * .031 + vec2(.006, -.004) * uTime);
  float foam = (1. - smoothstep(.0, .014, cell.b)) * smoothstep(.55, .85, texture2D(tFlow, p * .09 - vec2(.01) * uTime).g) * (1. - deep);
  col = mix(col, vec3(.86, .93, .95), foam * .22);
  col = mix(col, col * vec3(1.05, .72, .6), uEruption * .5);
  gl_FragColor = vec4(col, 1.);
  #include <fog_fragment>
}`,
  });
  Object.assign(mat.uniforms, {
    tFlow: { value: flow }, uTime: worldUniforms.uTime, uSunDir: skyUniforms.uSunDir, uZenith: skyUniforms.uZenith, uHaze: { value: HAZE },
    uEruption: skyUniforms.uEruption, uSunColor: { value: new THREE.Color(1, .93, .8) },
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;
  return mesh;
}

// Coastal hills around the bay with one tall rock, forest on the slopes and a town at the waterline.
export function createCoast(flow) {
  const rand = mulberry(311), table = Array.from({ length: 256 }, () => rand());
  const ridge = (a, freq) => { const x = ((a / (Math.PI * 2) + 1) % 1) * freq, i = Math.floor(x), t = x - i, s = t * t * (3 - 2 * t); return table[(i % freq) * 7 % 256] * (1 - s) + table[((i + 1) % freq) * 7 % 256] * s; };
  const geo = new THREE.CylinderGeometry(205, 300, 1, 220, 10, true), p = geo.attributes.position, v = new THREE.Vector3();
  const peak = -2.2;                                                         // bearing of the tall rock
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = Math.atan2(v.z, v.x), t = v.y + .5;                              // t: 0 shore (outer, low) -> 1 crest (inner radius is the top ring)
    const roll = ridge(a, 7) * .55 + ridge(a + 1, 17) * .3 + ridge(a + 2, 41) * .15;
    const d = Math.atan2(Math.sin(a - peak), Math.cos(a - peak)), rock = Math.exp(-d * d / .012);
    const crest = 16 + 52 * roll + 135 * rock;
    // The slope rises away from the bay: swap the radii so the shore is the near edge.
    const radius = 215 + 85 * t + 12 * ridge(a + 3, 29) * t;
    const y = -3 + crest * Math.sin(Math.min(1, t * 1.08) * Math.PI * .5) ** (1.25 - .5 * rock);
    p.setXYZ(i, Math.cos(a) * radius, y, Math.sin(a) * radius);
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { tFlow: { value: flow }, uSunDir: skyUniforms.uSunDir, uHaze: { value: HAZE }, uEruption: skyUniforms.uEruption },
    vertexShader: `varying vec3 vP; varying vec3 vN; void main(){ vP = position; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `varying vec3 vP; varying vec3 vN; uniform sampler2D tFlow; uniform vec3 uSunDir, uHaze; uniform float uEruption;
float hash(vec2 q){ return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
void main(){
  float a = atan(vP.z, vP.x);
  vec3 n = normalize(vN); if (n.y < 0.) n = -n;
  vec4 big = texture2D(tFlow, vec2(a * 1.9, vP.y * .012)), fine = texture2D(tFlow, vec2(a * 11., vP.y * .06));
  n = normalize(n + vec3(0., (fine.r - .5) * .6, 0.));
  float steep = 1. - n.y;
  vec3 grass = mix(vec3(.17, .33, .07), vec3(.36, .47, .13), big.g), forest = vec3(.035, .13, .05) * (.6 + .8 * fine.g);
  vec3 albedo = mix(grass, forest, smoothstep(.42, .62, big.r + fine.r * .25));
  albedo = mix(albedo, vec3(.42, .36, .3) * (.6 + .7 * fine.r), smoothstep(.62, .8, steep + (fine.g - .5) * .2));      // bare rock where it is steep
  // Town: pale walls and clay roofs packed along the shore, thinning up the slope.
  vec2 cell = vec2(a * 430., vP.y * 1.7), id = floor(cell), f = fract(cell);
  float lot = step(hash(id), .34 * (1. - smoothstep(3., 22., vP.y))) * step(.15, f.x) * step(f.x, .85) * step(.1, f.y) * step(vP.y, 30.) * step(1.5, vP.y);
  vec3 house = f.y > .68 ? vec3(.5, .21, .12) : mix(vec3(.7, .67, .6), vec3(.62, .53, .42), hash(id + 3.1));
  albedo = mix(albedo, house, lot);
  float key = max(dot(n, normalize(uSunDir)), 0.);
  vec3 col = albedo * (vec3(.38, .47, .6) + vec3(2.5, 2.25, 1.85) * key);
  // Aerial perspective: distant land takes the colour of the air.
  float air = mix(.5, .24, smoothstep(0., 90., vP.y));
  col = mix(col, uHaze * 1.05, air);
  gl_FragColor = vec4(mix(col, col * vec3(.95, .68, .55), uEruption), 1.);
}`,
  }));
  mesh.frustumCulled = false;
  return mesh;
}

const harborUrl = new URL('../../assets/harbor.glb', import.meta.url);
let shipPromise = null;
// Moored ships ride at anchor around the arena. The model loads the first time the harbour is built.
export function mooredShips(root, level) {
  const ships = [], spots = [[128, 82, 2.3, 1.1], [-146, 46, -.6, 1], [-84, -138, 1.1, 1.2], [118, -112, -2.2, .95], [14, 168, .3, 1.25]];
  shipPromise ??= new GLTFLoader().loadAsync(harborUrl.href).then((g) => g.scene, (e) => { console.warn('Harbour ship unavailable', e); shipPromise = null; return null; });
  shipPromise.then((scene) => {
    if (!scene || !root.parent) return;
    const size = new THREE.Box3().setFromObject(scene).getSize(new THREE.Vector3()), fit = 30 / Math.max(size.x, size.z, 1e-3);
    spots.forEach(([x, z, yaw, scale], i) => {
      const ship = scene.clone(true);
      ship.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; o.userData.sharedAsset = true; } });
      ship.scale.setScalar(fit * scale); ship.position.set(x, level, z); ship.rotation.y = yaw;
      ship.userData.float = { x, z, yaw, phase: i * 1.7 };
      root.add(ship); ships.push(ship);
    });
  });
  return (t, lavaLevel) => {
    for (const s of ships) {
      const f = s.userData.float;
      s.position.y = lavaLevel + Math.sin(t * .7 + f.phase) * .12 - .15;
      s.rotation.set(Math.sin(t * .55 + f.phase) * .018, f.yaw, Math.sin(t * .43 + f.phase * 1.3) * .03);
    }
  };
}
