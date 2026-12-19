// Cross-check: sample the same clips through three.js (GLTFLoader + AnimationMixer + Object3D world matrices)
// and compare against data/*.f32 produced by extract.mjs.
import fs from 'node:fs';
import path from 'node:path';
const THREE_DIR = '/home/user/steal-the-egg/node_modules/three';
const THREE = await import(THREE_DIR + '/build/three.module.js');
const { GLTFLoader } = await import(THREE_DIR + '/examples/jsm/loaders/GLTFLoader.js');
const { MeshoptDecoder } = await import(THREE_DIR + '/examples/jsm/libs/meshopt_decoder.module.js');
globalThis.self = globalThis; // GLTFLoader touches `self` for URL handling only
const DIR = '/home/user/scottpetrovic/mesh2motion-app/static/assets/human/animations';
const index = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'data/index.json'), 'utf8'));
const J = index.joints.length;
const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
const pick = process.argv.slice(2).length ? process.argv.slice(2) : index.clips.map((c) => c.id);
let worst = 0, worstQ = 0, worstId = '';
const v = new THREE.Vector3(), q = new THREE.Quaternion();
for (const id of pick) {
  const c = index.clips.find((x) => x.id === id);
  const buf = fs.readFileSync(path.join(DIR, c.file));
  const gltf = await new Promise((res, rej) => loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', res, rej));
  const scene = gltf.scene, clip = gltf.animations[0];
  const mixer = new THREE.AnimationMixer(scene);
  const action = mixer.clipAction(clip); action.setLoop(THREE.LoopOnce); action.clampWhenFinished = true; action.play();
  const data = new Float32Array(fs.readFileSync(path.join(import.meta.dirname, 'data', id + '.f32')).buffer.slice(0));
  const F = c.frames; let maxD = 0, maxQ = 0;
  const bones = index.joints.map((n) => scene.getObjectByName(n));
  if (bones.some((b) => !b)) throw new Error('bone missing in three scene for ' + id);
  if (Math.abs(clip.duration - c.duration) > 1e-4) console.log('duration differs', id, clip.duration, c.duration);
  for (let f = 0; f < F; f++) {
    mixer.setTime(Math.min(c.duration, f / c.fps));
    scene.updateMatrixWorld(true);
    for (let j = 0; j < J; j++) {
      bones[j].getWorldPosition(v); bones[j].getWorldQuaternion(q);
      const o = (f * J + j) * 3; const d = Math.hypot(v.x - data[o], v.y - data[o + 1], v.z - data[o + 2]);
      if (d > maxD) maxD = d;
      const oq = F * J * 3 + (f * J + j) * 4;
      // relative rotation angle via the vector part of conj(a)*b (acos(dot) is ill-conditioned near 0 deg)
      const ax = data[oq], ay = data[oq + 1], az = data[oq + 2], aw = data[oq + 3];
      const rx = aw * q.x - ax * q.w - ay * q.z + az * q.y, ry = aw * q.y + ax * q.z - ay * q.w - az * q.x, rz = aw * q.z - ax * q.y + ay * q.x - az * q.w;
      const rw = aw * q.w + ax * q.x + ay * q.y + az * q.z;
      const ang = 2 * Math.atan2(Math.hypot(rx, ry, rz), Math.abs(rw)); if (ang > maxQ) maxQ = ang;
    }
  }
  if (maxD > worst) { worst = maxD; worstId = id; }
  if (maxQ > worstQ) worstQ = maxQ;
  if (pick.length <= 12) console.log(id.padEnd(28), 'frames', F, 'max |dp|', maxD.toExponential(2), 'm  max rot diff', (maxQ * 180 / Math.PI).toExponential(2), 'deg');
}
console.log('clips checked', pick.length, 'worst position diff', worst.toExponential(3), 'm (' + worstId + ')', 'worst rotation diff', (worstQ * 180 / Math.PI).toExponential(3), 'deg');
