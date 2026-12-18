// Lava lake, hazy volcanic dusk sky (also used as the PBR environment), distant volcano + caldera rim.
import * as THREE from 'three';
import { worldUniforms } from './materials.js';

// Linear colour of the ash haze. Scene fog, the far lava and the distant cliffs all fade to it.
export const HAZE = new THREE.Color(0.34, 0.275, 0.235);
const SUN = new THREE.Vector3(-0.72, 0.32, -0.68).normalize();
const VOLCANO = new THREE.Vector3(-145, 11, -237);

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
  p.y += uWave * (sin(p.x * .21 + uTime * .5) * .09 + cos(p.z * .17 - uTime * .37) * .07) * (1.-smoothstep(60., 400., d));
  vec4 wp = modelMatrix * vec4(p, 1.); vWP = wp.xyz;
  vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`,
    // A lava lake is mostly cooled, dark crust. Plates drift apart over
    // incandescent seams, and a few upwelling zones tear the crust open.
    fragmentShader: `
uniform float uTime, uLavaGlow;
uniform sampler2D tFlow;
varying vec3 vWP;
#include <fog_pars_fragment>
void main(){
  vec2 p = vWP.xz * .0205;
  vec2 drift = vec2(.0021, .0012) * uTime;
  vec4 big = texture2D(tFlow, p * .29 - drift * .6);
  vec2 warp = big.rg - .5;
  vec4 plate = texture2D(tFlow, p + warp * .24 + drift);
  vec4 fine = texture2D(tFlow, p * 2.83 - warp * .13 + drift.yx * 1.9);
  float stir = uLavaGlow - 1.;
  float upwell = smoothstep(.46, .66, big.r * .62 + big.g * .38 + stir * .09);
  float seam = 1. - smoothstep(.0, .032 + .16 * upwell, plate.b);
  float under = 1. / (1. + plate.b * mix(16., 5., upwell)); under *= under;
  float seam2 = (1. - smoothstep(.0, .09, fine.b)) * smoothstep(.2, .75, upwell + under * .5);
  float heat = clamp(seam + seam2 * .7, 0., 1.);
  float temp = clamp(heat * (.55 + .45 * fine.g) + upwell * seam * .35, 0., 1.);
  float pulse = .9 + .1 * sin(uTime * 1.3 + big.g * 14.);
  // Blackbody ramp: dull red, orange, then yellow-white only at the hottest cores.
  vec3 molten = mix(vec3(.85, .07, .004), vec3(2.3, .5, .04), smoothstep(.15, .55, temp));
  molten = mix(molten, vec3(4.8, 1.9, .32), smoothstep(.66, 1., temp));
  vec3 crust = vec3(.0125, .0115, .011) * (.4 + 1.6 * fine.r) * (.65 + .7 * plate.a);
  crust += vec3(.36, .03, .003) * under * (.5 + .5 * fine.g);
  vec3 col = mix(crust, molten * pulse * (1. + .55 * stir), heat);
  gl_FragColor = vec4(col, 1.);
  // Incandescent seams shine through the haze further than the dark crust does.
  #ifdef USE_FOG
    float fogFactor = 1. - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor * mix(1., .55, heat));
  #endif
}`,
  });
  Object.assign(mat.uniforms, { tFlow: { value: flow }, uTime: worldUniforms.uTime, uLavaGlow: worldUniforms.uLavaGlow });
  const mesh = new THREE.Mesh(geo, mat);
  // Fill only the pixels left uncovered by opaque geometry.
  mesh.renderOrder = 2;
  return mesh;
}

export const skyUniforms = { uDay: { value: 0 }, uHaze: { value: HAZE }, uZenith: { value: new THREE.Color() }, uTime: worldUniforms.uTime, uEruption: { value: 0 }, uSunDir: { value: SUN.clone() } };
export function createSky(flow) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { ...skyUniforms, tFlow: { value: flow }, uVolcano: { value: VOLCANO.clone().setY(VOLCANO.y + 72) } },
    vertexShader: `varying vec3 vRay; void main(){ vec4 wp = modelMatrix * vec4(position, 1.); vRay = wp.xyz - cameraPosition; vec4 p = projectionMatrix * viewMatrix * wp; gl_Position = p.xyww; }`,
    fragmentShader: `
