import { MODULE_ID } from "./config.mjs";
import { GRIPS, allowedGrips, autoGrip, gripOf, gripRefusal, isHoldable, setGrip } from "./hands.mjs";

const TAGS = { main: "M", off: "O", both: "B" };

let openMenu = null;

/** Close the grip menu if one is open. */
function closeMenu() {
  openMenu?.remove();
  openMenu = null;
  document.removeEventListener("pointerdown", onOutside, true);
  document.removeEventListener("keydown", onKey, true);
}
const onOutside = event => { if ( !openMenu?.contains(event.target) ) closeMenu(); };
const onKey = event => { if ( event.key === "Escape" ) closeMenu(); };

/** Show the grip menu for an item beside its button. */
function showMenu(item, button) {
  closeMenu();
  const menu = document.createElement("div");
  menu.className = "socket-hand-menu";
  const options = [["", game.i18n.localize("SOCKETS.Hands.none")], ...allowedGrips(item)
    .map(key => [key, game.i18n.localize(GRIPS[key])])];
  for ( const [grip, label] of options ) {
    const entry = document.createElement("button");
    entry.type = "button";
    entry.textContent = label;
    const current = (gripOf(item) ?? "") === grip;
    if ( current ) entry.classList.add("current");
    const reason = grip ? gripRefusal(item, grip) : null;
    if ( reason ) {
      entry.disabled = true;
      entry.title = game.i18n.localize(reason);
    }
    entry.addEventListener("click", async () => {
      closeMenu();
      await setGrip(item, grip || null);
    });
    menu.append(entry);
  }
  document.body.append(menu);
  const rect = button.getBoundingClientRect();
  const width = menu.offsetWidth;
  menu.style.top = `${Math.min(rect.bottom + 2, window.innerHeight - menu.offsetHeight - 4)}px`;
  menu.style.left = `${Math.max(Math.min(rect.right - width, window.innerWidth - width - 4), 4)}px`;
  openMenu = menu;
  document.addEventListener("pointerdown", onOutside, true);
  document.addEventListener("keydown", onKey, true);
}

/** Rows of holdable items, excluding activity rows that share the item's ID. */
const ROWS = "[data-item-id]:not([data-activity-id])";

/** Whether an element is the equip control: dnd5e's equip button, or Tidy 5e's hand icon button. */
function findEquipButton(target) {
  const dnd = target.closest('[data-action="equip"]');
  if ( dnd ) return dnd;
  const tidy = target.closest("a.tidy-table-button");
  return tidy?.querySelector(":scope > i.fa-hand, :scope > i.fa-hand-fist") ? tidy : null;
}

/** Equip button behaviour for holdable items: put down if held, otherwise hold (asking when there is a choice). */
async function onEquipClick(actor, item, button, event) {
  if ( gripOf(item) ) return void await setGrip(item, null);
  if ( event.shiftKey ) return void await autoGrip(item);
  const allowed = allowedGrips(item);
  if ( allowed.length === 1 ) return void await setGrip(item, allowed[0]);
  showMenu(item, button);
}

/** Show which hand an item is held in on its equip button. */
function decorate(actor, root) {
  for ( const row of root.querySelectorAll(ROWS) ) {
    const item = actor.items.get(row.dataset.itemId);
    if ( !item || !isHoldable(item) ) continue;
    const button = row.querySelector('[data-action="equip"]')
      ?? [...row.querySelectorAll("a.tidy-table-button")].find(a => a.querySelector(":scope > i.fa-hand, :scope > i.fa-hand-fist"));
    if ( !button ) continue;
    const grip = gripOf(item);
    button.classList.add("socket-equip");
    let tag = button.querySelector(":scope > .grip-tag");
    if ( !tag ) {
      tag = document.createElement("span");
      tag.className = "grip-tag";
      button.append(tag);
    }
    tag.textContent = grip ? TAGS[grip] : "";
    const label = game.i18n.localize(grip ? GRIPS[grip] : "SOCKETS.Hands.none");
    button.dataset.tooltip = `${game.i18n.localize("SOCKETS.Hands.Title")}: ${label}`;
    button.setAttribute("aria-label", button.dataset.tooltip);
  }
}

/**
 * `renderApplicationV2` handler: take over the equip button of weapons and shields on actor sheets. Clicks are
 * intercepted before the sheet sees them. A mutation observer keeps the grip tags in place on sheets (such as Tidy 5e)
 * that redraw rows without re-rendering the whole application.
 */
export function onRenderSheet(app, element) {
  const actor = app.document;
  if ( (actor?.documentName !== "Actor") || !actor.isOwner || !element ) return;
  decorate(actor, element);
  if ( element._socketHandObserver ) return;

  const intercept = event => {
    if ( (event.type === "keydown") && !["Enter", " "].includes(event.key) ) return;
    const button = findEquipButton(event.target);
    const row = button?.closest(ROWS);
    const item = row ? app.document.items.get(row.dataset.itemId) : null;
    if ( !item || !isHoldable(item) ) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if ( event.type === "click" || event.type === "keydown" ) onEquipClick(app.document, item, button, event);
  };
  element.addEventListener("click", intercept, true);
  element.addEventListener("keydown", intercept, true);

  let pending = false;
  element._socketHandObserver = new MutationObserver(() => {
    if ( pending ) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      if ( element.isConnected ) decorate(app.document, element);
    });
  });
  element._socketHandObserver.observe(element, { childList: true, subtree: true });
}
