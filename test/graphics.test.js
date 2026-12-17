import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { parseCollection, model, instances, instanceCuller } from '../src/client/collection.js';
import { buildCharacter, disposeRig, pose, landed } from '../src/client/characterModel.js';
import { pixelRatio, resolutionController } from '../src/client/renderBudget.js';
import { CONFIG } from '../src/shared/game.config.ts';

const bytes = await readFile(new URL('../assets/caldera.glb', import.meta.url));
await parseCollection(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

test('Blender collection has indexed geometry, vertex paint and finishes', () => {
  for (const name of [
    'Harness', 'RaiderArm', 'SentinelArm', 'Bracer', 'Glove', 'Thigh', 'Greave', 'Boot',
    'Ribbon', 'Mantle', 'Helm', 'Mask', 'Glue', 'Smoke', 'Gust', 'Ember', 'SunEgg',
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

test('one stall does not resize, sustained load reduces scale and recovery is gradual', () => {
  const c = resolutionController();
  const sample = (n, ms) => { for (let i = 0; i < n; i++) c.sample(ms); };
  sample(30, 40);
  c.sample(1600);
  sample(25, 40);
  assert.equal(c.scale, 1);
  sample(25, 40);
  assert.equal(c.scale, .9);
  sample(250, 40);
  assert.equal(c.scale, .7);
  sample(252, 16);
  assert.equal(c.scale, .7);
  sample(63, 16);
  assert.equal(c.scale, .75);
  c.reset();
  assert.equal(c.scale, 1);
});
