import { MODULE_ID } from "./config.mjs";
import { createSocketSheet } from "./sheet.mjs";
import { extendWeaponModel, extendDescriptionModels } from "./data.mjs";
import { BODY_TEMPLATE } from "./ui.mjs";
import { registerTidyTab } from "./tidy.mjs";
import { onRenderSheet } from "./inventory.mjs";
import { autoGrip, enforceGrip, gripOf, isHoldable } from "./hands.mjs";
import {
  onPreRollAttack, onPreRollDamage, scheduleSync, scheduleActorHosts, unstoreItem, releaseItem
} from "./logic.mjs";

Hooks.once("init", () => {
  extendWeaponModel();
  extendDescriptionModels();
  foundry.applications.handlebars.loadTemplates([BODY_TEMPLATE]);

  // Do not take over from Tidy 5e Sheets; its own tab is registered below.
  const tidy = game.modules.get("tidy5e-sheet")?.active;
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Item, MODULE_ID, createSocketSheet(), {
    types: ["weapon", "equipment", "consumable"],
    makeDefault: !tidy,
    label: "SOCKETS.SheetLabel"
  });
});

registerTidyTab();

// Hand buttons on the inventory rows of actor sheets.
Hooks.on("renderApplicationV2", onRenderSheet);

/* -------------------------------------------- */
/*  Roll bonuses                                */
/* -------------------------------------------- */

Hooks.on("dnd5e.preRollAttack", onPreRollAttack);
Hooks.on("dnd5e.preRollDamage", onPreRollDamage);

/* -------------------------------------------- */
/*  Keep hosts in sync                          */
/* -------------------------------------------- */

// Only the user who made a change reacts to it, so nothing runs twice.
Hooks.on("updateItem", (item, changes, options, userId) => {
  if ( options.socketSync || (userId !== game.user.id) || !item.actor ) return;
  const flags = item.flags?.[MODULE_ID];
  if ( flags?.enabled || flags?.augments || flags?.grip ) scheduleSync(item);     // a host changed
  if ( isHoldable(item) && gripOf(item) && changes.flags?.[MODULE_ID]?.augments ) enforceGrip(item);
  if ( isHoldable(item) && !options.socketHands && ("equipped" in (changes.system ?? {})) ) {
    // Equipping from the actor sheet picks a hand; unequipping puts the item down.
    if ( changes.system.equipped ) autoGrip(item);
    else if ( gripOf(item) ) item.unsetFlag(MODULE_ID, "grip");
  }
  const host = flags?.storedIn ? item.actor.items.get(flags.storedIn) : null;
  if ( host ) scheduleSync(host);                                    // a stored item changed
});

Hooks.on("deleteItem", (item, options, userId) => {
  if ( options.socketSync || (userId !== game.user.id) || !item.actor ) return;
  const flags = item.flags?.[MODULE_ID];
  const actor = item.actor;
  if ( flags?.storedIn ) {                                           // a stored item was deleted
    const host = actor.items.get(flags.storedIn);
    if ( host?.isOwner ) unstoreItem(host, item.id);
  }
  if ( flags?.enabled ) {                                            // a host was deleted: release its contents
    for ( const i of actor.items.filter(i => i.flags?.[MODULE_ID]?.storedIn === item.id) ) releaseItem(i);
    const features = actor.items.filter(i => i.flags?.[MODULE_ID]?.grantedBy === item.id).map(i => i.id);
    if ( features.length ) actor.deleteEmbeddedDocuments("Item", features, { socketSync: true });
  }
});

// Effects on stored items changed (for example one was added, so it needs merging into the host).
for ( const hook of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"] ) {
  Hooks.on(hook, (effect, ...args) => {
    const options = (hook === "updateActiveEffect") ? args[1] : args[0];
    const userId = (hook === "updateActiveEffect") ? args[2] : args[1];
    const item = effect.parent;
    if ( options?.socketSync || (userId !== game.user.id) || (item?.documentName !== "Item") || !item.actor ) return;
    const hostId = item.flags?.[MODULE_ID]?.storedIn;
    const host = hostId ? item.actor.items.get(hostId) : null;
    if ( host ) scheduleSync(host);
  });
}

// Progress that follows the actor's level or proficiency bonus.
Hooks.on("updateActor", (actor, changes, options, userId) => {
  if ( userId === game.user.id ) scheduleActorHosts(actor);
});
Hooks.on("createItem", (item, options, userId) => {
  if ( (userId !== game.user.id) || options.socketSync || !item.actor ) return;
  if ( item.type === "class" ) scheduleActorHosts(item.actor);
});
