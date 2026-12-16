import { blocks } from './blocks.js';
import { getItem } from './items.js';
import { faces, packShade, triangles } from './mesher.js';
import { OPEN_SKY } from './lighting.js';
import { textureUVs } from './textures.js';

/** @typedef {import('./world.js').Vec3} Vec3 */
/** @typedef {import('./drops.js').ItemDrop} ItemDrop */

const CUBE = 0.25;
const ICON = 0.42;

/** The mesher face whose normal is closest to a direction. @param {number} x @param {number} y @param {number} z */
function nearestFace(x, y, z) {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const az = Math.abs(z);
  if (ax >= ay && ax >= az) return x > 0 ? 0 : 1;
  if (ay >= az) return y > 0 ? 2 : 3;
  return z > 0 ? 4 : 5;
}

/**
 * Triangles for dropped items, relative to the camera. Blocks spin as small cubes, and other items as flat icons seen
 * from both sides. Items bob gently as they age.
 * @param {readonly ItemDrop[]} drops @param {Vec3} camera @param {number} maxDistance
 * @param {(x:number, y:number, z:number) => number} lightAt packed light of the cell at a point
 * @returns {Float32Array}
 */
export function buildDropMeshes(drops, camera, maxDistance = Infinity, lightAt = () => OPEN_SKY) {
  /** @type {number[]} */
  const vertices = [];
  for (const drop of drops) {
    const item = getItem(drop.stack.id);
    if (!item) continue;
    const ox = drop.feet[0] - camera[0];
    const oz = drop.feet[2] - camera[2];
    if (Math.hypot(ox, oz) > maxDistance) continue;
    const oy = drop.feet[1] - camera[1] + 0.06 + Math.sin(drop.age * 2.6) * 0.04;
    const yaw = drop.age * 1.7;
    const light = lightAt(drop.feet[0], drop.feet[1] + 0.1, drop.feet[2]);
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const block = item.block && !blocks[item.id].post ? blocks[item.id] : null;
    const half = (block ? CUBE : ICON) / 2;
    const height = block ? CUBE : ICON;
    const sides = block ? [0, 1, 2, 3, 4, 5] : [4, 5];
    for (const side of sides) {
      const { normal: [nx, ny, nz], corners } = faces[side];
      const shown = nearestFace(nx * cos - nz * sin, ny, nx * sin + nz * cos);
      const tile = block ? (side === 2 ? block.textures.top : side === 3 ? block.textures.bottom : block.textures.side) : item.icon;
      const uv = textureUVs[tile];
      for (const index of triangles) {
        const corner = corners[index];
        const x = corner[0] ? half : -half;
        const y = corner[1] ? height : 0;
        // Icons are flat: both faces lie on the same plane, back to back.
        const z = block ? (corner[2] ? half : -half) : 0;
        vertices.push(ox + x * cos - z * sin, oy + y, oz + x * sin + z * cos, uv[index][0], uv[index][1],
          packShade(shown, faces[shown].shade, light));
      }
    }
  }
  return new Float32Array(vertices);
}
