import { VERTEX_SIZE, faces, packShade, triangles } from './mesher.js';
import { OPEN_SKY } from './lighting.js';
import { FADE_TIME } from './creatures.js';
import { textureUVs } from './textures.js';

/** @typedef {import('./world.js').Vec3} Vec3 */
/** @typedef {import('./creatures.js').Creature} Creature */
/** @typedef {import('./creatures.js').Kind} Kind */
/**
 * A model box in blocks, facing −Z. `side`, `top`, `bottom` and `front` name atlas tiles. Legs swing about
 * `pivot`, a height, in the phase `swing` (1 or −1).
 * @typedef {{min:Vec3, max:Vec3, side:string, top?:string, bottom?:string, front?:string, swing?:number, pivot?:number}} Part
 */

/** @param {Vec3} min @param {Vec3} max @param {string} side @param {Omit<Part, 'min'|'max'|'side'>} options @returns {Part} */
const part = (min, max, side, options = {}) => ({ min, max, side, ...options });

/** Original box models. Each fits inside its species' collision box. */
export const models = Object.freeze(/** @type {Record<Kind, Part[]>} */ ({
  mossback: [
    part([-0.38, 0.42, -0.46], [0.38, 1.0, 0.5], 'mossbackHide', { top: 'mossbackBack' }),
    part([-0.22, 0.48, -0.78], [0.22, 0.86, -0.44], 'mossbackHide', { front: 'mossbackFace', top: 'mossbackBack' }),
    part([-0.32, 0, -0.38], [-0.14, 0.44, -0.2], 'mossbackLeg', { swing: 1, pivot: 0.44 }),
    part([0.14, 0, -0.38], [0.32, 0.44, -0.2], 'mossbackLeg', { swing: -1, pivot: 0.44 }),
    part([-0.32, 0, 0.24], [-0.14, 0.44, 0.42], 'mossbackLeg', { swing: -1, pivot: 0.44 }),
    part([0.14, 0, 0.24], [0.32, 0.44, 0.42], 'mossbackLeg', { swing: 1, pivot: 0.44 }),
  ],
  pebblefowl: [
    part([-0.2, 0.18, -0.2], [0.2, 0.48, 0.24], 'fowlFeather'),
    part([-0.12, 0.36, -0.3], [0.12, 0.6, -0.08], 'fowlFeather', { front: 'fowlFace' }),
    part([-0.04, 0.42, -0.38], [0.04, 0.48, -0.3], 'fowlLeg'),
    part([-0.14, 0.34, 0.22], [0.14, 0.5, 0.34], 'fowlFeather'),
    part([-0.11, 0, -0.03], [-0.05, 0.2, 0.03], 'fowlLeg', { swing: 1, pivot: 0.2 }),
    part([0.05, 0, -0.03], [0.11, 0.2, 0.03], 'fowlLeg', { swing: -1, pivot: 0.2 }),
  ],
  gloamer: [
    part([-0.19, 0, -0.07], [-0.05, 0.82, 0.07], 'gloamerHide', { swing: 1, pivot: 0.82 }),
    part([0.05, 0, -0.07], [0.19, 0.82, 0.07], 'gloamerHide', { swing: -1, pivot: 0.82 }),
    part([-0.21, 0.82, -0.11], [0.21, 1.4, 0.11], 'gloamerHide'),
    part([-0.3, 0.46, -0.06], [-0.21, 1.38, 0.06], 'gloamerHide', { swing: -1, pivot: 1.34 }),
    part([0.21, 0.46, -0.06], [0.3, 1.38, 0.06], 'gloamerHide', { swing: 1, pivot: 1.34 }),
    part([-0.17, 1.4, -0.17], [0.17, 1.74, 0.17], 'gloamerHide', { front: 'gloamerFace' }),
  ],
}));

/** Tile used for each face of a part, in mesher face order: +X, −X, +Y, −Y, +Z, −Z. @param {Part} piece */
function faceTiles({ side, top = side, bottom = side, front = side }) {
  return [side, side, top, bottom, side, front];
}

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
 * Triangles for every creature, with positions relative to the camera. Hurt creatures go in a separate list
 * so the renderer can tint them.
 * @param {readonly Creature[]} creatures @param {Vec3} camera @param {number} maxDistance
 * @param {(x:number, y:number, z:number) => number} lightAt packed light of the cell at a point
 * @returns {{normal:Float32Array, hurt:Float32Array}}
 */
export function buildCreatureMeshes(creatures, camera, maxDistance = Infinity, lightAt = () => OPEN_SKY) {
  /** @type {number[]} */
  const normal = [];
  /** @type {number[]} */
  const hurt = [];
  for (const creature of creatures) {
    const ox = creature.feet[0] - camera[0];
    const oy = creature.feet[1] - camera[1];
    const oz = creature.feet[2] - camera[2];
    if (Math.hypot(ox, oz) > maxDistance) continue;
    const vertices = creature.hurt > 0 ? hurt : normal;
    const light = lightAt(creature.feet[0], creature.feet[1] + 0.5, creature.feet[2]);
    // A fading creature shrinks toward its feet.
    const size = Math.max(0, 1 - creature.fading / FADE_TIME);
    const sin = Math.sin(creature.yaw);
    const cos = Math.cos(creature.yaw);
    // Legs swing with the distance walked, and rest when the creature stops.
    const swing = Math.sin(creature.stride * 5) * (creature.walking ? 0.55 : 0);
    for (const piece of models[creature.species.kind]) {
      const angle = (piece.swing ?? 0) * swing;
      const legSin = Math.sin(angle);
      const legCos = Math.cos(angle);
      const pivot = piece.pivot ?? 0;
      const hip = (piece.min[2] + piece.max[2]) / 2;
      const tiles = faceTiles(piece);
      for (let side = 0; side < faces.length; side++) {
        const { normal: [nx, ny, nz], corners } = faces[side];
        // Rotate the normal like the vertices: about X for the leg swing, then about Y for the heading.
        const ly = ny * legCos - nz * legSin;
        const lz = ny * legSin + nz * legCos;
        const shown = nearestFace(nx * cos - lz * sin, ly, nx * sin + lz * cos);
        const shade = faces[shown].shade;
        const uv = textureUVs[tiles[side]];
        for (const index of triangles) {
          const corner = corners[index];
          const x = corner[0] ? piece.max[0] : piece.min[0];
          const y0 = (corner[1] ? piece.max[1] : piece.min[1]) - pivot;
          const z0 = (corner[2] ? piece.max[2] : piece.min[2]) - hip;
          const y = pivot + y0 * legCos - z0 * legSin;
          const z = hip + y0 * legSin + z0 * legCos;
          vertices.push(ox + (x * cos - z * sin) * size, oy + y * size, oz + (x * sin + z * cos) * size, uv[index][0], uv[index][1],
            packShade(shown, shade, light));
        }
      }
    }
  }
  return { normal: new Float32Array(normal), hurt: new Float32Array(hurt) };
}

export { VERTEX_SIZE };
