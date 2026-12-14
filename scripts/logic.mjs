import { MODULE_ID, getConfig } from "./config.mjs";
import { augmentActivities, augmentChanges } from "./augments.mjs";

const { deepClone, objectsEqual, isEmpty, diffObject } = foundry.utils;

/* -------------------------------------------- */
/*  Capacity and progression                    */
/* -------------------------------------------- */

/** Current value of the progress track that unlocks tiers. */
export function progressValue(host, cfg = getConfig(host)) {
  const actor = host.actor;
  switch ( cfg.progress.source ) {
    case "level": return Number(actor?.system.details?.level ?? 0) || 0;
    case "prof": return Number(actor?.system.attributes?.prof ?? 0) || 0;
    default: return cfg.progress.value;
  }
}

/** Tiers whose threshold has been reached. */
export const unlockedTiers = (host, cfg = getConfig(host)) => {
  const value = progressValue(host, cfg);
  return cfg.tiers.filter(t => value >= t.at);
};

/** Total slots: base capacity plus every unlocked tier. */
export function capacity(host, cfg = getConfig(host)) {
  return cfg.capacity + unlockedTiers(host, cfg).reduce((n, t) => n + t.slots, 0);
}

/**
 * Stored entries resolved to items. Entries beyond capacity are dormant: kept, but contributing nothing.
 * @returns {{entry: object, item: Item|null, active: boolean}[]}
 */
export function resolveStored(host, cfg = getConfig(host)) {
  const slots = capacity(host, cfg);
  let used = 0;
  return cfg.stored.map(entry => {
    const item = host.actor?.items.get(entry.id) ?? null;
    const active = !!item && entry.enabled && (used++ < slots) && cfg.enabled;
    return { entry, item, active };
  });
}

/* -------------------------------------------- */
/*  Filters                                     */
/* -------------------------------------------- */

const asList = value => (value instanceof Set) ? [...value] : Array.isArray(value) ? value : [value];

const matches = (pattern, name) => {
  try { return new RegExp(pattern, "i").test(name); } catch(err) { return false; }
};

/**
 * Check whether an item may be stored in a host.
 * @returns {string|null}  A localisation key for the reason it is refused, or null if accepted.
 */
export function refusal(host, item, cfg = getConfig(host)) {
  if ( !host.actor ) return "SOCKETS.Refuse.NotOwned";
  if ( item.id === host.id ) return "SOCKETS.Refuse.Self";
  const stored = item.flags?.[MODULE_ID]?.storedIn;
  if ( stored && (stored !== host.id) && host.actor.items.has(stored) ) return "SOCKETS.Refuse.InOther";
  if ( cfg.stored.some(e => e.id === item.id) ) return "SOCKETS.Refuse.Already";

  const f = cfg.filters;
  const types = Object.keys(f.types).filter(k => f.types[k]);
  if ( types.length && !types.includes(item.type) ) return "SOCKETS.Refuse.Type";

  const rarities = Object.keys(f.rarities).filter(k => f.rarities[k]);
  if ( rarities.length ) {
    const own = asList(item.system.rarities ?? item.system.rarity ?? "").map(r => r || "mundane");
    if ( !own.some(r => rarities.includes(r)) ) return "SOCKETS.Refuse.Rarity";
  }
  if ( f.magical && !asList(item.system.properties ?? []).includes("mgc") ) return "SOCKETS.Refuse.Magical";
  if ( f.include && !matches(f.include, item.name) ) return "SOCKETS.Refuse.Include";
  if ( f.exclude && matches(f.exclude, item.name) ) return "SOCKETS.Refuse.Exclude";

  const limit = Number(f.limits[item.type]);
  if ( limit > 0 ) {
    const count = cfg.stored.filter(e => host.actor.items.get(e.id)?.type === item.type).length;
    if ( count >= limit ) return "SOCKETS.Refuse.TypeLimit";
  }
  if ( cfg.stored.length >= capacity(host, cfg) ) return "SOCKETS.Refuse.Full";
  return null;
}

