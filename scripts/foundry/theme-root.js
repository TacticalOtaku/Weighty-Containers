import { effectiveMotion } from "../core/theme.js";

const THEME_FADE_MS = 280;
const themeFadeTimers = new WeakMap();

/** Temporarily animates surface/text/border colors when Foundry switches dark <-> light. */
function triggerThemeFade(element, motion) {
  if (motion === "off" || typeof element?.classList?.add !== "function") return;
  clearTimeout(themeFadeTimers.get(element));
  element.classList.add("wc-theme-fade");
  const timer = setTimeout(() => {
    element.classList?.remove?.("wc-theme-fade");
    themeFadeTimers.delete(element);
  }, THEME_FADE_MS);
  timer?.unref?.();
  themeFadeTimers.set(element, timer);
}

/** Foundry puts per-window color schemes on the window root and the UI scheme on `body`. */
function schemeIsLight(element) {
  if (element.classList.contains("theme-light")) return true;
  if (element.classList.contains("theme-dark")) return false;
  return Boolean(globalThis.document?.body?.classList?.contains("theme-light"));
}

/**
 * Stamp `data-theme` (`night` | `parchment`) and `data-motion` (`full` | `reduced` | `off`)
 * on a `.wc-app` window root following Foundry's active scheme and OS/Foundry motion caps.
 */
export function stampTheme(element) {
  if (!element?.classList?.contains("wc-app")) return;
  const prevTheme = element.dataset.theme;
  const nextTheme = schemeIsLight(element) ? "parchment" : "night";
  const nextMotion = effectiveMotion("full", {
    reducedMotion: globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
    performanceLow: Boolean(globalThis.document?.body?.classList?.contains("performance-low"))
  });
  if (prevTheme && prevTheme !== nextTheme) triggerThemeFade(element, nextMotion);
  element.dataset.theme = nextTheme;
  element.dataset.tooltipClass = "wc-tooltip";
  element.dataset.motion = nextMotion;
}

/** Re-stamp all open Weighty Containers windows (including confirmation dialogs). */
export function restampAll() {
  if (typeof document === "undefined") return;
  for (const element of document.querySelectorAll(".wc-app")) stampTheme(element);
}

/**
 * Keep every Weighty Containers window synchronized with Foundry's colour
 * scheme (`core.uiConfig`, `.theme-light` / `.theme-dark`) and OS reduced-motion.
 */
export function registerThemeRoot() {
  Hooks.on("renderApplicationV2", (_application, element) => stampTheme(element));
  Hooks.on("updateSetting", setting => {
    if (setting?.key === "core.uiConfig") restampAll();
  });
  globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.addEventListener?.("change", restampAll);
  if (typeof MutationObserver !== "undefined" && globalThis.document?.body) {
    new MutationObserver(restampAll).observe(document.body, {
      attributes: true,
      attributeFilter: ["class"]
    });
  }
}
