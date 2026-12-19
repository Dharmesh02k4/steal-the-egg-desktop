import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { parseCollection, parsePeople, parseGrove, figure, hasFigure, peopleSkeleton, model, instances, instanceCuller } from '../src/client/collection.js';
import { buildCharacter, disposeRig, pose, landed } from '../src/client/characterModel.js';
import { createCloudLayer } from '../src/client/clouds.js';
import { createCameraRig } from '../src/client/camera.js';
import { buildWorld } from '../src/shared/collision.js';
import { playbackTick } from '../src/client/playback.js';
import { defaultQuality, pixelRatio, resolutionController } from '../src/client/renderBudget.js';
import { CONFIG } from '../src/shared/game.config.ts';

const bytes = await readFile(new URL('../assets/caldera.glb', import.meta.url));
await parseCollection(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const people = await readFile(new URL('../assets/people.glb', import.meta.url));
await parsePeople(people.buffer.slice(people.byteOffset, people.byteOffset + people.byteLength));

test('people file holds every body, outfit, hair cut and accessory for both builds', () => {
  const { bones, joints } = peopleSkeleton();
  for (const g of 'mf') {
    assert.equal(Object.keys(joints[g]).length, bones.length);
    const names = [0, 1].flatMap((lod) => ['Head', 'Hands', 'Raider', 'Sentinel'].map((k) => g + k + lod).concat([0, 1, 2, 3].map((cut) => g + 'Hair' + cut + '_' + lod)));
    for (const name of [...names, g + 'Glasses1', g + 'Glasses2']) {
      assert.ok(hasFigure(name), name);
      const geo = figure(name), a = geo.attributes;
      assert.ok(geo.index.count > 0 && geo.index.count % 3 === 0, name);
      for (const key of ['normal', 'uv', 'color', '_surface', 'skinIndex', 'skinWeight']) assert.equal(a[key]?.count, a.position.count, name + ' ' + key);
      for (let i = 0; i < a.position.count; i += 7) {
        const w = a.skinWeight.getX(i) + a.skinWeight.getY(i) + a.skinWeight.getZ(i) + a.skinWeight.getW(i);
        assert.ok(Math.abs(w - 1) < .02, name + ' weight ' + w);
      }
    }
    // The second level of detail is the one phones draw.
    assert.ok(figure(g + 'Head1').index.count < figure(g + 'Head0').index.count / 2);
  }
});

test('Blender collection has indexed geometry, vertex paint and finishes', () => {
  for (const name of [
    'Glue', 'Smoke', 'Gust', 'Ember', 'SunEgg',
    'Plinth', 'Beacon', 'Dial', 'Watchtower', 'Chest', 'Skyship',
  ]) {
    const geo = model(name);
    assert.ok(geo.index?.count > 0 && geo.index.count % 3 === 0, name);
    for (const key of ['normal', 'color', 'pbr']) {
      assert.equal(geo.attributes[key]?.count, geo.attributes.position.count, name + ' ' + key);
      assert.ok(geo.attributes[key].array.every(Number.isFinite));
    }
  }
  model('SunEgg').computeBoundingBox();
  const size = model('SunEgg').boundingBox.getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.y - .62) < 1e-5, 'Y-up export at the intended game scale');
});

test('culling restores instances after a camera turn and retains offscreen shadow casters', () => {
  const group = new THREE.Group(), camera = new THREE.PerspectiveCamera(55, 1, .1, 100);
  const batch = instances(group, 'Chest', [{ x: 0, y: 0, z: -10 }, { x: 0, y: 0, z: 10 }]);
  const cull = instanceCuller([batch]);
  cull(camera, false);
  assert.equal(batch.count, 1);
  assert.equal(batch.instanceMatrix.array[14], -10);
  camera.rotation.y = Math.PI;
  camera.updateMatrixWorld();
  cull(camera, false);
  assert.equal(batch.count, 1);
  assert.equal(batch.instanceMatrix.array[14], 10);
  batch.castShadow = true;
  cull(camera, true);
  assert.equal(batch.count, 2);
  assert.equal(batch.instanceMatrix.array[14], -10);
});

