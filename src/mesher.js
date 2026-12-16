import { Block, blocks } from './blocks.js';
import { CHUNK_SIZE, HEIGHT } from './settings.js';
import { cellIndex, hash } from './terrain.js';
import { textureUVs } from './textures.js';
import { OPEN_SKY, lightChunk } from './lighting.js';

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
/**
 * The last vertex value packs the face, its shade and the light that falls on it:
 * light × 16 + face × 2 + shade, where light is sky × 16 + block. Shade stays below 2.
 * @param {number} side @param {number} shade @param {number} light */
export function packShade(side, shade, light) {
  return light * 16 + side * 2 + shade;
}
// Two crossed quads for a post such as a torch, each drawn from both sides.
const postQuads = [
  [[0.15, 0, 0.15], [0.15, 1, 0.15], [0.85, 1, 0.85], [0.85, 0, 0.85]],
  [[0.85, 0, 0.15], [0.85, 1, 0.15], [0.15, 1, 0.85], [0.15, 0, 0.85]],
];
const masksFaces = blocks.map(block => block.id !== Block.AIR && block.opacity === 'opaque');

/** @param {World} world @param {Chunk} chunk */
export function buildChunkMesh(world, chunk) {
  const { cx, cz, cells, topY } = chunk;
  const light = lightChunk(world, chunk);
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
        if (blocks[id].post) {
          const uv = textureUVs[blocks[id].textures.side];
          const own = light(x, y, z);
          for (const quad of postQuads) {
            // Corners 0–3 run bottom, top, top, bottom: map them onto the tile like a cube's side.
            for (const order of [triangles, [...triangles].reverse()]) {
              for (const index of order) {
                const [dx, dy, dz] = quad[index];
                opaque.push(x + dx, y + dy, z + dz, uv[index][0], uv[index][1], packShade(0, 1, own));
              }
            }
          }
          continue;
        }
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
          const { normal, shade, corners } = faces[side];
          const uv = textureUVs[side === 2 ? textures.top : side === 3 ? textures.bottom : textures.side];
          // A face takes the light of the cell it faces.
          const lit = light(x + normal[0], y + normal[1], z + normal[2]);
          for (const index of triangles) {
            const [dx, dy, dz] = corners[index];
            vertices.push(x + dx, y + dy, z + dz, uv[index][0], uv[index][1], packShade(side, shade * tone, lit));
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
      vertices.push(...corner.map(value => value ? 1 + inflate : -inflate), uv[index][0], uv[index][1],
        packShade(side, 1, OPEN_SKY));
    }
  }
  return new Float32Array(vertices);
}
