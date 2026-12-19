import * as THREE from 'three';
import { model, instances } from './collection.js';
import { mulberry } from './lavaSky.js';
import { worldUniforms } from './materials.js';

// Palette values are sRGB. A low sun and the same active volcanic lake
// connect the different habitats through the eruption sequence.
function habitat(tree, foliage, floor, haze, zenith, light, density, coverage, wind = 1) {
  return { tree, foliage, floor, haze, zenith, light, density, coverage, wind };
}
export const habitats = {
  jungle: habitat('palm', 0x77bd49, 0x537832, 0x79afa8, 0x307cb2, 0xffe6aa, .0092, .84),
  caldera: habitat(null, 0, 0, 0x9e8f85, 0, 0xffe2c4, .0064, 0),
  frost: habitat('fir', 0xb8d5df, 0xdcebf0, 0xbad2e4, 0x305b97, 0xdceeff, .009, .96, 1.6),
  oasis: habitat('palm', 0xa3bb4b, 0xd1a368, 0xe4be87, 0x4e8baf, 0xffdb99, .008, .73),
  cedar: habitat('fir', 0x3e825d, 0x637245, 0x91a99f, 0x386989, 0xffdcb0, .009, .8),
  amethyst: habitat('crystal', 0xc084ff, 0x604675, 0x9879b6, 0x251b4b, 0xeac9ff, .011, .61, 0),
  dunes: habitat('cactus', 0x88b380, 0xc16b40, 0xe49c6f, 0x966b65, 0xffc080, .009, .93, 0),
  lagoon: habitat('palm', 0x50b98d, 0xe6c89a, 0x88cfdc, 0x166598, 0xfff3da, .0078, .65, 1.6),
  autumn: habitat('hardwood', 0xf48124, 0x984919, 0xe4a77b, 0x585387, 0xffc585, .009, .8),
  eclipse: habitat('crystal', 0xfc6331, 0x302536, 0x885865, 0x130d2a, 0xfd9568, .008, .55, 0),
  mist: habitat('hardwood', 0x519569, 0x49755a, 0xbdcfce, 0x5b819c, 0xe4f5ff, .015, .9, .65),
  bloom: habitat('hardwood', 0xffa8bb, 0x827354, 0xe3bfcc, 0x7e8cbb, 0xffe4d9, .009, .72, .8),
  // The one arena on water: a clear day in a harbour, warm stone, palms, ships at anchor.
  harbor: { ...habitat('palm', 0x6fb651, 0xd9ae7f, 0x9bcbf3, 0x1f6fd6, 0xfff1d2, .0021, .38, 1.2), sea: 'water' },
};