uniform float uDay, uTime, uEruption; uniform vec3 uHaze, uZenith, uSunDir, uVolcano; varying vec3 vRay;
uniform sampler2D tFlow;
void main(){
  vec3 d = normalize(vRay);
  float h = max(d.y, 0.), E = uEruption;
  float s = max(0., dot(d, uSunDir));
  float az = .5 + .5 * dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz));
  // Powers by repeated squaring: far cheaper than pow() on software and mobile GPUs.
  float az4 = az * az; az4 *= az4;
  float s2 = s * s, s4 = s2 * s2, s8 = s4 * s4, s32 = s8 * s8 * s8 * s8, s128 = s32 * s32 * s32 * s32;
  // Thin dusk air overhead, a dense ash layer at the horizon that warms toward the sun.
  vec3 zen = mix(vec3(.07, .108, .19), vec3(.028, .027, .033), E);
  vec3 mid = mix(vec3(.235, .245, .285), vec3(.115, .09, .08), E);
  vec3 hazeAway = mix(vec3(.345, .3, .27), vec3(.23, .15, .115), E);
  vec3 hazeSun = mix(vec3(1.1, .6, .28), vec3(.92, .42, .19), E);
  vec3 col = mix(mix(hazeAway, hazeSun, az4), mid, smoothstep(.0, .21, h));
  col = mix(col, zen, smoothstep(.12, .72, h));
  col += vec3(1., .5, .21) * (s4 * s2 * .26 + s32 * s8 * .7) * (1. - .45 * E);
  // Layered ash cloud. A second, offset sample lights the edges that face
  // the sun without marching a volume on mobile.
  vec2 uv = d.xz * .078 / (.17 + h);
  vec2 wind = vec2(.0017, .0006) * uTime;
  vec2 w = texture2D(tFlow, uv + wind).rg;
  uv += .026 * w;
  vec2 n = texture2D(tFlow, uv * 1.8 - wind).rg;
  float wisp = texture2D(tFlow, uv * 5. - wind).g;
  float mass = w.g * .53 + n.r * .32 + .15 * wisp;
  float cloud = smoothstep(.4 - .1 * E, .6 - .08 * E, mass) * smoothstep(.01, .17, h);
  float silver = max(0., texture2D(tFlow, uv * 1.8 - wind + .012 * uSunDir.xz).r - n.r);
  vec3 body = mix(vec3(.085, .083, .092), vec3(.52, .33, .22), (1. - h) * .5 * az + .3 * s4);
  body *= .5 + 1.15 * (1. - mass);
  body = mix(body, body * vec3(.7, .56, .5) + vec3(.12, .035, .01) * (1. - h), E);
  body += vec3(1.5, .8, .4) * (silver + .2 * (1. - cloud)) * (.22 + s4 * s2) * (1. - .5 * E);
  float daylight = uDay * (1. - .82 * E);
  vec3 clearSky = mix(uHaze, uZenith, smoothstep(.02, .54, h));
  col = mix(col, clearSky + vec3(1., .75, .4) * (.32 * az4 + 1.1 * s32), daylight);
  body = mix(body, uHaze * (.94 + .73 * (1. - mass)) + vec3(1., .9, .67) * (silver + .26 * s4), daylight);
  col = mix(col, body, cloud);
  col += (1. - .82 * cloud) * (1. - .6 * E) * vec3(1., .62, .3) * (s128 * 1.5 + 5. * smoothstep(.9993, .99949, s));
  // Eruption column: placed at the crater's real distance so it stays
  // attached to the cone as the camera moves around the arena.
  vec2 toV = uVolcano.xz - cameraPosition.xz; float dist = length(toV); vec2 fw = toV / dist;
  float f = max(dot(d.xz, fw), .02);
  vec3 P = cameraPosition + d * (dist / f);
  float py = (P.y - uVolcano.y) / 60., px = dot(P.xz - uVolcano.xz, vec2(-fw.y, fw.x)) / 60.;
  float yy = max(py, 0.);
  float width = .17 + (.34 + .22 * E) * sqrt(yy) * (.8 + .1 * yy);
  float qx = (px - .11 * yy * yy) / width;
  // The cloud layer's samples double as the column's billows: no extra fetches.
  float billow = n.g, curl = wisp;
  float dens = smoothstep(1.05, .2, abs(qx) + (billow - .5) * 1.2 + (curl - .5) * .55);
  dens *= smoothstep(-.06, .08, py) * (1. - smoothstep(2.4 + 2.2 * E, 4.2 + 2.6 * E, yy)) * step(.03, dot(d.xz, fw)) * (.72 + .28 * E);
  vec3 ash = mix(vec3(.04, .037, .038), vec3(.3, .2, .14), clamp(.5 + qx * .8 * sign(uSunDir.x * fw.y - uSunDir.z * fw.x) + (curl - .5), 0., 1.));
  ash += vec3(2.4, .55, .07) / (1. + 14. * yy * yy) * (.35 + 1.1 * E) * (.6 + .8 * curl);
  col = mix(col, ash, dens);
  float halo = 1. / (1. + 3. * (px * px + yy * yy)); col += vec3(.7, .15, .03) * halo * halo * (.25 + 1.4 * E) * step(.03, dot(d.xz, fw));
  gl_FragColor = vec4(col, 1.);
}`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(700, 32, 16), mat);
  sky.frustumCulled = false; sky.renderOrder = 3;
  return sky;
}

// Environment map rendered from the procedural sky (HDRI-style IBL matched to the dusk).
export function skyEnvironment(renderer, flow, size = 256) {
  const pm = new THREE.PMREMGenerator(renderer);
  const scene = new THREE.Scene();
  const sky = createSky(flow); sky.scale.setScalar(0.1);
  scene.add(sky);
  // Average radiance of the lake: mostly dark crust with glowing seams.
  const lava = new THREE.Mesh(new THREE.CircleGeometry(60, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.062, 0.02) }));
  lava.rotation.x = -Math.PI / 2; lava.position.y = -12; scene.add(lava);
  const rt = pm.fromScene(scene, .02, .1, 100, { size });
  pm.dispose(); sky.geometry.dispose(); sky.material.dispose(); lava.geometry.dispose(); lava.material.dispose();
  return rt;
}

// Distant volcano and the caldera's cliff ring framing the arena.
export function createBackdrop(flow) {
  const g = new THREE.Group();
  const rand = mulberry(77);
  // Smooth periodic ridge noise around the ring.
  const table = Array.from({ length: 256 }, () => rand());
  const ridge = (a, freq) => {
    const x = ((a / (Math.PI * 2) + 1) % 1) * freq, i = Math.floor(x), t = x - i, s = t * t * (3 - 2 * t);
    return table[(i % freq) * 7 % 256] * (1 - s) + table[((i + 1) % freq) * 7 % 256] * s;
  };
  // Caldera rim: displaced ring of cliffs.
  const ring = new THREE.CylinderGeometry(175, 205, 70, 240, 5, true);
  const p = ring.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = Math.atan2(v.z, v.x), h = (v.y + 35) / 70;
    const crest = ridge(a, 9) * .55 + ridge(a + 1, 23) * .28 + ridge(a + 2, 61) * .12 + ridge(a + 3, 120) * .05;
    const gully = ridge(a + 4, 37) * .6 + ridge(a + 5, 97) * .4;
    v.y = -27 + h * (38 + 46 * crest) + (h > .99 ? (gully - .5) * 9 + (rand() - .5) * 5 : 0);
    // Stepped terraces: the wall leans back in benches rather than one smooth slope.
    const bench = h + .12 * Math.sin(h * 14 + crest * 9);
    const k = 1 - (gully - .5) * .08 * (.3 + h) + (bench - h) * .1;
    v.x *= k; v.z *= k;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  ring.computeVertexNormals();
  // The cliff band is always distant. Fake aerial perspective by height
  // instead of running a close-up rock material through exponential fog.
  const rim = new THREE.Mesh(ring, new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { tFlow: { value: flow }, uEruption: skyUniforms.uEruption, uSunDir: skyUniforms.uSunDir, uHaze: { value: HAZE } },
    vertexShader: `varying vec3 vP; varying vec3 vN;
      void main() { vP=position; vN=normal; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec3 vP; varying vec3 vN;
      uniform sampler2D tFlow; uniform float uEruption; uniform vec3 uSunDir, uHaze;
      void main(){
        float a = atan(vP.z,vP.x);
        vec4 strata = texture2D(tFlow, vec2(a * 2.4, vP.y * .045));
        vec4 gully = texture2D(tFlow, vec2(a * 9.5, vP.y * .012));
        vec3 n = normalize(-vN + vec3(0., (strata.r - .5) * 1.5, 0.) + (gully.r - .5) * 1.3 * vec3(-sin(a), 0., cos(a)));
        float key = max(0., dot(n, uSunDir));
        vec3 albedo = mix(vec3(.02, .02, .022), vec3(.082, .074, .066), strata.g * strata.g * 1.6) * (.35 + 1.3 * gully.g);
        albedo *= .4 + .6 * smoothstep(.0, .1, gully.b);
        vec3 rock = albedo * (vec3(.36, .4, .5) + vec3(2.7, 2.05, 1.45) * key);
        rock += vec3(.5, .11, .02) * albedo * smoothstep(14., -8., vP.y) * 2.;
        float mist = mix(.86, .3, smoothstep(-10., 30., vP.y + strata.r * 10.));
        vec3 warm = mix(uHaze, vec3(.6, .34, .17), .5 * pow(.5 + .5 * dot(normalize(vP.xz), normalize(uSunDir.xz)), 3.));
        vec3 col = mix(rock, warm, mist);
        gl_FragColor = vec4(mix(col, col * vec3(.92, .62, .5), uEruption), 1.);
      }`,
  }));
  rim.receiveShadow = false; rim.castShadow = false;
  g.add(rim);
  // Volcano cone with a glowing crater and lava rivers.
  const cone = new THREE.CylinderGeometry(12, 114, 144, 72, 12, true);
  const cp = cone.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    v.fromBufferAttribute(cp, i);
    const a = Math.atan2(v.z, v.x), t = (v.y + 72) / 144;
    // Concave flanks, radial erosion gullies and a ragged crater lip.
    const gully = ridge(a, 19) * .6 + ridge(a + 1, 47) * .4 - .5;
    const k = (1 - .2 * Math.sin(Math.PI * t)) * (1 + gully * .16 * (1 - t * .6));
    v.y += (ridge(a + 2, 11) - .5) * 9 * t * t + gully * 4 * t;
    cp.setXYZ(i, v.x * k, v.y, v.z * k);
  }
  cone.computeVertexNormals();
  const volcanoMat = new THREE.ShaderMaterial({
    uniforms: { uTime: worldUniforms.uTime, uLavaGlow: worldUniforms.uLavaGlow, tFlow: { value: flow }, uSunDir: skyUniforms.uSunDir, uHaze: { value: HAZE }, uEruption: skyUniforms.uEruption },
    vertexShader: `varying vec3 vP; varying vec3 vN;
void main(){ vP = position; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `uniform float uTime, uLavaGlow, uEruption; uniform sampler2D tFlow; uniform vec3 uSunDir, uHaze; varying vec3 vP; varying vec3 vN;
void main(){
  float t = (vP.y + 72.) / 144.; float a = atan(vP.z, vP.x);
  vec4 rough = texture2D(tFlow, vec2(a * 1.6, vP.y * .011));
  vec4 fine = texture2D(tFlow, vec2(a * 6.4, vP.y * .03));
  vec3 n = normalize(vN + (fine.r - .5) * 1.5 * vec3(-sin(a), 0., cos(a)) + vec3(0., (rough.g - .5) * .9, 0.));
  float key = max(0., dot(n, uSunDir));
  vec3 albedo = mix(vec3(.04, .037, .037), vec3(.1, .08, .066), rough.r) * (.6 + .8 * fine.g);
  vec3 col = albedo * (vec3(.36, .4, .5) + vec3(2.7, 2.05, 1.45) * key);
  // A few narrow flows follow the gullies down from the crater.
  float path = abs(fract(a * .955 + (rough.r - .5) * .22 + .1) - .5);
  float river = (1. - smoothstep(.004, .016 + .012 * uEruption, path)) * smoothstep(.34 - .2 * uEruption, .8, t) * step(.55 - .3 * uEruption, fract(floor(a * .955 + .1) * .618 + .3));
  float flow = .45 + .55 * texture2D(tFlow, vec2(a * 5., vP.y * .05 + uTime * .02)).g;
  col = mix(col, vec3(3.4, .8, .09) * flow * uLavaGlow, river);
  col += vec3(2.6, .55, .06) * smoothstep(.93, 1.02, t) * (.5 + .25 * sin(uTime * 1.7 + a * 5.)) * uLavaGlow;
  col = mix(col, uHaze * mix(vec3(1.), vec3(.8, .55, .45), uEruption), mix(.56, .3, t));
  gl_FragColor = vec4(col, 1.);
}`,
  });
  const volcano = new THREE.Mesh(cone, volcanoMat);
  volcano.position.copy(VOLCANO);
  g.add(volcano);
  return g;
}
export function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
