import { I18N } from "../constants.js";
import { getContainerRestrictions, getReductionPct } from "../core/rules.js";
import { LOG } from "../foundry/logger.js";
import { openRulesDialog } from "./container-rules-app.js";

function hasConfiguredRules(item) {
  if (getReductionPct(item) > 0) return true;
  const restrictions = getContainerRestrictions(item);
  return restrictions.allowedTypes.length > 0
    || restrictions.allowedSubtypes.length > 0
    || restrictions.requiredProperties.length > 0
    || restrictions.forbiddenProperties.length > 0;
}

function canEditContainerRules(doc) {
  if (!game.user?.isGM) return false;
  if (doc.pack && game.packs?.get?.(doc.pack)?.locked) return false;
  return doc.isOwner !== false;
}

/**
 * The rules button on container sheets (dnd5e ContainerSheet, Tidy5e Quadrone,
 * and any other ItemSheetV2/DocumentSheetV2 container sheet).
 *
 * Re-rendering is left to dnd5e: `PhysicalItemTemplate#_renderContainers`
 * already redraws the actor sheet and every enclosing container when an item
 * inside one changes, and a container's own sheet redraws with its document.
 */
export function registerSheetUiHooks() {
  Hooks.on("renderDocumentSheetV2", (app, element) => {
    try {
      ensureRulesButton(app, element);
    } catch (error) {
      LOG.error("Could not add the container rules button", error);
    }
  });
}

function ensureRulesButton(app, element) {
  const doc = app?.document;
  if (!(doc instanceof Item) || doc.type !== "container") return;

  const canEdit = canEditContainerRules(doc);
  if (!game.user?.isGM && !doc.isOwner) return;

  const root = element instanceof HTMLElement ? element : app.element;
  if (!(root instanceof HTMLElement)) return;

  const configured = hasConfiguredRules(doc);
  const existing = root.querySelector(".wc-inline-gear");
  if (existing) {
    existing.classList.toggle("is-configured", configured);
    return;
  }

  const label = game.i18n.localize(`${I18N}.${canEdit ? "configBtn.title" : "configBtn.view"}`);
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.tooltip = label;
  button.setAttribute("aria-label", label);
  button.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
    openRulesDialog(doc, { readOnly: !canEdit });
  });

  const iconClass = canEdit ? "fa-gear" : "fa-eye";
  const header = app.window?.header;
  if (header) {
    button.className = `header-control icon fa-solid ${iconClass} wc-inline-gear${configured ? " is-configured" : ""}`;
    const anchor = [app.window.controls, app.window.close]
      .find(node => node?.parentElement === header) ?? null;
    header.insertBefore(button, anchor);
    return;
  }

  const sheetHeader = root.querySelector(".sheet-header");
  if (!sheetHeader) return;
  button.className = `wc-inline-gear${configured ? " is-configured" : ""}`;
  button.innerHTML = `<i class="fa-solid ${iconClass}" inert></i>`;
  sheetHeader.append(button);
}