export function plantGrove(root, A, spires) {
  const h = habitats[A.spec.id];
  if (!h.tree) return () => {};
  const rand = mulberry(427);
  const trees = [], distant = [], shrubs = [], grass = [];
  const plant = (list, x, y, z, scale, height = scale) =>
    list.push({ x, y, z, yaw: rand() * Math.PI * 2, scale, height });
  const nativeHeight = { palm: 8, fir: 10, hardwood: 7, crystal: 7, cactus: 5 }[h.tree];
  const lush = h.tree !== 'crystal' && h.tree !== 'cactus';
  for (const s of A.solids) {
    if (s.kind === 'trunk') {
      plant(trees, s.x, s.base, s.z, .92 + rand() * .22, s.height / nativeHeight);
    }
    if (['trunk', 'boulder', 'pillar', 'ruin', 'crate'].includes(s.kind)) {
      for (let i = 0; i < 4; i++) {
        const a = rand() * Math.PI * 2, r = (s.r || s.hx) + .21;
        const y = s.kind === 'pillar' ? A.tier2 : 5;
        plant(i === 0 ? shrubs : grass, s.x + r * Math.cos(a), y - .025, s.z + r * Math.sin(a),
          .34 + rand() * (s.kind === 'trunk' ? .85 : .42));
      }
    }
    if (s.kind === 'island') {
      for (let i = 0; i < s.r * 3; i++) {
        const a = rand() * Math.PI * 2, r = s.r - .25 - rand() * .7;
        plant(grass, s.x + r * Math.cos(a), s.top, s.z + r * Math.sin(a), .45 + .66 * rand());
      }
    }
  }
  for (const s of spires) {
    for (let i = 0; i < (lush ? 6 : 3); i++) {
      const a = rand() * Math.PI * 2, r = rand() * s.r * .81;
      plant(distant, s.x + r * Math.cos(a), s.y - .15, s.z + r * Math.sin(a), 1.15 + rand() * 1.84);
    }
  }

  // One wind phase per plant, with root motion pinned and extra flex at leaf tips.
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTime: worldUniforms.uTime,
      uLeaf: { value: new THREE.Color(h.foliage) }, uWind: { value: h.wind } });
    shader.vertexShader = 'uniform float uTime, uWind; uniform vec3 uLeaf;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float phase = dot(instanceMatrix[3].xz, vec2(.47, .38));
        float flex = max(0., position.y) * uWind;
        transformed.x += flex * (.014 * sin(uTime * 1.35 + phase) + .006 * sin(3.1*uTime + position.z*2. + phase));
        transformed.z += flex * .009 * cos(uTime * 1.9 + phase);
        if (color.g > color.r) {
          vColor.rgb = uLeaf * color.g * (1.2 + .36 * sin(phase)) * vec3(1. + color.r, 1., .94);
        }`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * .19;');
  };
  // Small plants and the distant canopy have baked light in their vertex
  // colours. Keep the animated vertices and skip per-pixel lighting on Low.
  const simple = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  simple.onBeforeCompile = mat.onBeforeCompile;
  mat.userData.simple = simple;
  const vines = ['jungle', 'mist', 'bloom', 'autumn', 'lagoon'].includes(A.spec.id)
    ? undergrowth(root, h, spires, A) : null;
  const batches = [];
  function batch(kind, transforms, near, far, distant = false) {
    const mesh = instances(root, kind, transforms);
    mesh.material = mat;
    mesh.userData.ownedMaterial = true;
    batches.push({ mesh, kind, near, far, distant });
  }
  batch(h.tree, trees, Infinity, Infinity);
  batch(h.tree, distant, 123, 235, true);
  batch(lush ? 'rosette' : h.tree, lush ? shrubs : shrubs.map((s) => ({ ...s, scale: s.scale * .42, height: s.scale * .24 })), 32, 64);
  if (lush) batch('grass', grass, 24, 46);
  return (preset) => {
    if (vines) vines.userData.range = preset.lod ? Infinity : 100;
    for (const { mesh, kind, near, far, distant } of batches) {
      mesh.material = preset.lod || near === Infinity ? mat : simple;
      const detail = distant ? (preset.lod ? 'Low' : 'Far') : (preset.lod ? '' : 'Low');
      mesh.geometry = model(kind + detail);
      mesh.userData.range = preset.lod ? far : near;
      mesh.castShadow = preset.lod > 0 && near === Infinity;
    }
  };
}

// A shared alpha-tested leaf cluster gives distant trees, vines and thickets
// irregular silhouettes at two triangles per spray. Build once per page.
let sprayMap;
function leafTexture() {
  if (sprayMap) return sprayMap;
  const rand = mulberry(488), canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const g = canvas.getContext('2d');
  function spray(x, y, radius, exposure) {
    for (let i = 0; i < 65; i++) {
      const a = rand() * 6.28, r = Math.sqrt(rand()) * radius;
      const dx = r * Math.cos(a), dy = r * Math.sin(a);
      const v = Math.min(255, Math.floor(exposure * (.52 + rand() * .67 - .29 * dy / radius)));
      g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
      g.beginPath();
      g.ellipse(x + dx, y + dy, 5 + rand() * 12, 3 + rand() * 4, a + rand(), 0, 6.29);
      g.fill();
    }
  }
  for (let i = 0; i < 86; i++) {
    const a = rand() * 6.28, r = Math.sqrt(rand());
    const x = 256 + 185 * Math.cos(a) * r, y = 188 + 119 * Math.sin(a) * r;
    if (i < 14) {
      const length = 8 + rand() * 18;
      for (let j = 0; j < length; j++) spray(x + Math.sin(j*.57)*5, y + 9*j, 12 - j*.3, 98 - j);
    }
    spray(x, y, 29 + rand() * 36, 118 + i*.89 - (y - 188) * .41);
  }
  sprayMap = new THREE.CanvasTexture(canvas);
  return sprayMap;
}

function undergrowth(root, h, spires, A) {
  const rand = mulberry(88), patches = [];
  function clump(x, y, z, w, height, angle) {
    patches.push({ x, y, z, w, height, angle });
  }
  // Branches drape over the broken rim. Keep paths and player sight lines clear.
  for (const s of A.solids) {
    if (s.kind === 'island') {
      const count = Math.ceil(s.r * 2.1);
      for (let i = 0; i < count; i++) {
        const a = (i + rand() * .36) * 2 * Math.PI / count;
        const r = s.r + .23;
        clump(s.x + r * Math.sin(a), s.top - 1.4, s.z + r * Math.cos(a), 4 + 2 * rand(), 3.5 + rand(), a);
      }
    }
    if (s.kind === 'trunk') {
      for (let i = 0; i < 4; i++) {
        const a = i * 1.57 + rand();
        clump(s.x + .53 * Math.sin(a), s.base + .28, s.z + .53 * Math.cos(a), 2.6, 1.65, a);
      }
    }
  }
  for (const s of spires) {
    for (let i = 0; i < 6; i++) {
      const a = i * 2.4, r = s.r * (.55 + .58 * rand());
      clump(s.x + r * Math.sin(a), s.y + rand() * 5 - 1, s.z + r * Math.cos(a),
        s.r * (1.5 + rand()), 11 + rand()*13, a);
    }
  }
  const material = new THREE.MeshBasicMaterial({ map: leafTexture(), side: THREE.DoubleSide,
    color: new THREE.Color(h.foliage).multiplyScalar(.46), alphaTest: .47 });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(), material, patches.length);
  const transform = new THREE.Object3D();
  patches.forEach(({ x, y, z, w, height, angle }, i) => {
    transform.position.set(x, y, z);
    transform.rotation.set(0, angle, (rand() - .5) * .29, 'YXZ');
    transform.scale.set(w, height, 1);
    transform.updateMatrix();
    mesh.setMatrixAt(i, transform.matrix);
  });
  mesh.name = 'Vines';
  // Alpha-tested fragments benefit from early depth rejection by solid cliffs.
  mesh.renderOrder = 1;
  root.add(mesh);
  return mesh;
}