/* -------------------------------------------- */
/*  Store / release                             */
/* -------------------------------------------- */

const opts = () => ({ socketSync: true });

/** Transfer effects that a stored item would otherwise apply to the actor on its own. */
const liveEffects = item => item.effects.filter(e => e.transfer && !e.disabled);

/** Disable a stored item's own transfer effects; the host re-applies them without stacking. */
async function suppressEffects(item) {
  const updates = liveEffects(item).map(e => ({ _id: e.id, disabled: true, [`flags.${MODULE_ID}.suppressed`]: true }));
  if ( updates.length ) await item.updateEmbeddedDocuments("ActiveEffect", updates, opts());
}

/** Undo {@link suppressEffects}. */
async function restoreEffects(item) {
  const updates = item.effects.filter(e => e.flags?.[MODULE_ID]?.suppressed)
    .map(e => ({ _id: e.id, disabled: false, [`flags.${MODULE_ID}.-=suppressed`]: null }));
  if ( updates.length ) await item.updateEmbeddedDocuments("ActiveEffect", updates, opts());
}

/** Release an item from whatever host holds it. */
export async function releaseItem(item) {
  await restoreEffects(item);
  if ( item.flags?.[MODULE_ID]?.storedIn ) await item.unsetFlag(MODULE_ID, "storedIn");
}

/**
 * Store an item (already on the same actor) in a host.
 * @returns {Promise<boolean>}
 */
export async function storeItem(host, item) {
  const cfg = getConfig(host);
  if ( !cfg.enabled ) return false;
  const reason = refusal(host, item, cfg);
  if ( reason ) {
    ui.notifications.warn(game.i18n.format("SOCKETS.Refuse.Message", {
      item: item.name, reason: game.i18n.localize(reason)
    }));
    return false;
  }
  await suppressEffects(item);
  await item.setFlag(MODULE_ID, "storedIn", host.id);
  await host.update({
    [`flags.${MODULE_ID}.stored.${item.id}`]: { sort: Date.now(), enabled: true, activities: true, pool: true }
  });
  return true;
}

/** Remove a stored item from a host. */
export async function unstoreItem(host, itemId) {
  const item = host.actor?.items.get(itemId);
  if ( item?.flags?.[MODULE_ID]?.storedIn === host.id ) await releaseItem(item);
  await host.update({ [`flags.${MODULE_ID}.stored.-=${itemId}`]: null });
}

/* -------------------------------------------- */
/*  Similar bonuses: the greatest one wins      */
/* -------------------------------------------- */

/** Evaluate a deterministic formula, or return null if that is not possible. */
function numeric(formula) {
  if ( (formula === "") || (formula == null) ) return null;
  const direct = Number(formula);
  if ( Number.isFinite(direct) ) return direct;
  try {
    const roll = new Roll(String(formula));
    if ( !roll.isDeterministic ) return null;
    roll.evaluateSync({ strict: false });
    return Number.isFinite(roll.total) ? roll.total : null;
  } catch(err) { return null; }
}

/** Expected value of a formula, so that dice of different sizes can be compared. */
function average(formula) {
  const expression = String(formula).replace(/(\d*)d(\d+)/gi, (m, n, x) => `(${Number(n || 1)}*(${Number(x)}+1)/2)`);
  return numeric(expression) ?? 0;
}

/**
 * Work out the bonuses the stored items add to the weapon's own rolls. Of several similar bonuses only the
 * greatest applies, and a stored bonus only counts for what it adds beyond the weapon's own magical bonus.
 * @returns {{attack: string[], damage: string[], extra: {formula: string, type: string}[]}}
 */