test('mobile rigs stay below 8k triangles across hair, accessories and roles', () => {
  for (const cut of [0, 1, 2, 3]) for (const role of [0, 1]) {
    const rig = buildCharacter({ top: 1, gender: cut % 2, cut, hair: 0, skin: 1, glasses: 1, beard: 1 }, 'A', role, false);
    assert.ok(rig.triangles < 8000, String(rig.triangles));
    const frame = { speed: 6.2, turnRate: 3, actAge: 0, air: 1, vy: 5, sprint: true };
    for (let i = 0; i < 15; i++) pose(rig, frame, i / 60, 1 / 60);
    assert.ok(rig.scarf.rotation.x > .2);
    assert.ok(rig.bank > .05);
    const rising = rig.legs[1].thigh.rotation.x;
    pose(rig, { ...frame, vy: -6 }, .26, 1 / 60);
    assert.notEqual(rig.legs[1].thigh.rotation.x, rising);
    landed(rig, 8);
    pose(rig, { ...frame, air: 0, vy: 0 }, .28, 1 / 60);
    rig.mesh.updateMatrixWorld(true);
    assert.ok(rig.mesh.skeleton.bones.every((bone) => bone.matrixWorld.elements.every(Number.isFinite)));
    disposeRig(rig);
  }
});

test('resolution limits both pixel count and device pixel ratio', () => {
  const low = CONFIG.graphics.low;
  assert.equal(pixelRatio(low, 844, 390, 3, 1), 1);
  const ratio = pixelRatio(low, 3840, 2160, 2, 1);
  assert.ok(3840 * 2160 * ratio ** 2 <= low.maxPixels + 1);
  assert.equal(pixelRatio(low, 2160, 3840, 2, .7), ratio * .7);
});

test('automatic presets do not infer GPU capability from thread count', () => {
  assert.equal(defaultQuality(true, 12, 8), 'low');
  assert.equal(defaultQuality(false, 8, 8), 'low');
  assert.equal(defaultQuality(false, 16, 4), 'low');
  assert.equal(defaultQuality(false, 16, 8), 'medium');
});

test('one stall does not resize, sustained load reduces scale and recovery is gradual', () => {
  const c = resolutionController();
  const sample = (n, ms) => { for (let i = 0; i < n; i++) c.sample(ms); };
  sample(20, 16);
  c.sample(1600);
  sample(60, 16);
  assert.equal(c.scale, 1);
  sample(60, 25);
  assert.equal(c.scale, .9);
  sample(100, 40);
  assert.equal(c.scale, .6);
  sample(320, 16);
  assert.equal(c.scale, .6);
  sample(96, 16); // Include a partially slow window at the transition.
  assert.equal(c.scale, .65);
  c.reset();
  assert.equal(c.scale, 1);
  sample(13, 40);
  assert.equal(c.scale, .8);
});

test('extremely slow frames need only one framebuffer resize', () => {
  const c = resolutionController();
  let resizes = 0;
  for (let i = 0; i < 30; i++) if (c.sample(350)) resizes++;
  assert.equal(resizes, 1);
  assert.equal(c.scale, .6);
});

test('persistent smoke has a fixed cost at 30, 60 and 144 fps and clears immediately', () => {
  const layer = createCloudLayer(new THREE.PointsMaterial());
  const g = layer.points.geometry;
  for (const fps of [30, 60, 144]) {
    for (let i = 1; i < 5 * fps; i++) {
      layer.update([{ x: 1, y: 5, z: 1, t: i / fps }], i / fps);
      assert.equal(g.drawRange.count, 16);
    }
  }
  layer.update(Array(8).fill({ x: 1, y: 5, z: 0, t: 1 }), 1);
  assert.equal(g.drawRange.count, 128);
  assert.ok(g.attributes.position.array.every(Number.isFinite));
  layer.update([], 2);
  assert.equal(g.drawRange.count, 0);
  assert.equal(layer.points.visible, false);
});

