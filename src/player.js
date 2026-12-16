import { HEIGHT } from './world.js';
import { Block, blocks, supportsPost } from './blocks.js';
import { MAX_POSITION } from './settings.js';

/** @typedef {import('./world.js').Vec3} Vec3 */
/** @typedef {import('./world.js').World} World */

export const EYE = 1.55;
/** Eye height while crouching. */
export const CROUCH_EYE = 1.27;
export const FIXED_STEP = 1 / 120;
export const MAX_FRAME_TIME = 0.1;
const BODY_HEIGHT = 1.78;
const RADIUS = 0.29;
const EPSILON = 0.00001;

/** @param {Vec3} feet @param {Vec3} cell */
export function overlapsBlock(feet, cell) {
  const [x, y, z] = feet;
  const [bx, by, bz] = cell;
  return x + RADIUS > bx + EPSILON && x - RADIUS < bx + 1 - EPSILON &&
    y + BODY_HEIGHT > by + EPSILON && y < by + 1 - EPSILON &&
    z + RADIUS > bz + EPSILON && z - RADIUS < bz + 1 - EPSILON;
}

/** An upright box standing on its feet: half its width, and its height. */
/** @typedef {{radius:number, height:number}} Body */
const PLAYER_BODY = Object.freeze({ radius: RADIUS, height: BODY_HEIGHT });
const CROUCH_BODY = Object.freeze({ radius: RADIUS, height: 1.48 });
const WALK_SPEED = 4.1;
const SPRINT_SPEED = 6.1;
const CROUCH_SPEED = 1.3;

/** Whether a body overlaps solid terrain. Unloaded terrain counts as solid.
 * @param {World} world @param {Vec3} feet @param {Body} body */
export function collides(world, feet, { radius, height } = PLAYER_BODY) {
  const [x, y, z] = feet;
  if (y < 0) return true;
  for (let iz = Math.floor(z - radius + EPSILON); iz <= Math.floor(z + radius - EPSILON); iz++) {
    for (let ix = Math.floor(x - radius + EPSILON); ix <= Math.floor(x + radius - EPSILON); ix++) {
      if (!world.isLoaded(ix, iz)) return true;
      for (let iy = Math.floor(y + EPSILON); iy <= Math.min(HEIGHT - 1, Math.floor(y + height - EPSILON)); iy++) {
        if (blocks[world.get(ix, iy, iz)].solid) return true;
      }
    }
  }
  return false;
}

/** Whether solid ground lies just below any part of a body's footprint. @param {World} world @param {Vec3} feet @param {Body} body */
function supported(world, [x, y, z], { radius }) {
  const below = Math.floor(y - 0.05);
  for (let iz = Math.floor(z - radius + EPSILON); iz <= Math.floor(z + radius - EPSILON); iz++) {
    for (let ix = Math.floor(x - radius + EPSILON); ix <= Math.floor(x + radius - EPSILON); ix++) {
      if (blocks[world.get(ix, below, iz)].solid) return true;
    }
  }
  return false;
}

/** Move a body along one axis, stopping against solid terrain. Returns false when it was blocked.
 * @param {World} world @param {Vec3} feet @param {number} axis @param {number} amount @param {Body} body */
export function moveAxis(world, feet, axis, amount, body = PLAYER_BODY) {
  if (amount === 0) return true;
  const original = feet[axis];
  feet[axis] = original + amount;
  if (!collides(world, feet, body)) return true;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 14; i++) {
    const fraction = (low + high) / 2;
    feet[axis] = original + amount * fraction;
    if (collides(world, feet, body)) high = fraction;
    else low = fraction;
  }
  feet[axis] = original + amount * low;
  return false;
}

export class Player {
  /** @type {Vec3} */
  feet;
  yaw = Math.PI;
  pitch = -0.18;
  grounded = false;
  velocityY = 0;
  /** Crouching lowers the view and body, slows walking and keeps the player on ledges. */
  crouching = false;

  /** @param {World} world */
  constructor(world) {
    this.spawn = world.terrain.spawn();
    this.feet = [...this.spawn];
  }

  respawnOutOfBounds() {
    const [x, y, z] = this.feet;
    if (Math.abs(x) <= MAX_POSITION && y >= 0 && y <= HEIGHT + 10 && Math.abs(z) <= MAX_POSITION) return false;
    this.respawn();
    return true;
  }

