import { MODULE_ID } from "./config.mjs";
import { buildContext, wireSockets } from "./ui.mjs";
import { augmentKind } from "./augments.mjs";
import { tidy } from "/modules/smithy-lib/scripts/index.mjs";

/**
 * Tidy 5e Sheets integration: adds the Sockets tab to Tidy's item sheets through its tab API.
 * The tab content is the same markup and behaviour used on the dnd5e sheet.
 */
export function registerTidyTab() {
  tidy.registerTidyTab("item", {
    moduleId: MODULE_ID,
    tabId: "sockets",
    title: "SOCKETS.Tab",
    path: `modules/${MODULE_ID}/templates/sockets-tidy.hbs`,
    enabled: item => !!augmentKind(item),
    getContext: item => buildContext(item),
    wire: wireSockets,
    options: { types: ["weapon", "equipment", "consumable"] }
  });
}