test('landing camera stays stable through 100 ms frames', () => {
  function sample(fps) {
    const cam = createCameraRig(new THREE.PerspectiveCamera(), buildWorld({ solids: [] }));
    cam.land(20);
    for (let i = 0; i < fps / 2; i++) cam.update(1 / fps, { x: 0, y: 5, z: 0 }, false, false);
    return cam.dip;
  }
  assert.ok(Math.abs(sample(10)) < .01);
  assert.ok(Math.abs(sample(10) - sample(120)) < 1e-6);
});

test('remote playback advances smoothly between packets and rebases after stalls', () => {
  for (const fps of [30, 60, 144]) {
    let previous = 0;
    for (let i = 1; i <= fps * 3; i++) {
      const tick = i * 60 / fps, latest = Math.floor(tick / 2) * 2;
      const next = playbackTick(previous, 1 / fps, latest, (tick - latest) / 60);
      assert.ok(Math.abs(next - tick) < 1e-6);
      previous = next;
    }
  }
  assert.equal(playbackTick(10, .1, 90, 0), 90);
  assert.equal(playbackTick(96, .1, 90, .2), 96);
  const late = playbackTick(90, 1 / 60, 88, .01);
  assert.ok(late > 90.9 && late < 91);
});

test('every Blender grove asset ships with a cheaper, painted mobile mesh', async () => {
  const grove = await readFile(new URL('../assets/grove.glb', import.meta.url));
  await parseGrove(grove.buffer.slice(grove.byteOffset, grove.byteOffset + grove.byteLength));
  for (const name of ['palm', 'rosette', 'fir', 'cactus', 'hardwood', 'crystal', 'grass']) {
    const full = model(name), low = model(name + 'Low');
    assert.ok(low.index.count < full.index.count, name);
    const variants = [full, low];
    if (name !== 'grass' && name !== 'rosette') {
      const far = model(name + 'Far');
      assert.ok(far.index.count < low.index.count, name + ' distant silhouette');
      variants.push(far);
    }
    for (const geo of variants) {
      assert.equal(geo.attributes.color.count, geo.attributes.position.count);
      assert.ok(geo.attributes.position.array.every(Number.isFinite));
    }
  }
});

test('the gait follows local velocity and the planted feet adapt to a step', () => {
  const rig = buildCharacter({}, 'A', 0, false);
  const terrain = buildWorld({ solids: [{ id: 0, t: 'cyl', r: .1, br: .1, x: .115, z: 0, top: .16 }] });
  const state = { speed: 0, actAge: 0, terrain };
  for (let i = 0; i < 30; i++) pose(rig, state, i / 60, 1 / 60);
  assert.ok(rig.legs[1].offset > .15);
  assert.equal(rig.legs[0].offset, 0);
  assert.ok(rig.legs[1].knee.rotation.x > rig.legs[0].knee.rotation.x);
  for (let i = 0; i < 30; i++) pose(rig, { speed: 4, lateral: 4, forward: 0, actAge: 0 }, i / 60, 1 / 60);
  assert.ok(rig.strideX > .98 && Math.abs(rig.strideZ) < .02);
  for (let i = 0; i < 30; i++) pose(rig, { speed: 4, forward: -4, actAge: 0 }, i / 60, 1 / 60);
  assert.ok(rig.strideZ < -.98);
  disposeRig(rig);
});