export function collectBonuses(host) {
  const out = { attack: [], damage: [], extra: [] };
  if ( !host?.actor || !getConfig(host).enabled ) return out;
  const own = Number(host.system.magicalBonus) || 0;
  const attack = [];
  const damage = [];
  const extras = new Map();

  for ( const { entry, item, active } of resolveStored(host) ) {
    if ( !active ) continue;
    const fallback = Number(item.system.magicalBonus) || "";
    for ( const [list, raw, key] of [[attack, entry.attack, "attack"], [damage, entry.damage, "damage"]] ) {
      const formula = raw || fallback;
      if ( formula === "" ) continue;
      const value = numeric(formula);
      if ( value === null ) out[key].push(String(formula));   // not comparable: simply additive
      else list.push(value);
    }
    if ( entry.extra ) {
      const best = extras.get(entry.extraType);
      if ( !best || (average(entry.extra) > average(best.formula)) ) {
        extras.set(entry.extraType, { formula: entry.extra, type: entry.extraType });
      }
    }
  }
  const lift = list => {
    const top = Math.max(...list);
    const low = Math.min(...list);
    const parts = [];
    if ( top > own ) parts.push(top - own);
    if ( low < 0 ) parts.push(low);
    return parts;
  };
  if ( attack.length ) out.attack.push(...lift(attack).map(String));
  if ( damage.length ) out.damage.push(...lift(damage).map(String));
  out.extra = [...extras.values()].filter(e => average(e.formula) > 0);
  return out;
}

/** `dnd5e.preRollAttack`: add stored attack bonuses to the first roll. */
export function onPreRollAttack(config) {
  const host = config.subject?.item;
  if ( host?.type !== "weapon" ) return;
  const { attack } = collectBonuses(host);
  if ( !attack.length || !config.rolls?.length ) return;
  config.rolls[0].parts ??= [];
  config.rolls[0].parts.push(...attack);
}

/** `dnd5e.preRollDamage`: add stored damage bonuses and extra damage. */
export function onPreRollDamage(config) {
  const host = config.subject?.item;
  if ( host?.type !== "weapon" ) return;
  const { damage, extra } = collectBonuses(host);
  if ( !config.rolls?.length ) return;
  if ( damage.length ) {
    config.rolls[0].parts ??= [];
    config.rolls[0].parts.push(...damage);
  }
  for ( const { formula, type } of extra ) {
    config.rolls.push({ parts: [formula], options: { type: type || undefined } });
  }
}

/* -------------------------------------------- */
/*  Charges: one additive pool                  */
/* -------------------------------------------- */

/** Maximum charges of a stored item, without needing it to be prepared yet. */
function chargeMax(item) {
  const raw = item._source.system?.uses?.max;
  const value = numeric(raw);
  if ( value !== null ) return Math.max(value, 0);
  const prepared = Number(item.system?.uses?.max);
  return Number.isFinite(prepared) ? Math.max(prepared, 0) : 0;
}

/**
 * Extra charges lent to the weapon by its stored items. They are added to the weapon's own maximum and recover
 * on the weapon's own recovery schedule.
 */
export function poolCharges(host) {
  if ( !host?.actor || !getConfig(host).enabled ) return 0;
  let total = 0;
  for ( const { entry, item, active } of resolveStored(host) ) {
    if ( active && (entry.pool !== false) ) total += chargeMax(item);
  }
  return total;
}

/* -------------------------------------------- */
/*  Granted activities                          */
/* -------------------------------------------- */

/** Deterministic 16-character ID for a copied activity. */
const grantedId = (itemId, activityId) => `${itemId.slice(0, 8)}${activityId.slice(0, 8)}`;