  /** Return to the deterministic world spawn. */
  respawn() {
    this.feet = [...this.spawn];
    this.velocityY = 0;
    this.grounded = false;
  }

  /** @param {World} world */
  recoverPosition(world) {
    // Wait until the full body footprint is available before checking the restored pose.
    const [x, y, z] = this.feet;
    if (!world.isLoaded(x - RADIUS, z - RADIUS) || !world.isLoaded(x + RADIUS, z - RADIUS) ||
        !world.isLoaded(x - RADIUS, z + RADIUS) || !world.isLoaded(x + RADIUS, z + RADIUS) ||
        !collides(world, this.feet)) return false;
    for (let height = Math.floor(y) + 1; height <= HEIGHT; height++) {
      this.feet[1] = height;
      if (!collides(world, this.feet)) break;
    }
    this.velocityY = 0;
    this.grounded = false;
    return true;
  }

  /** @param {number} dx @param {number} dy */
  look(dx, dy) {
    this.yaw = (this.yaw + dx * 0.0024) % (Math.PI * 2);
    this.pitch = Math.max(-1.54, Math.min(1.54, this.pitch - dy * 0.0024));
  }

  /** @returns {Vec3} */
  get direction() {
    return [Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch)];
  }

  /** @returns {Vec3} */
  get eye() {
    return [this.feet[0], this.feet[1] + (this.crouching ? CROUCH_EYE : EYE), this.feet[2]];
  }

  /** The collision box for the current stance. */
  get body() {
    return this.crouching ? CROUCH_BODY : PLAYER_BODY;
  }

  /** Advance by one fixed step. Crouching overrides sprinting.
   * @param {World} world @param {ReadonlySet<string>} keys @param {number} dt @param {boolean} jump @param {boolean} sprint
   * @param {boolean} crouch */
  step(world, keys, dt, jump, sprint = false, crouch = false) {
    // Stand up only where there is headroom.
    if (crouch) this.crouching = true;
    else if (this.crouching && !collides(world, this.feet, PLAYER_BODY)) this.crouching = false;
    const body = this.body;
    const forward = Number(keys.has('KeyW')) - Number(keys.has('KeyS'));
    const right = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
    const swimming = world.get(Math.floor(this.feet[0]), Math.floor(this.feet[1] + 0.15), Math.floor(this.feet[2])) === Block.WATER;
    const fast = sprint && !this.crouching;
    const pace = swimming ? (fast ? 3.9 : 2.9) : this.crouching ? CROUCH_SPEED : fast ? SPRINT_SPEED : WALK_SPEED;
    const speed = pace * dt / (Math.hypot(forward, right) || 1);
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    // A crouching player on the ground cannot step off a ledge.
    const guard = this.crouching && this.grounded && !swimming;
    for (const [axis, amount] of /** @type {const} */ ([[0, speed * (forward * sin + right * cos)], [2, speed * (-forward * cos + right * sin)]])) {
      const before = this.feet[axis];
      moveAxis(world, this.feet, axis, amount, body);
      if (guard && !supported(world, this.feet, body)) this.feet[axis] = before;
    }
    if (swimming) {
      // A surface stroke clears a one-block shoreline. Releasing Space lets the player dive.
      const rise = jump || keys.has('Space');
      this.velocityY = rise ? 6.2 : Math.max(-2.4, this.velocityY - 14 * dt);
    } else {
      if (jump && this.grounded) this.velocityY = 7.2;
      this.velocityY = Math.max(-21, this.velocityY - 20 * dt);
    }
    const moved = moveAxis(world, this.feet, 1, this.velocityY * dt, body);
    this.grounded = !moved && this.velocityY < 0;
    if (!moved) this.velocityY = 0;
  }
}

/** @param {World} world @param {Player} player @param {ReturnType<typeof import('./world.js').pickBlock>} hit @param {number} material */
export function editBlock(world, player, hit, material) {
  if (!hit || world.get(...hit.cell) !== hit.material) return false;
  if (material === Block.AIR) return hit.cell[1] > 0 && world.set(...hit.cell, Block.AIR);
  const cell = hit.previous;
  if (!cell || overlapsBlock(player.feet, cell)) return false;
  const previous = world.get(...cell);
  // A post such as a torch stands only on a solid block, and never in water.
  if (blocks[material]?.post && (previous !== Block.AIR || !supportsPost(world.get(cell[0], cell[1] - 1, cell[2])))) return false;
  return (previous === Block.AIR || previous === Block.WATER) && world.set(...cell, material);
}
