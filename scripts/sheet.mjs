import { MODULE_ID } from "./config.mjs";
import { insertPart } from "/modules/smithy-lib/scripts/index.mjs";
import { augmentKind } from "./augments.mjs";
import { BODY_TEMPLATE, buildContext, wireSockets } from "./ui.mjs";

/**
 * Build the weapon sheet with a Sockets tab. Needs dnd5e to be initialised, so it is a factory.
 */
export function createSocketSheet() {
  const { ItemSheet5e } = dnd5e.applications.item;

  const parts = insertPart(ItemSheet5e.PARTS, "warnings", "sockets", {
    template: `modules/${MODULE_ID}/templates/sockets-tab.hbs`,
    templates: [BODY_TEMPLATE],
    scrollable: [""]
  });

  return class SocketedWeaponSheet extends ItemSheet5e {
    /** @override */
    static DEFAULT_OPTIONS = { classes: ["socketed-weapon"] };

    /** @override */
    static PARTS = parts;

    /** @override */
    static TABS = [...ItemSheet5e.TABS, { tab: "sockets", label: "SOCKETS.Tab", condition: doc => !!augmentKind(doc) }];

    /** @inheritDoc */
    _configureRenderParts(options) {
      const result = super._configureRenderParts(options);
      if ( !augmentKind(this.document) ) delete result.sockets;
      return result;
    }

    /** @inheritDoc */
    async _preparePartContext(partId, context, options) {
      context = await super._preparePartContext(partId, context, options);
      if ( partId === "sockets" ) Object.assign(context, buildContext(this.document));
      return context;
    }

    /** @inheritDoc */
    async _onRender(context, options) {
      await super._onRender(context, options);
      const root = this.element.querySelector('[data-application-part="sockets"]');
      if ( root ) wireSockets(root, this.document);
    }
  };
}