/** Build the copy of a stored item's activity as it appears on the host. */
function copyActivity(stored, entry, activityId, data, existing) {
  const copy = deepClone(data);
  copy._id = grantedId(stored.id, activityId);
  copy.name = `${copy.name || copy.type.capitalize()} (${stored.name})`;
  for ( const target of copy.consumption?.targets ?? [] ) {
    // Pooled charges are drawn from the weapon itself (blank target); otherwise from the stored item.
    if ( (target.type === "itemUses") && !target.target && (entry.pool === false) ) target.target = stored.id;
    else if ( (target.type === "activityUses") && target.target ) target.target = grantedId(stored.id, target.target);
  }
  if ( copy.uses && existing?.uses ) copy.uses.spent = existing.uses.spent ?? 0;
  return copy;
}

/* -------------------------------------------- */
/*  Effects: stored bonuses merged into one     */
/* -------------------------------------------- */

const changesOf = effect => effect.system?.changes ?? effect.changes ?? [];
const typeOf = change => change.type ?? change.mode;
const isAdd = type => ["add", 2].includes(type);
const isUpgrade = type => ["upgrade", 4].includes(type);

/**
 * Merge the stored items' transfer effects. For additive and upgrade changes to the same key only the greatest
 * applies, reduced by whatever the weapon's own effects already grant.
 */
function mergedChanges(host) {
  const managed = e => e.flags?.[MODULE_ID]?.managed;
  const buckets = new Map();
  const collect = change => {
    const type = typeOf(change);
    const id = `${change.key}|${type}|${change.phase ?? ""}`;
    const value = Number(change.value);
    const stack = (isAdd(type) || isUpgrade(type)) && Number.isFinite(value) && (change.value !== "");
    const bucket = buckets.get(id) ?? { change, stack, high: -Infinity, low: Infinity };
    if ( stack ) {
      bucket.high = Math.max(bucket.high, value);
      bucket.low = Math.min(bucket.low, value);
    }
    buckets.set(id, bucket);
  };
  for ( const { item, active } of resolveStored(host) ) {
    if ( !active ) continue;
    for ( const effect of item.effects ) {
      if ( !effect.flags?.[MODULE_ID]?.suppressed && !(effect.transfer && !effect.disabled) ) continue;
      for ( const change of changesOf(effect) ) collect(change);
    }
  }
  for ( const change of augmentChanges(host) ) collect(change);

  const owned = {};
  for ( const effect of host.effects ) {
    if ( managed(effect) || !effect.transfer || effect.disabled ) continue;
    for ( const change of changesOf(effect) ) {
      const value = Number(change.value);
      if ( Number.isFinite(value) ) owned[`${change.key}|${typeOf(change)}`] = (owned[`${change.key}|${typeOf(change)}`] ?? 0) + value;
    }
  }

  const result = [];
  for ( const bucket of buckets.values() ) {
    const base = deepClone(bucket.change);
    if ( !bucket.stack ) {
      result.push(base);
      continue;
    }
    const have = owned[`${base.key}|${typeOf(base)}`] ?? 0;
    const values = [];
    if ( bucket.high > 0 ) values.push(isAdd(typeOf(base)) ? bucket.high - Math.max(have, 0) : bucket.high);
    if ( bucket.low < 0 ) values.push(bucket.low);
    for ( const v of values.filter(v => v !== 0) ) result.push({ ...base, value: String(v) });
  }
  return result;
}

/** Create, update or remove the single effect that carries the merged stored bonuses. */
async function syncManagedEffect(host) {
  const changes = getConfig(host).enabled ? mergedChanges(host) : [];
  const current = host.effects.find(e => e.flags?.[MODULE_ID]?.managed);
  if ( !changes.length ) {
    if ( current ) await host.deleteEmbeddedDocuments("ActiveEffect", [current.id], opts());
    return;
  }
  if ( !current ) {
    await host.createEmbeddedDocuments("ActiveEffect", [{
      name: game.i18n.localize("SOCKETS.Effect.Name"), img: host.img, origin: host.uuid,
      transfer: true, disabled: false, system: { changes }, flags: { [MODULE_ID]: { managed: true } }
    }], opts());
  } else if ( !objectsEqual(deepClone(changesOf(current)), changes) ) {
    await current.update({ "system.changes": changes }, opts());
  }
}

