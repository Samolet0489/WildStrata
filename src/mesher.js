import { Block, blocks } from './blocks.js';
import { CHUNK_SIZE, HEIGHT } from './settings.js';
import { cellIndex, hash } from './terrain.js';
import { textureUVs } from './textures.js';

/** @typedef {import('./world.js').Chunk} Chunk */
/** @typedef {import('./world.js').World} World */

export const faces = [
  { normal: [1, 0, 0], shade: 0.79, corners: [[1,0,0],[1,1,0],[1,1,1],[1,0,1]] },
  { normal: [-1, 0, 0], shade: 0.94, corners: [[0,0,1],[0,1,1],[0,1,0],[0,0,0]] },
  { normal: [0, 1, 0], shade: 1.06, corners: [[0,1,1],[1,1,1],[1,1,0],[0,1,0]] },
  { normal: [0, -1, 0], shade: 0.65, corners: [[0,0,0],[1,0,0],[1,0,1],[0,0,1]] },
  { normal: [0, 0, 1], shade: 0.88, corners: [[1,0,1],[1,1,1],[0,1,1],[0,0,1]] },
  { normal: [0, 0, -1], shade: 0.74, corners: [[0,0,0],[0,1,0],[1,1,0],[1,0,0]] },
];
export const triangles = [0, 1, 2, 0, 2, 3];
export const VERTEX_SIZE = 6;
const masksFaces = blocks.map(block => block.id !== Block.AIR && block.opacity === 'opaque');

/** @param {World} world @param {Chunk} chunk */
export function buildChunkMesh(world, { cx, cz, cells, topY }) {
  /** @type {number[]} */
  const opaque = [];
  /** @type {number[]} */
  const translucent = [];
  const last = CHUNK_SIZE - 1;
  const east = world.chunkAt(cx + 1, cz)?.cells;
  const west = world.chunkAt(cx - 1, cz)?.cells;
  const south = world.chunkAt(cx, cz + 1)?.cells;
  const north = world.chunkAt(cx, cz - 1)?.cells;

  for (let z = 0; z < CHUNK_SIZE; z++) {
    for (let x = 0; x < CHUNK_SIZE; x++) {
      const base = cellIndex(x, 0, z);
      const rightColumn = x === last ? east : cells;
      const leftColumn = x === 0 ? west : cells;
      const southColumn = z === last ? south : cells;
      const northColumn = z === 0 ? north : cells;
      const right = cellIndex(x === last ? 0 : x + 1, 0, z);
      const left = cellIndex(x === 0 ? last : x - 1, 0, z);
      const back = cellIndex(x, 0, z === last ? 0 : z + 1);
      const front = cellIndex(x, 0, z === 0 ? last : z - 1);
      for (let y = 0; y <= topY; y++) {
        const id = cells[base + y];
        if (!id) continue;
        const above = y === HEIGHT - 1 ? Block.AIR : cells[base + y + 1];
        const below = y === 0 ? Block.BEDROCK : cells[base + y - 1];
        const r = rightColumn?.[right + y] ?? Block.AIR;
        const l = leftColumn?.[left + y] ?? Block.AIR;
        const s = southColumn?.[back + y] ?? Block.AIR;
        const n = northColumn?.[front + y] ?? Block.AIR;
        if (masksFaces[above] && masksFaces[below] && masksFaces[r] &&
            masksFaces[l] && masksFaces[s] && masksFaces[n]) continue;
        const adjacent = [r, l, above, below, s, n];
        const { opacity, textures } = blocks[id];
        const vertices = opacity === 'translucent' ? translucent : opaque;
        const tone = 0.96 + hash(cx * CHUNK_SIZE + x + y * 31, cz * CHUNK_SIZE + z, 172) * 0.08;
        for (let side = 0; side < faces.length; side++) {
          const neighbor = adjacent[side];
          if (masksFaces[neighbor] || neighbor === id || (id === Block.WATER && neighbor === Block.GLASS)) continue;
          const { shade, corners } = faces[side];
          const uv = textureUVs[side === 2 ? textures.top : side === 3 ? textures.bottom : textures.side];
          for (const index of triangles) {
            const [dx, dy, dz] = corners[index];
            // Pack the face index and shade into one attribute to keep the vertex stride.
            vertices.push(x + dx, y + dy, z + dz, uv[index][0], uv[index][1], side * 2 + shade * tone);
          }
        }
      }
    }
  }
  return { opaque: new Float32Array(opaque), translucent: new Float32Array(translucent) };
}

/** Unit cube triangles for an overlay, slightly inflated to avoid depth fighting.
 * @param {string} texture */
export function cubeVertices(texture, inflate = 0.004) {
  const uv = textureUVs[texture];
  /** @type {number[]} */
  const vertices = [];
  for (let side = 0; side < faces.length; side++) {
    for (const index of triangles) {
      const corner = faces[side].corners[index];
      vertices.push(...corner.map(value => value ? 1 + inflate : -inflate), uv[index][0], uv[index][1], side * 2 + 1);
    }
  }
  return new Float32Array(vertices);
}
