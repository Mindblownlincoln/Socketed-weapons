import { MODULE_ID, FILTER_TYPES, PROGRESS_SOURCES, getConfig } from "./config.mjs";
import { AUGMENTS, CATEGORIES, augmentKind, augmentRefusal, augmentSlots, currentAugments, addAugment, removeAugment, innateAugments, isMagical } from "./augments.mjs";
import { GRIPS, allowedGrips, gripOf, isHoldable, setGrip } from "./hands.mjs";
import { capacity, progressValue, resolveStored, storeItem, unstoreItem, refusal, poolCharges } from "./logic.mjs";

export const BODY_TEMPLATE = `modules/${MODULE_ID}/templates/sockets-body.hbs`;

/**
 * Template context for the Sockets tab. Shared by the dnd5e sheet and the Tidy 5e tab.
 * @param {Item} host
 */
export function buildContext(host) {
  const cfg = getConfig(host);
  const rarityLabels = { mundane: game.i18n.localize("DND5E.ITEM.Rarity.Mundane"), ...CONFIG.DND5E.itemRarity };
  const progress = progressValue(host, cfg);
  const ignore = !!host.flags?.[MODULE_ID]?.ignoreRestrictions;
  const kind = augmentKind(host);
  const slots = augmentSlots(host);
  const have = currentAugments(host);
  const override = host.flags?.[MODULE_ID]?.augmentSlots;
  return {
    moduleId: MODULE_ID,
    hands: {
      holdable: isHoldable(host), owned: !!host.actor, grip: gripOf(host) ?? "",
      options: { "": "SOCKETS.Hands.none", ...Object.fromEntries(allowedGrips(host).map(g => [g, GRIPS[g]])) }
    },
    augments: {
      kind,
      magical: isMagical(host),
      slots, used: have.length, full: have.length >= slots,
      innate: innateAugments(host).map(key => ({ key, ...AUGMENTS[key], category: game.i18n.localize(CATEGORIES[AUGMENTS[key].category]) })),
      override: (override === undefined || override === null) ? "" : override,
      ignore,
      isGM: game.user.isGM,
      current: have.map(({ id, key }) => ({ id, ...AUGMENTS[key], category: game.i18n.localize(CATEGORIES[AUGMENTS[key].category]) })),
      available: Object.entries(AUGMENTS).filter(([, a]) => ignore || a.kinds.includes(kind)).map(([key, a]) => {
        const reason = augmentRefusal(host, key, ignore);
        return { key, name: a.name, category: game.i18n.localize(CATEGORIES[a.category]), disabled: !!reason,
          note: reason ? game.i18n.localize(reason) : "" };
      })
    },
    sockets: {
      canStore: host.type === "weapon",
      hostUuid: host.uuid,
      owned: !!host.actor,
      enabled: cfg.enabled,
      base: cfg.capacity,
      total: capacity(host, cfg),
      used: cfg.stored.length,
      pooled: poolCharges(host),
      filters: {
        magical: cfg.filters.magical,
        include: cfg.filters.include,
        exclude: cfg.filters.exclude,
        types: FILTER_TYPES.map(key => ({
          key, label: CONFIG.Item.typeLabels?.[key] ?? key,
          checked: !!cfg.filters.types[key], limit: cfg.filters.limits[key] ?? ""
        })),
        rarities: Object.entries(rarityLabels).map(([key, label]) => ({
          key, label, checked: !!cfg.filters.rarities[key]
        }))
      },
      progress: {
        sources: PROGRESS_SOURCES,
        source: cfg.progress.source,
        manual: cfg.progress.source === "manual",
        value: cfg.progress.value,
        current: progress
      },
      tiers: cfg.tiers.map(t => ({ ...t, reached: progress >= t.at })),
      damageTypes: Object.fromEntries(Object.entries(CONFIG.DND5E.damageTypes).map(([k, v]) => [k, v.label])),
      stored: resolveStored(host, cfg).map(({ entry, item, active }) => ({
        ...entry, item: item ? { name: item.name, img: item.img, type: item.type, uuid: item.uuid } : null,
        missing: !item, dormant: !!item && entry.enabled && !active,
        fallback: item && Number(item.system.magicalBonus) ? `+${item.system.magicalBonus}` : "",
        charges: item ? Number(item._source.system?.uses?.max) || 0 : 0
      }))
    }
  };
}

/* -------------------------------------------- */

/** Read a field's value in the right type. */
function readValue(input) {
  if ( input.type === "checkbox" ) return input.checked;
  if ( input.type === "number" ) return input.value === "" ? null : Number(input.value);
  return input.value;
}