/* -------------------------------------------- */
/*  Synchronisation                             */
/* -------------------------------------------- */

const timers = new Map();
const chains = new Map();

/** Debounced, serialised host synchronisation. */
export function scheduleSync(host) {
  clearTimeout(timers.get(host.id));
  timers.set(host.id, setTimeout(() => {
    timers.delete(host.id);
    const next = (chains.get(host.id) ?? Promise.resolve()).then(() => syncHost(host))
      .catch(err => console.error(`${MODULE_ID} |`, err));
    chains.set(host.id, next);
  }, 100));
}

/** Bring everything derived from the stored items in line with them. */
export async function syncHost(host) {
  const actor = host.actor;
  if ( !actor || !host.isOwner || !actor.items.has(host.id) ) return;
  const cfg = getConfig(host);
  const resolved = resolveStored(host, cfg);

  // Stored items must not also apply their own effects.
  for ( const { item } of resolved ) if ( item ) await suppressEffects(item);

  // Activities
  const desired = {};
  for ( const { entry, item, active } of resolved ) {
    if ( !active || !entry.activities ) continue;
    for ( const [id, data] of Object.entries(item._source.system.activities ?? {}) ) {
      const gid = grantedId(item.id, id);
      desired[gid] = copyActivity(item, entry, id, data, host._source.system.activities?.[gid]);
    }
  }
  Object.assign(desired, augmentActivities(host));
  const granted = host.flags?.[MODULE_ID]?.granted ?? [];
  const update = {};
  for ( const id of granted ) if ( !(id in desired) ) update[`system.activities.-=${id}`] = null;
  for ( const [id, data] of Object.entries(desired) ) {
    const current = host._source.system.activities?.[id];
    if ( !current || !isEmpty(diffObject(current, data)) ) update[`system.activities.${id}`] = data;
  }
  const ids = Object.keys(desired).sort();
  if ( !objectsEqual([...granted].sort(), ids) ) update[`flags.${MODULE_ID}.granted`] = ids;
  if ( !isEmpty(update) ) await host.update(update, opts());

  await syncManagedEffect(host);
  await syncTierFeatures(host, cfg);
}

/** Create or remove the feature items granted by unlocked tiers. */
async function syncTierFeatures(host, cfg) {
  const actor = host.actor;
  const unlocked = cfg.enabled ? unlockedTiers(host, cfg).filter(t => t.feature) : [];
  const owned = actor.items.filter(i => i.flags?.[MODULE_ID]?.grantedBy === host.id);
  const wanted = new Set(unlocked.map(t => t.id));

  const remove = owned.filter(i => !wanted.has(i.flags[MODULE_ID].tier)).map(i => i.id);
  if ( remove.length ) await actor.deleteEmbeddedDocuments("Item", remove, opts());

  const have = new Set(owned.map(i => i.flags[MODULE_ID].tier));
  const create = [];
  for ( const tier of unlocked ) {
    if ( have.has(tier.id) ) continue;
    const source = await fromUuid(tier.feature).catch(() => null);
    if ( !source ) {
      ui.notifications.warn(game.i18n.format("SOCKETS.Warn.MissingFeature", { uuid: tier.feature }));
      continue;
    }
    const data = source.toObject();
    delete data._id;
    foundry.utils.setProperty(data, `flags.${MODULE_ID}`, { grantedBy: host.id, tier: tier.id });
    create.push(data);
  }
  if ( create.length ) await actor.createEmbeddedDocuments("Item", create, opts());
}

/** Re-sync every enabled host on an actor (used when progress sources such as level change). */
export function scheduleActorHosts(actor) {
  for ( const item of actor.items ) {
    const flags = item.flags?.[MODULE_ID];
    if ( flags?.enabled || !isEmpty(flags?.augments ?? {}) ) scheduleSync(item);
  }
}
