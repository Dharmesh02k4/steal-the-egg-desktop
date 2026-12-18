// Pool the persistent smoke separately from short impact particles. The same
// overlapping puffs move with the cloud, even if rendering slows or speeds up.
import * as THREE from 'three';
import { CONFIG } from '../shared/game.config.ts';

const PUFFS = 16;
const { cloudSec, cloudRadius } = CONFIG.smoke;
// A weapon's cooldown outlasts its cloud. Reserve a full volley from both teams.
const capacity = CONFIG.match.teamSize * 2 * PUFFS;

export function createCloudLayer(material) {
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3);
  const colors = new THREE.BufferAttribute(new Float32Array(capacity * 4), 4);
  const sizes = new THREE.BufferAttribute(new Float32Array(capacity), 1);
  geometry.setAttribute('position', positions.setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', colors.setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('size', sizes.setUsage(THREE.DynamicDrawUsage));
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 4;
  points.visible = false;
  geometry.setDrawRange(0, 0);
  function update(clouds, time) {
    let n = 0;
    for (const c of clouds) {
      if (n + PUFFS > capacity) break;
      const opacity = Math.min(1, c.t * 5, (cloudSec - c.t) * .85);
      if (opacity <= 0) continue;
      const base = Math.max(c.y - .5, CONFIG.arena.ground);
      const spread = Math.min(1, .7 + c.t * .45) * cloudRadius;
      for (let i = 0; i < PUFFS; i++) {
        const phase = i * 2.4 + c.x + c.z * .7;
        const a = phase + time * .13;
        const radius = Math.sqrt(i / PUFFS) * spread * .77;
        const wave = Math.sin(phase * 3.4 + time * .57);
        positions.setXYZ(n, c.x + Math.cos(a) * radius, base + 1.6 + wave, c.z + Math.sin(a) * radius);
        sizes.setX(n, 5.3 + .45 * wave);
        colors.setXYZW(n, .43, .425, .42, .93 * opacity);
        n++;
      }
    }
    points.visible = n > 0;
    geometry.setDrawRange(0, n);
    if (n) positions.needsUpdate = colors.needsUpdate = sizes.needsUpdate = true;
  }
  return { points, update };
}