/**
 * Attach behaviour to a rendered Sockets tab: field edits, buttons and drag & drop. Safe to call again on the same
 * element; earlier listeners are removed first.
 * @param {HTMLElement} root   Element containing `.sockets` (or the `.sockets` element itself).
 * @param {Item} host
 */
export function wireSockets(root, host) {
  const el = root?.matches?.(".sockets") ? root : root?.querySelector?.(".sockets");
  if ( !el ) return;
  el._socketAbort?.abort();
  const abort = el._socketAbort = new AbortController();
  const { signal } = abort;
  if ( !host.isOwner ) return;

  // Field edits write straight to the item, so the same markup works in any sheet.
  el.addEventListener("change", event => {
    const input = event.target.closest("[data-field]");
    if ( !input ) return;
    event.stopPropagation();
    host.update({ [input.dataset.field]: readValue(input) });
  }, { signal });

  // Grip changes go through the hand rules, which may put other items down.
  el.addEventListener("change", async event => {
    const select = event.target.closest("[data-grip-select]");
    if ( !select ) return;
    event.stopPropagation();
    if ( !await setGrip(host, select.value || null) ) select.value = gripOf(host) ?? "";
  }, { signal });

  el.addEventListener("click", async event => {
    const button = event.target.closest("[data-socket-action]");
    if ( !button ) return;
    event.preventDefault();
    const action = button.dataset.socketAction;
    if ( action === "addAugment" ) {
      const key = el.querySelector("[data-augment-select]")?.value;
      if ( key ) await addAugment(host, key, { ignoreRestrictions: !!host.flags?.[MODULE_ID]?.ignoreRestrictions });
    } else if ( action === "removeAugment" ) {
      const id = button.closest("[data-augment-id]")?.dataset.augmentId;
      if ( id ) await removeAugment(host, id);
    } else if ( action === "remove" ) {
      const id = button.closest("[data-item-id]")?.dataset.itemId;
      if ( id ) await unstoreItem(host, id);
    } else if ( action === "addTier" ) {
      await host.update({
        [`flags.${MODULE_ID}.tiers.${foundry.utils.randomID(8)}`]: { at: 1, slots: 1, feature: "", label: "" }
      });
    } else if ( action === "deleteTier" ) {
      const id = button.closest("[data-tier-id]")?.dataset.tierId;
      if ( id ) await host.update({ [`flags.${MODULE_ID}.tiers.-=${id}`]: null });
    }
  }, { signal });

  // Drag & drop: anywhere on the tab stores an item; a tier's feature field takes an item UUID.
  const droppable = target => !!target.closest(".sockets");
  el.addEventListener("dragover", event => {
    if ( !droppable(event.target) ) return;
    event.preventDefault();
    el.querySelector(".socket-dropzone")?.classList.add("hover");
  }, { signal });
  el.addEventListener("dragleave", event => {
    if ( !el.contains(event.relatedTarget) ) el.querySelector(".socket-dropzone")?.classList.remove("hover");
  }, { signal });
  el.addEventListener("drop", async event => {
    event.preventDefault();
    event.stopPropagation();
    el.querySelector(".socket-dropzone")?.classList.remove("hover");
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if ( data?.type !== "Item" || !data.uuid ) return;

    const featureField = event.target.closest(".tier-feature");
    if ( featureField ) {
      featureField.value = data.uuid;
      return void featureField.dispatchEvent(new Event("change", { bubbles: true }));
    }
    await dropItem(host, data.uuid);
  }, { signal });
}

/**
 * Store a dropped item. Items from this actor are used as they are; items from anywhere else are checked against
 * the filters, then copied onto the actor.
 */
async function dropItem(host, uuid) {
  const actor = host.actor;
  if ( !actor ) return void ui.notifications.warn(game.i18n.localize("SOCKETS.Refuse.NotOwned"));
  if ( !getConfig(host).enabled ) return void ui.notifications.warn(game.i18n.localize("SOCKETS.Warn.NotEnabled"));
  const dropped = await fromUuid(uuid);
  if ( !dropped ) return;
  if ( dropped.actor?.id === actor.id ) return void await storeItem(host, dropped);

  const reason = refusal(host, dropped);
  if ( reason ) {
    return void ui.notifications.warn(game.i18n.format("SOCKETS.Refuse.Message", {
      item: dropped.name, reason: game.i18n.localize(reason)
    }));
  }
  const [created] = await actor.createEmbeddedDocuments("Item", [dropped.toObject()]);
  if ( created ) await storeItem(host, created);
}
