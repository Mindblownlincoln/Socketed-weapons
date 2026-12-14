import { MODULE_ID } from "./config.mjs";
import { escapeHtml as escape } from "/modules/smithy-lib/scripts/index.mjs";

/**
 * The Wayfinders weapon augmentations, taken from the "Weapon Augmentations" journal.
 *
 * Each entry keeps the journal's wording. Where an augment changes weapon properties or grants an attack it is
 * automated; the rest are shown on the item as rules text for the table to apply.
 *
 * Journal rules: augments can only be applied to non-magical weapons. A weapon takes as many augments as it
 * allows or requires hands to wield. A competent craftsman applies one for the base price; a player pays half the
 * base price in materials and spends an hour of downtime, if they pass the skill check. On a failure the materials
 * are lost, and on a natural 1 the weapon is destroyed.
 */

const lower = item => `${item.system?.type?.baseItem ?? ""} ${item.name}`.toLowerCase().replace(/[\s'-]+/g, "");
const props = item => new Set(item.system?.properties ?? []);
const named = (...names) => item => names.some(n => lower(item).includes(n));
const prop = key => item => props(item).has(key);
/** Matches the item's base weapon exactly (by base item, or by name when none is set). */
const isBase = (...keys) => item => {
  const base = item.system?.type?.baseItem;
  const id = base || item.name.toLowerCase().replace(/[\s'-]+/g, "");
  return keys.includes(id);
};
const any = (...tests) => item => tests.some(t => t(item));

export const CATEGORIES = {
  melee: "SOCKETS.Augment.Category.melee",
  ranged: "SOCKETS.Augment.Category.ranged",
  exclusive: "SOCKETS.Augment.Category.exclusive",
  shield: "SOCKETS.Augment.Category.shield"
};

/**
 * @typedef {object} Augment
 * @property {string} name
 * @property {string} category
 * @property {string[]} kinds        Host kinds: melee, ranged, shield, ammo.
 * @property {string} text           Rules text from the journal.
 * @property {string} restriction    Restriction text from the journal.
 * @property {Function} [test]       Whether a given item meets the restriction.
 * @property {Function} [innate]     Whether the base weapon comes with this augment built in.
 * @property {string} tool
 * @property {number} dc
 * @property {string} price
 * @property {boolean} [repeatable]
 * @property {{add?: string[], remove?: string[]}} [properties]  Weapon properties changed automatically.
 * @property {object[]} [changes]    Active effect changes applied to the wielder.
 * @property {string} [when]         Grip the automation needs ("both" for two-handed benefits).
 */

/** @type {Record<string, Augment>} */
export const AUGMENTS = {
  chained: {
    name: "Chained", category: "melee", kinds: ["melee"], tool: "Smith's Tools", dc: 17, price: "150 gp base",
    text: "Adds reach to the weapon. If it has the thrown property it has a reach of 20ft. If the wielder would miss with an attack against a creature further than 10ft away, that creature may attempt to grab the weapon with a contested athletics check. On a failure the wielder is considered grappled and disarmed.",
    restriction: "Light weapons", test: prop("lgt"), properties: { add: ["rch"] }
  },
  cleave: {
    name: "Cleave", innate: isBase("greataxe"), category: "melee", kinds: ["melee"], tool: "Smith's Tools", dc: 16, price: "80 gp base",
    text: "The weight of the weapon allows the wielder to continue the attack on to another creature. If the wielder kills a creature they may take any remaining damage to another creature in range, so long as that attack would hit them.",
    restriction: "Found on Great Axes: can be added to any axe and heavy weapons", test: any(named("axe"), prop("hvy"))
  },
  hooked: {
    name: "Hooked", innate: isBase("sickle", "flail", "trident", "whip"), category: "melee", kinds: ["melee"], tool: "Smith's Tools", dc: 17, price: "90 gp base",
    text: "When the wielder hits their first attack on a turn they may also attempt to grapple that creature.",
    restriction: "No limitations, found on Sickles, Flails, Tridents, and Whips"
  },
  longhandled: {
    name: "Longhandled", category: "melee", kinds: ["melee"], tool: "Smith's Tools", dc: 19, price: "120 gp base",
    text: "Weapon gains the Reach and Two Handed properties.",
    restriction: "Any weapon without the reach or two handed properties",
    test: item => !props(item).has("rch") && !props(item).has("two"), properties: { add: ["rch", "two"] }
  },
  rebalanced: {
    name: "Rebalanced", category: "melee", kinds: ["melee"], tool: "Smith's Tools", dc: 21, price: "100 gp base",
    text: "Adds the Finesse property to the weapon.",
    restriction: "Versatile and light weapons", test: any(prop("ver"), prop("lgt")), properties: { add: ["fin"] }
  },
  spiked: {
    name: "Spiked", category: "melee", kinds: ["melee", "shield"], tool: "Smith's Tools", dc: 15, price: "80 gp base",
    text: "Weapon gains a 1d4 bonus action attack per instance of this augment, using Dexterity as the attack modifier.",
    restriction: "Can be applied multiple times, to any weapons except whips. May be applied to shields",
    test: item => !named("whip")(item), repeatable: true
  },
  versatileDamage: {
    name: "Versatile Damage", innate: isBase("longsword"), category: "melee", kinds: ["melee"], tool: "Smith's Tools", dc: 15, price: "70 gp base",
    text: "While wielded in 2 hands the weapon can deal Slashing, Piercing, or Bludgeoning damage.",
    restriction: "Found on longswords: can be put on greatswords", test: named("longsword", "greatsword")
  },
  versatileGuard: {
    name: "Versatile Guard", innate: isBase("greatclub", "quarterstaff", "warhammer"), category: "melee", kinds: ["melee"], tool: "Smith's Tools", dc: 17, price: "160 gp base",
    text: "While a weapon with Versatile Guard is wielded in 2 hands, the wielder gets +1 bonus to their AC.",
    restriction: "Can be put on versatile weapons only, and is found on Greatclubs, Quarterstaffs, and Warhammers",
    test: prop("ver"), when: "both",
    changes: [{ key: "system.attributes.ac.bonus", type: "add", value: "1" }]
  },
  versatileReach: {
    name: "Versatile Reach", innate: isBase("spear"), category: "melee", kinds: ["melee"], tool: "Smith's Tools", dc: 16, price: "140 gp base",
    text: "While wielded in 2 hands the weapon has the reach property.",
    restriction: "Can be put on versatile weapons only, and is found on spears", test: prop("ver"),
    when: "both", properties: { add: ["rch"] }
  },
  wideGuard: {
    name: "Wide Guard", category: "melee", kinds: ["melee"], tool: "Smith's Tools", dc: 18, price: "150 gp base",
    text: "After this weapon hits a creature, the wielder gets a +1 to AC until their next turn. This bonus can only be applied once per round.",
    restriction: "Two-handed or versatile weapons", test: any(prop("two"), prop("ver"))
  },

  magazined: {
    name: "Magazined", category: "ranged", kinds: ["ranged"], tool: "Tinker's Tools", dc: 20, price: "220 gp base",
    text: "Removes the Loading property from the weapon.",
    restriction: "Crossbows", test: named("crossbow"), properties: { remove: ["lod"] }
  },
  highstrung: {
    name: "Highstrung", category: "ranged", kinds: ["ranged"], tool: "Tinker's Tools", dc: 19, price: "180 gp base",
    text: "When applied to a weapon, it will use Strength rather than Dexterity for its attack modifiers.",
    restriction: "Bows and crossbows", test: named("bow")
  },
  barbed: {
    name: "Barbed", category: "ranged", kinds: ["ammo"], tool: "Smith's Tools", dc: 15, price: "100 gp base price per 10 pieces",
    text: "Add proficiency to damage against unarmored foes.", restriction: "Ammunition"
  },
  bodkin: {
    name: "Bodkin", category: "ranged", kinds: ["ammo"], tool: "Smith's Tools", dc: 15, price: "120 gp base price per 10 pieces",
    text: "+1 to hit armored foes.", restriction: "Ammunition"
  },
  forked: {
    name: "Forked", category: "ranged", kinds: ["ammo"], tool: "Smith's Tools", dc: 15, price: "110 gp base price per 10 pieces",
    text: "+1 to hit flying foes.", restriction: "Ammunition"
  },

  twist: {
    name: "Twist", innate: isBase("dagger", "shortsword", "warpick", "rapier"), category: "exclusive", kinds: ["melee"], tool: "", dc: 0, price: "",
    text: "A weapon with the twist property allows the wielder to use their reaction to twist the weapon to deal an additional +2 to damage on hit. This damage is affected by magical bonuses to weapon damage.",
    restriction: "Found on Dagger/Shortsword/Warpick/Rapier exclusively", test: named("dagger", "shortsword", "warpick", "rapier")
  },
  elasticCord: {
    name: "Elastic Cord", innate: isBase("whip"), category: "exclusive", kinds: ["melee"], tool: "", dc: 0, price: "",
    text: "While using a whip to grapple a creature, you may use sleight of hand in place of athletics to grapple the creature.",
    restriction: "Whips only", test: named("whip")
  },
  bullseye: {
    name: "Bulls-eye", innate: isBase("dart"), category: "exclusive", kinds: ["ranged", "melee"], tool: "", dc: 0, price: "",
    text: "When you score a critical hit with a dart, it will instead do 12+ damage modifiers in damage.",
    restriction: "Darts only", test: named("dart")
  },
  trauma: {
    name: "Trauma", innate: isBase("mace", "club"), category: "exclusive", kinds: ["melee"], tool: "", dc: 0, price: "",
    text: "When you score a critical hit with a club or mace, the foe hit makes one less attack on its next turn.",
    restriction: "Mace and club only", test: named("mace", "club")
  },

  towered: {
    name: "Towered", category: "shield", kinds: ["shield"], tool: "Smith's Tools", dc: 18, price: "120 gp base",
    text: "Ranged attacks have disadvantage against the wielder. Gains the heavy property.", restriction: "Shields"
  },
  armStrapped: {
    name: "Arm Strapped", category: "shield", kinds: ["shield"], tool: "Smith's Tools", dc: 15, price: "90 gp base",
    text: "Shield will only give +1 to AC, but allows the use of light weapons in that hand, which attack at a -1 penalty.",
    restriction: "Shields"
  },
  lockingShield: {
    name: "Locking Shield", category: "shield", kinds: ["shield"], tool: "Smith's Tools", dc: 17, price: "240 gp base",
    text: "Those wielding locking shields may lock their shield with other shield wielding allies within 5ft of them and vice versa as a reaction. Those locked with their shields gain a +1 bonus to AC and Dexterity Saves per shield they are locked with (max of +2). Creatures standing directly behind a group of 3 shield locked creatures gain half cover.",
    restriction: "Shields"
  },
  lanternShield: {
    name: "Lantern Shield", category: "shield", kinds: ["shield"], tool: "Smith's Tools", dc: 21, price: "350 gp base",
    text: "Allows for the addition of a lantern into a shield which sheds 15ft bright light and another 15ft dim light. You can press a button on the handle to brighten the light momentarily. Creatures in a 10ft cone in front of you must make a DC 13 Constitution save or be blinded until the end of their next turn. This consumes all the oil in the shield.",
    restriction: "Shields"
  }
};

/* -------------------------------------------- */
/*  Hosts                                       */
/* -------------------------------------------- */

/**
 * What kind of augmentable item this is, if any.
 * @param {Item} item
 * @returns {"melee"|"ranged"|"shield"|"ammo"|null}
 */
export function augmentKind(item) {
  const type = item?.system?.type?.value;
  switch ( item?.type ) {
    case "weapon": return String(type).endsWith("R") ? "ranged" : "melee";
    case "equipment": return type === "shield" ? "shield" : null;
    case "consumable": return type === "ammo" ? "ammo" : null;
    default: return null;
  }
}

/** Augments currently on an item, in the order they were added. */
export function currentAugments(item) {
  const raw = item.flags?.[MODULE_ID]?.augments ?? {};
  return Object.entries(raw)
    .map(([id, a]) => ({ id, key: a?.key, sort: Number(a?.sort) || 0 }))
    .filter(a => a.key in AUGMENTS)
    .sort((a, b) => a.sort - b.sort);
}

/**
 * Augments that come built in with the item's base weapon (e.g. Twist on a dagger). They need no slot and cannot be
 * removed, and they are not counted against the item's augment limit.
 * @returns {string[]}  Augment keys.
 */
export function innateAugments(item) {
  const kind = augmentKind(item);
  if ( !kind ) return [];
  return Object.entries(AUGMENTS).filter(([, a]) => a.innate?.(item) && a.kinds.includes(kind)).map(([key]) => key);
}

/** How many augments an item can take: one per hand it allows or needs. */
export function augmentSlots(item) {
  const override = item.flags?.[MODULE_ID]?.augmentSlots;
  if ( (override !== undefined) && (override !== null) && (override !== "") && Number.isFinite(Number(override)) ) {
    return Math.max(Number(override), 0);
  }
  if ( item.type !== "weapon" ) return 1;
  const p = props(item);
  return (p.has("two") || p.has("ver") || p.has("hvy")) ? 2 : 1;
}

/** Whether an item is magical, which stops augments being applied to it. */
export const isMagical = item => props(item).has("mgc") || !!Number(item.system?.magicalBonus);

/**
 * Check whether an augment can be added.
 * @param {Item} item
 * @param {string} key
 * @param {boolean} [ignoreRestrictions=false]
 * @returns {string|null}  Localisation key of the reason it is refused.
 */
export function augmentRefusal(item, key, ignoreRestrictions = false) {
  const augment = AUGMENTS[key];
  const kind = augmentKind(item);
  if ( !augment || !kind ) return "SOCKETS.Augment.Refuse.Host";
  if ( isMagical(item) ) return "SOCKETS.Augment.Refuse.Magical";
  const have = currentAugments(item);
  if ( have.length >= augmentSlots(item) ) return "SOCKETS.Augment.Refuse.Slots";
  if ( !augment.repeatable && (have.some(a => a.key === key) || innateAugments(item).includes(key)) ) {
    return "SOCKETS.Augment.Refuse.Duplicate";
  }
  if ( ignoreRestrictions ) return null;
  if ( !augment.kinds.includes(kind) ) return "SOCKETS.Augment.Refuse.Kind";
  if ( augment.test && !augment.test(item) ) return "SOCKETS.Augment.Refuse.Restricted";
  return null;
}

/* -------------------------------------------- */
/*  Automation                                  */
/* -------------------------------------------- */

/** Keys of every augment that currently applies to an item, built in or added, whose conditions are met. */
function activeAugmentKeys(item) {
  const grip = item.flags?.[MODULE_ID]?.grip ?? null;
  return [...innateAugments(item), ...currentAugments(item).map(a => a.key)]
    .filter(key => !AUGMENTS[key].when || (AUGMENTS[key].when === grip));
}

/** Weapon properties changed by an item's augments. */
export function augmentProperties(item) {
  const add = new Set();
  const remove = new Set();
  for ( const key of activeAugmentKeys(item) ) {
    for ( const p of AUGMENTS[key].properties?.add ?? [] ) add.add(p);
    for ( const p of AUGMENTS[key].properties?.remove ?? [] ) remove.add(p);
  }
  return { add, remove };
}

/** Effect changes granted to the wielder by an item's augments (for example Versatile Guard's +1 AC). */
export function augmentChanges(item) {
  return activeAugmentKeys(item).flatMap(key => (AUGMENTS[key].changes ?? []).map(c => ({ ...c })));
}

/** A 16-character activity ID for the nth spike. */
const spikeId = n => `augspike${String(n).padStart(8, "0")}`;

/**
 * Activities granted by an item's augments (one 1d4 Dexterity bonus-action attack per Spiked).
 * @returns {Record<string, object>}
 */
export function augmentActivities(item) {
  const out = {};
  currentAugments(item).filter(a => a.key === "spiked").forEach((a, n) => {
    const id = spikeId(n);
    out[id] = {
      _id: id, type: "attack", name: game.i18n.format("SOCKETS.Augment.SpikeAttack", { n: n + 1 }),
      img: item.img,
      activation: { type: "bonus", value: null },
      attack: { ability: "dex", type: { value: "melee", classification: "weapon" } },
      damage: { includeBase: false, parts: [{ number: 1, denomination: 4, types: ["piercing"] }] }
    };
  });
  return out;
}

/** Add an augment. */
export async function addAugment(item, key, { ignoreRestrictions = false } = {}) {
  const reason = augmentRefusal(item, key, ignoreRestrictions);
  if ( reason ) {
    ui.notifications.warn(game.i18n.format("SOCKETS.Augment.Refuse.Message", {
      augment: AUGMENTS[key]?.name ?? key, reason: game.i18n.localize(reason)
    }));
    return false;
  }
  await item.update({ [`flags.${MODULE_ID}.augments.${foundry.utils.randomID(8)}`]: { key, sort: Date.now() } });
  return true;
}

/** Remove an augment instance. */
export function removeAugment(item, id) {
  return item.update({ [`flags.${MODULE_ID}.augments.-=${id}`]: null });
}

/* -------------------------------------------- */
/*  Description                                 */
/* -------------------------------------------- */

/**
 * HTML listing an item's augments (built in and added) for its description, or an empty string if it has none.
 * @param {Item} item
 * @returns {string}
 */
export function augmentDescription(item) {
  if ( !augmentKind(item) ) return "";
  const innate = innateAugments(item).map(key => ({ key, innate: true }));
  const added = currentAugments(item).map(a => ({ key: a.key, innate: false }));
  const all = [...innate, ...added];
  if ( !all.length ) return "";
  const builtIn = game.i18n.localize("SOCKETS.Augment.Innate");
  const rows = all.map(({ key, innate: isInnate }) => {
    const a = AUGMENTS[key];
    return `<li><strong>${escape(a.name)}</strong>${isInnate ? ` <em>(${escape(builtIn)})</em>` : ""}: ${escape(a.text)}</li>`;
  }).join("");
  return `<section class="socketed-augments"><h4>${escape(game.i18n.localize("SOCKETS.Augment.Title"))}</h4><ul>${rows}</ul></section>`;
}
