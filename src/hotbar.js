import { Block, getBlock } from './blocks.js';

const defaults = [
  Block.GRASS, Block.DIRT, Block.STONE, Block.SAND, Block.COBBLESTONE,
  Block.OAK_LOG, Block.OAK_PLANKS, Block.BRICKS, Block.GLASS,
];

export class Hotbar {
  /** @type {number[]} */
  slots = [...defaults];
  index = 0;

  get selected() {
    return this.slots[this.index];
  }

  /** @param {number} index */
  select(index) {
    if (Number.isInteger(index) && index >= 0 && index < this.slots.length) this.index = index;
  }

  /** @param {number} direction */
  cycle(direction) {
    if (!Number.isFinite(direction)) return;
    const count = this.slots.length;
    this.select((this.index + Math.sign(direction) + count) % count);
  }

  /** @param {number} id */
  pick(id) {
    if (id === Block.AIR || id === Block.WATER || id === Block.BEDROCK || !getBlock(id)) return;
    const existing = this.slots.indexOf(id);
    if (existing >= 0) this.select(existing);
    else this.slots[this.index] = id;
  }
}
