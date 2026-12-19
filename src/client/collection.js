// One Blender export, shared between the rig builder, props and equipment.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadMotion } from './motion.js';
import { loadScans } from './materials.js';

const url = new URL('../../assets/caldera.glb', import.meta.url);

const models = new Map();
const groveUrl = new URL('../../assets/grove.glb', import.meta.url);
export async function parseGrove(buffer) {
  const { scene } = await new GLTFLoader().parseAsync(buffer, '');
  scene.traverse((o) => { if (o.isMesh) models.set(o.name, o.geometry); });
}
export async function loadCollection() {
  // Phones and low-memory laptops take the character atlas at half resolution.
  const small = matchMedia('(pointer: coarse)').matches || navigator.deviceMemory <= 4;
  // Scanned terrain textures are 3.5 MiB and only the High and Ultra presets use them.
  const [response, grove] = await Promise.all([fetch(url), fetch(groveUrl), loadPeople(small ? 1024 : 0), small ? null : loadScans()]);
  if (!response.ok) throw new Error('Caldera collection HTTP ' + response.status);
  if (!grove.ok) throw new Error('Grove collection HTTP ' + grove.status);
  await Promise.all([response.arrayBuffer().then(parseCollection), grove.arrayBuffer().then(parseGrove)]);
}

export async function parseCollection(buffer) {
  const { scene } = await new GLTFLoader().parseAsync(buffer, '');
  scene.traverse((obj) => {
    if (!obj.isMesh) return;
    const geo = obj.geometry;
    geo.setAttribute('pbr', geo.getAttribute('_surface'));
    geo.deleteAttribute('_surface');
    models.set(obj.name, geo);
  });
}

// Realistic characters: skinned pieces, a shared skeleton description and one texture atlas.
const peopleUrl = new URL('../../assets/people.glb', import.meta.url);
const albedoUrl = new URL('../../assets/people-albedo.webp', import.meta.url);
const detailUrl = new URL('../../assets/people-detail.webp', import.meta.url);
const figures = new Map();
let skeleton = null, maps = null;

export async function parsePeople(buffer) {
  const { scene } = await new GLTFLoader().parseAsync(buffer, '');
  skeleton = scene.userData;
  scene.traverse((obj) => { if (obj.isMesh) figures.set(obj.name, obj.geometry); });
}

async function texture(href, srgb, size) {
  const response = await fetch(href);
  if (!response.ok) throw new Error('Character texture HTTP ' + response.status);
  const bitmap = await createImageBitmap(await response.blob(), { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...(size ? { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' } : {}) });
  const tex = new THREE.Texture(bitmap);
  tex.flipY = false;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// size: optional edge length to downsample to (phones use half resolution).
export async function loadPeople(size) {
  const response = await fetch(peopleUrl);
  if (!response.ok) throw new Error('Character collection HTTP ' + response.status);
  const [, albedo, detail] = await Promise.all([parsePeople(await response.arrayBuffer()), texture(albedoUrl, true, size), texture(detailUrl, false, size), loadMotion()]);
  maps = { albedo, detail };
}

export const figure = (name) => {
  if (!figures.has(name)) throw new Error('Missing character mesh ' + name);
  return figures.get(name);
};
export const hasFigure = (name) => figures.has(name);
export const peopleSkeleton = () => skeleton;
export const peopleMaps = () => maps;

export function model(name) {
  if (!models.has(name)) throw new Error('Missing Blender mesh ' + name);
  return models.get(name);
}

// The shader reads the per-vertex finish, keeping gilding, enamel and lit inlays
// in a single draw. Team dyes are resolved separately when binding a character.
const finish = new THREE.MeshStandardMaterial({ vertexColors: true });
finish.onBeforeCompile = (shader) => {
  shader.vertexShader = 'attribute vec3 pbr; varying vec3 vFinish;\n' + shader.vertexShader
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = pbr;');
  shader.fragmentShader = 'varying vec3 vFinish;\n' + shader.fragmentShader
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFinish.r;')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.g;')
    .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vFinish.b * diffuseColor.rgb;');
};

export function prop(name) {
  const mesh = new THREE.Mesh(model(name), finish);
  mesh.userData.sharedAsset = true;
  mesh.name = name;
  mesh.receiveShadow = true;
  return mesh;
}

export function instances(parent, name, transforms) {
  const batch = new THREE.InstancedMesh(model(name), finish, transforms.length);
  const transform = new THREE.Object3D();
  transforms.forEach(({ x, y, z, yaw = 0, scale = 1, height = scale }, i) => {
    transform.position.set(x, y, z);
    transform.rotation.y = yaw;
    transform.scale.set(scale, height, scale);
    transform.updateMatrix();
    batch.setMatrixAt(i, transform.matrix);
  });
  batch.userData.sharedAsset = true;
  batch.name = name;
  batch.receiveShadow = true;
  parent.add(batch);
  return batch;
}

// Three culls an instanced mesh as a whole. For widely spaced props, compact
// visible transforms into a prefix. Keep all shadow casters for the light pass.
export function instanceCuller(batches) {
  const frustum = new THREE.Frustum(), vp = new THREE.Matrix4();
  const groups = batches.map((mesh) => {
    mesh.computeBoundingSphere();
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const matrices = [], bounds = [];
    for (let i = 0; i < mesh.count; i++) {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(i, matrix);
      matrices.push(matrix);
      bounds.push(mesh.geometry.boundingSphere.clone().applyMatrix4(matrix));
    }
    return { mesh, bounds, matrices, order: matrices.map((_, i) => i) };
  });
  return (camera, shadows) => {
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(vp);
    for (const { mesh, bounds, matrices, order } of groups) {
      if (!mesh.visible) continue;
      let n = 0;
      for (let i = 0; i < matrices.length; i++) {
        if (mesh.userData.range && !camera.isOrthographicCamera &&
          bounds[i].center.distanceToSquared(camera.position) > mesh.userData.range ** 2) continue;
        if (!(shadows && mesh.castShadow) && !frustum.intersectsSphere(bounds[i])) continue;
        if (order[n] !== i) {
          order[n] = i;
          mesh.setMatrixAt(n, matrices[i]);
          mesh.instanceMatrix.needsUpdate = true;
        }
        n++;
      }
      mesh.count = n;
    }
    return frustum;
  };
}
