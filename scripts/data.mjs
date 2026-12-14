import { poolCharges } from "./logic.mjs";
import { augmentProperties, augmentDescription } from "./augments.mjs";
import { filterAttackModes } from "./hands.mjs";

/**
 * Extend the weapon data model so stored items add to the weapon's charge pool. Weapons without sockets are
 * unaffected. The pool is added after dnd5e has prepared the weapon's own uses, so the weapon's recovery
 * rules (and nothing from the stored items) decide when the pool refills.
 */
/** Add the item's augments to its displayed description. The stored description is never changed. */
function appendDescription(system) {
  const html = augmentDescription(system.parent);
  if ( html && system.description ) system.description.value = `${system.description.value ?? ""}${html}`;
}

export function extendWeaponModel() {
  const Base = CONFIG.Item.dataModels.weapon;
  class SocketedWeaponData extends Base {
    /** Attack modes follow how the weapon is held. */
    get attackModes() {
      return filterAttackModes(super.attackModes, this.parent);
    }

    /** @inheritDoc */
    prepareFinalData(...args) {
      super.prepareFinalData(...args);
      appendDescription(this);
      const { add, remove } = augmentProperties(this.parent);
      for ( const p of add ) this.properties.add(p);
      for ( const p of remove ) this.properties.delete(p);
      const pool = poolCharges(this.parent);
      if ( !pool || !this.uses ) return;
      this.uses.max = (Number(this.uses.max) || 0) + pool;
      this.uses.value = Math.clamp(this.uses.max - (this.uses.spent ?? 0), 0, this.uses.max);
    }
  }
  CONFIG.Item.dataModels.weapon = SocketedWeaponData;
}

/** Shields and ammunition only need their description extended. */
export function extendDescriptionModels() {
  for ( const type of ["equipment", "consumable"] ) {
    const Base = CONFIG.Item.dataModels[type];
    CONFIG.Item.dataModels[type] = class extends Base {
      /** @inheritDoc */
      prepareFinalData(...args) {
        super.prepareFinalData(...args);
        appendDescription(this);
      }
    };
  }
}
