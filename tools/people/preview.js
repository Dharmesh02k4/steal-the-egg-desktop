// Dev-only turntable for the character kit: `npm run dev`, then open /tools/people/preview.html.
// window.shot({ cam, pose, role, looks, t }) restages the line-up; used by screenshot scripts.
import * as THREE from 'three';
import { loadCollection, prop } from '../../src/client/collection.js';
import { buildCharacter, pose } from '../../src/client/characterModel.js';
import { createRenderer } from '../../src/client/renderer.js';
import { bakeTextures } from '../../src/client/materials.js';
import { skyEnvironment } from '../../src/client/lavaSky.js';
import { CONFIG } from '../../src/shared/game.config.ts';

const params = new URLSearchParams(location.search);
await loadCollection();
const R = createRenderer(document.getElementById('c'));
R.quality = params.get('quality') || 'high'; R.preset = CONFIG.graphics[R.quality];
const { scene, camera } = R;
const tex = bakeTextures(R.renderer, 256);
scene.environment = skyEnvironment(R.renderer, tex.flow).texture; scene.environmentIntensity = .58;
scene.background = new THREE.Color(0x2a2c33);
const sun = new THREE.DirectionalLight(new THREE.Color(1, .82, .64), 2.55); sun.position.set(-3, 4, 4); sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: .5, far: 20 }); sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .02;
scene.add(sun, new THREE.HemisphereLight(0xb4ccff, 0x8a6a55, .73));
const fill = new THREE.DirectionalLight(0xc4dcff, .6); fill.position.set(3, 2, -3); scene.add(fill);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshStandardMaterial({ color: 0x55504a, roughness: .95 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
R.setQuality(R.quality);

const KITS = [{ top: 2, cut: 0, skin: 1, glasses: 2, hair: 0, beard: 1, gender: 0 }, { top: 1, cut: 3, skin: 2, glasses: 0, hair: 1, beard: 0, gender: 1 }, { top: 4, cut: 1, skin: 3, glasses: 0, hair: 1, beard: 0, gender: 0 }, { top: 5, cut: 2, skin: 4, glasses: 0, hair: 2, beard: 0, gender: 1 },
  { top: 0, cut: 0, skin: 0, glasses: 1, hair: 3, beard: 0, gender: 0 }, { top: 3, cut: 2, skin: 2, glasses: 0, hair: 4, beard: 0, gender: 1 }];
const POSES = {
  idle: {}, menu: { menu: true }, walk: { speed: 2.2 }, run: { speed: 6.2, sprint: true }, aim: { aiming: true, aimPitch: 0, gun: true }, carry: { carry: true, speed: 3 },
  jump: { air: 1, vy: 4 }, fall: { air: 1, vy: -7 }, crawl: { crawl: true, crawlSpeed: 1 }, bend: { interact: true }, dash: { dash: true, speed: 8 }, stuck: { stuck: true }, blind: { blind: true },
  win: { emote: 'win' }, lose: { emote: 'lose' }, mantle: { mantle: .4 }, slam: { slam: true, air: 1, vy: 3 },
};
const CAMS = {
  front: [[0, 1.05, 4.3], [0, .95, 0], 30], back: [[0, 1.5, -4.6], [0, .95, 0], 30], q: [[2.6, 1.35, 3.4], [0, .95, 0], 30], side: [[4.6, 1.1, 0], [0, .95, 0], 30],
  face: [[.25, 1.62, 1.1], [0, 1.58, 0], 22], chase: [[.6, 2.1, -4.3], [0, 1.2, 1], 70], bust: [[.5, 1.5, 2.0], [0, 1.35, 0], 30], low: [[1.2, .5, 2.6], [0, .8, 0], 35],
};
let rigs = [], state = { pose: 'idle', t: 0 };
window.shot = (o = {}) => {
  rigs.forEach((r) => r.mesh.removeFromParent()); rigs = [];
  const looks = o.looks || KITS.slice(0, o.n || 4), gap = o.gap ?? .95;
  looks.forEach((look, i) => {
    const rig = buildCharacter(look, i % 2 ? 'B' : 'A', o.role ?? 0, o.high ?? true);
    rig.mesh.position.x = (i - (looks.length - 1) / 2) * gap; rig.mesh.rotation.y = o.yaw ?? 0;
    if (o.gun != null) { const g = prop(['Glue', 'Smoke', 'Gust', 'Ember'][o.gun]); g.position.set(.028, -.1, .03); g.rotation.x = Math.PI / 2; g.scale.setScalar(.7); rig.arms[0].palm.add(g); }
    scene.add(rig.mesh); rigs.push(rig);
  });
  const [pos, at, fov] = CAMS[o.cam || 'front'];
  camera.position.set(...pos); camera.lookAt(...at); camera.fov = fov; camera.updateProjectionMatrix();
  state = { pose: o.pose || 'idle', t: o.t ?? 0, ember: o.ember || 0, extra: o.extra || {} };
  // Settle the damped animation layers, then hold the requested instant.
  for (let i = 0; i < 90; i++) step(1 / 60);
  return rigs.map((r) => r.triangles);
};
let clock = 0;
function step(dt) {
  clock += dt;
  rigs.forEach((r, i) => {
    pose(r, { speed: 0, actAge: 1, seed: i, ...POSES[state.pose], ...state.extra }, clock, dt);
    r.material.userData.uniforms.uEmber.value = state.ember; r.material.userData.uniforms.uTime.value = clock;
  });
}
window.frame = () => { step(1 / 60); R.render(1 / 60, clock); };
window.shot({ cam: params.get('cam') || 'front', pose: params.get('pose') || 'idle', role: +(params.get('role') || 0) });
R.resize();
if (!params.has('still')) (function loop() { window.frame(); requestAnimationFrame(loop); })(); else window.frame();
window.__ready = true;