test('clips drive the legs: strides alternate, speed sets the cadence and backpedalling reverses the cycle', async () => {
  const { parseMotion } = await import('../src/client/motion.js');
  const file = await readFile(new URL('../assets/motion.bin', import.meta.url));
  const pack = parseMotion(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
  for (const name of ['idle', 'walk', 'run', 'sprint', 'air', 'fall', 'land', 'crawl', 'mantle', 'interact', 'dizzy', 'win', 'lose', 'power']) assert.ok(pack.clips[name], name);
  assert.ok(pack.clips.run.speed > 4 && pack.clips.sprint.speed > pack.clips.run.speed);
  const rig = buildCharacter({}, 'A', 0, false), foot = new THREE.Vector3(), seen = [];
  const stride = (state, frames) => {
    let turns = 0, last = rig.phase;
    for (let i = 0; i < frames; i++) {
      pose(rig, { actAge: 1, ...state }, i / 60, 1 / 60);
      if (rig.phase < last) turns++;
      last = rig.phase;
      rig.mesh.updateMatrixWorld(true);
      seen.push(rig.legs[1].foot.getWorldPosition(foot).z - rig.legs[0].foot.getWorldPosition(new THREE.Vector3()).z);
    }
    return turns;
  };
  seen.length = 0;
  const run = stride({ speed: 4.5, forward: 4.5 }, 240);
  assert.ok(Math.max(...seen) > .35 && Math.min(...seen) < -.35, 'feet pass each other in a run');
  for (const b of rig.mesh.skeleton.bones) assert.ok(Math.abs(b.quaternion.length() - 1) < 1e-3, b.name);
  const sprint = stride({ speed: 7.5, forward: 7.5, sprint: true }, 240);
  assert.ok(run >= 2 && sprint > run, 'faster travel takes more strides per second');
  stride({ speed: 4.5, forward: -4.5 }, 60);
  assert.equal(rig.mo.back, true);
  assert.ok(Math.abs(rig.mo.dir) < .2, 'backpedalling keeps the hips square');
  stride({ speed: 4.5, forward: 0, lateral: 4.5 }, 60);
  assert.ok(rig.mo.dir > 1.2, 'a strafe turns the legs toward the travel direction');
  stride({ speed: 0 }, 90);
  rig.mesh.updateMatrixWorld(true);
  const left = rig.legs[1].foot.getWorldPosition(new THREE.Vector3()), right = rig.legs[0].foot.getWorldPosition(new THREE.Vector3());
  assert.ok(Math.abs(left.y - rig.dim.ankle) < .04 && Math.abs(right.y - rig.dim.ankle) < .04, 'idle stands on the ground');
  disposeRig(rig);
});

test('a ragdoll falls to the floor, keeps its limb lengths and comes to rest', async () => {
  const { createRagdoll } = await import('../src/client/ragdoll.js');
  const rig = buildCharacter({}, 'A', 0, false);
  rig.mesh.position.set(3, 5, -2); rig.mesh.rotation.y = 1.1;
  for (let i = 0; i < 30; i++) pose(rig, { speed: 4.5, forward: 4.5, actAge: 1 }, i / 60, 1 / 60);
  const rag = createRagdoll(rig, { x: 3, y: 2, z: -1 }, 5, 4), P = rag.points;
  const length = (i, j) => Math.hypot(P[i * 3] - P[j * 3], P[i * 3 + 1] - P[j * 3 + 1], P[i * 3 + 2] - P[j * 3 + 2]);
  const thigh = length(9, 10), spine = length(0, 1);
  for (let i = 0; i < 150; i++) rag.step(1 / 60);
  const before = Array.from(P);
  for (let i = 0; i < 30; i++) rag.step(1 / 60);
  let top = -Infinity, low = Infinity, drift = 0;
  for (let i = 0; i < P.length; i += 3) { top = Math.max(top, P[i + 1]); low = Math.min(low, P[i + 1]); drift = Math.max(drift, Math.abs(P[i] - before[i]), Math.abs(P[i + 2] - before[i + 2])); }
  assert.ok(low >= 5 && top < 5.75, 'the body lies on the floor');
  assert.ok(drift < .05, 'and has stopped sliding');
  assert.ok(Math.abs(length(9, 10) - thigh) < .02 && Math.abs(length(0, 1) - spine) < .02, 'sticks keep their length');
  for (const b of rig.mesh.skeleton.bones) assert.ok(Number.isFinite(b.quaternion.x) && Math.abs(b.quaternion.length() - 1) < 1e-3, b.name);
  rig.mesh.updateMatrixWorld(true);
  const base = rig.base.getWorldPosition(new THREE.Vector3()), head = rig.head.getWorldPosition(new THREE.Vector3());
  assert.ok(Math.hypot(base.x - P[0], base.y - P[1], base.z - P[2]) < 1e-3, 'the skinned pelvis sits on the simulated one');
  assert.ok(Math.hypot(head.x - P[6], head.y - P[7], head.z - P[8]) < .45, 'and the head stays near its point; the spine keeps its bind shape');
  disposeRig(rig);
});
