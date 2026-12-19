import { Block } from './blocks.js';
import { Item, getItem, itemName } from './items.js';

/** @typedef {{id:number, count:number}} Amount */
/** @typedef {Readonly<{key:string, output:Readonly<Amount>, inputs:readonly Readonly<Amount>[], workbench:boolean}>} Recipe */

/** @param {string} key @param {Amount} output @param {Amount[]} inputs @param {boolean} workbench @returns {Recipe} */
function recipe(key, output, inputs, workbench = false) {
  return Object.freeze({ key, output: Object.freeze(output), inputs: Object.freeze(inputs.map(input => Object.freeze(input))), workbench });
}

/** Every recipe, in the order the crafting list shows them. Basic recipes work anywhere. */
export const recipes = Object.freeze([
  recipe('planks', { id: Block.OAK_PLANKS, count: 4 }, [{ id: Block.OAK_LOG, count: 1 }]),
  recipe('handle', { id: Item.HANDLE, count: 4 }, [{ id: Block.OAK_PLANKS, count: 2 }]),
  recipe('workbench', { id: Block.WORKBENCH, count: 1 }, [{ id: Block.OAK_PLANKS, count: 4 }]),
  recipe('timber-pick', { id: Item.TIMBER_PICK, count: 1 }, [{ id: Block.OAK_PLANKS, count: 3 }, { id: Item.HANDLE, count: 2 }], true),
  recipe('stone-pick', { id: Item.STONE_PICK, count: 1 }, [{ id: Block.COBBLESTONE, count: 3 }, { id: Item.HANDLE, count: 2 }], true),
  recipe('copper-pick', { id: Item.COPPER_PICK, count: 1 }, [{ id: Block.COPPER, count: 3 }, { id: Item.HANDLE, count: 2 }], true),
  recipe('furnace', { id: Block.FURNACE, count: 1 }, [{ id: Block.COBBLESTONE, count: 8 }], true),
  recipe('torch', { id: Block.TORCH, count: 4 }, [{ id: Item.HANDLE, count: 1 }, { id: Item.CHARCOAL, count: 1 }]),
  recipe('coal-torch', { id: Block.TORCH, count: 4 }, [{ id: Item.HANDLE, count: 1 }, { id: Item.COAL, count: 1 }]),
  recipe('gloam-lantern', { id: Block.GLOAM_LANTERN, count: 1 }, [{ id: Item.GLOAM_SHARD, count: 2 }, { id: Block.GLASS, count: 1 }], true),
  recipe('copper-helm', { id: Item.COPPER_HELM, count: 1 }, [{ id: Block.COPPER, count: 3 }], true),
  recipe('copper-mail', { id: Item.COPPER_MAIL, count: 1 }, [{ id: Block.COPPER, count: 5 }], true),
  recipe('copper-boots', { id: Item.COPPER_BOOTS, count: 1 }, [{ id: Block.COPPER, count: 2 }], true),
]);

/** "3 cobblestone and 2 handles" @param {Recipe} entry */
export function describeInputs(entry) {
  const parts = entry.inputs.map(({ id, count }) => {
    const name = itemName(id).toLowerCase();
    // Block materials read as mass nouns (3 cobblestone); other items take a plural (2 handles).
    return count + ' ' + (count > 1 && !getItem(id)?.block ? name + 's' : name);
  });
  return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1) : parts[0];
}

/** Why a recipe cannot be made now, or null when it can.
 * @param {import('./inventory.js').Inventory} inventory @param {Recipe} entry @param {boolean} atWorkbench */
export function blocker(inventory, entry, atWorkbench) {
  if (entry.workbench && !atWorkbench) return 'Needs a workbench';
  if (entry.inputs.some(({ id, count }) => inventory.count(id) < count)) return 'Missing materials';
  return null;
}

/** Make a recipe once. Nothing changes unless the ingredients are present and the result fits.
 * @param {import('./inventory.js').Inventory} inventory @param {Recipe} entry @param {boolean} atWorkbench
 * @returns {{ok:true} | {ok:false, reason:string}} */
export function craft(inventory, entry, atWorkbench) {
  const reason = blocker(inventory, entry, atWorkbench);
  if (reason) return { ok: false, reason };
  const before = inventory.serialize();
  for (const { id, count } of entry.inputs) inventory.remove(id, count);
  if (inventory.add(entry.output.id, entry.output.count) > 0) {
    inventory.load(before);
    return { ok: false, reason: 'No room in the inventory' };
  }
  return { ok: true };
}
