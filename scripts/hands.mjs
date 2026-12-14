import { MODULE_ID } from "./config.mjs";
import { currentAugments } from "./augments.mjs";

/**
 * Hands: each weapon or shield can be held in the main hand, the off hand, or both hands. Holding an item equips it.
 * Rules applied (5e):
 *  - A creature has two hands. The main hand and off hand each hold one item; "both" uses the two together.
 *  - Shields are held in the off hand.
 *  - Two-handed weapons need both hands. Versatile weapons can use one or both (the attack mode follows the grip).
 *  - Any one-handed weapons can be held one in each hand. Only light weapons get the bonus-action off-hand attack
 *    (without the ability modifier on damage), which dnd5e's own off-hand attack mode handles.
 */

export const GRIPS = {
  main: "SOCKETS.Hands.main",
  off: "SOCKETS.Hands.off",
  both: "SOCKETS.Hands.both"
};

const props = item => new Set(item.system?.properties ?? []);

/** Whether an item can be held: a weapon or a shield. */
export const isHoldable = item => (item?.type === "weapon")
  || ((item?.type === "equipment") && (item.system?.type?.value === "shield"));

const isShield = item => item.type === "equipment";

/** A weapon carrying two augments is too unwieldy for one hand: it can only be held in both. */
const needsBothHands = item => (item.type === "weapon") && (currentAugments(item).length >= 2);

/** The grip an item is held with, if any. */
export const gripOf = item => item?.flags?.[MODULE_ID]?.grip ?? null;

/** Whether two grips want the same hand. */
const overlaps = (a, b) => a && b && ((a === "both") || (b === "both") || (a === b));

/**
 * The grips that make sense for an item at all: shields only go in the off hand, two-handed weapons only use both
 * hands, and only versatile weapons can choose between one and two hands.
 * @returns {string[]}
 */
export function allowedGrips(item) {
  if ( !isHoldable(item) ) return [];
  if ( isShield(item) ) return ["off"];
  const p = props(item);
  if ( p.has("two") && !p.has("ver") ) return ["both"];
  return p.has("ver") ? ["main", "off", "both"] : ["main", "off"];
}

/**
 * Check whether an item may be held with a grip.
 * @returns {string|null}  Localisation key of the reason it may not.
 */
export function gripRefusal(item, grip) {
  const actor = item.actor;
  if ( !actor ) return "SOCKETS.Refuse.NotOwned";
  if ( !isHoldable(item) ) return "SOCKETS.Hands.Refuse.NotHoldable";
  const p = props(item);

  if ( isShield(item) ) return (grip === "off") ? null : "SOCKETS.Hands.Refuse.ShieldOff";
  if ( p.has("two") && !p.has("ver") && (grip !== "both") ) return "SOCKETS.Hands.Refuse.NeedsBoth";
  if ( needsBothHands(item) && (grip !== "both") ) return "SOCKETS.Hands.Refuse.AugmentedBoth";
  if ( (grip === "both") && !p.has("two") && !p.has("ver") && !needsBothHands(item) ) return "SOCKETS.Hands.Refuse.NoBoth";

  return null;
}

/**
 * Hold an item (or put it down with `null`). Anything in the way is put down, and held items are equipped.
 * @param {Item} item
 * @param {"main"|"off"|"both"|null} grip
 * @returns {Promise<boolean>}
 */
export async function setGrip(item, grip) {
  const actor = item.actor;
  if ( !actor ) return false;
  if ( grip ) {
    const reason = gripRefusal(item, grip);
    if ( reason ) {
      ui.notifications.warn(game.i18n.format("SOCKETS.Hands.Refuse.Message", {
        item: item.name, grip: game.i18n.localize(GRIPS[grip]), reason: game.i18n.localize(reason)
      }));
      return false;
    }
  }
  const updates = [];
  if ( grip ) {
    for ( const other of actor.items ) {
      if ( (other.id !== item.id) && overlaps(gripOf(other), grip) ) {
        updates.push({ _id: other.id, [`flags.${MODULE_ID}.-=grip`]: null, "system.equipped": false });
      }
    }
  }
  updates.push({
    _id: item.id,
    [grip ? `flags.${MODULE_ID}.grip` : `flags.${MODULE_ID}.-=grip`]: grip ?? null,
    "system.equipped": !!grip
  });
  await actor.updateEmbeddedDocuments("Item", updates, { socketHands: true });
  return true;
}

/** Pick a free hand for an item that has just been equipped without one. */
export async function autoGrip(item) {
  const actor = item.actor;
  if ( !actor || !isHoldable(item) || gripOf(item) ) return;
  const p = props(item);
  const free = grip => !actor.items.some(i => (i.id !== item.id) && overlaps(gripOf(i), grip));
  let choice = null;
  if ( isShield(item) ) choice = "off";
  else if ( p.has("two") && !p.has("ver") ) choice = "both";
  else if ( free("main") ) choice = "main";
  else if ( free("off") ) choice = "off";
  if ( choice && !gripRefusal(item, choice) ) await setGrip(item, choice);
}

/**
 * Restrict a weapon's attack modes to the way it is held.
 * @param {object[]} modes  The modes dnd5e offers.
 * @param {Item} item
 */
export function filterAttackModes(modes, item) {
  const grip = gripOf(item);
  if ( !grip ) return modes;
  const allowed = {
    main: ["oneHanded", "thrown", "ranged"],
    off: ["offhand", "thrown-offhand"],
    both: ["twoHanded", "ranged"]
  }[grip];
  const kept = modes.filter(m => !m.rule && allowed.includes(m.value));
  return kept.length ? kept : modes;
}

/**
 * Move a held item to a grip it is still allowed, for example after a second augment makes it need both hands.
 * @param {Item} item
 */
export async function enforceGrip(item) {
  const grip = gripOf(item);
  if ( !grip || allowedGrips(item).includes(grip) ) return;
  const next = allowedGrips(item)[0] ?? null;
  if ( !(next && await setGrip(item, next)) ) await setGrip(item, null);
}
