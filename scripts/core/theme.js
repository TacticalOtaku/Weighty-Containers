/**
 * Effective motion level for module UI windows: the user's cap or default
 * capped by OS `prefers-reduced-motion` (`off`) and Foundry's low-performance
 * mode (`reduced`).
 */

export const MOTION_LEVELS = Object.freeze(["full", "reduced", "off"]);

export function effectiveMotion(choice, { reducedMotion = false, performanceLow = false } = {}) {
  const wanted = MOTION_LEVELS.includes(choice) ? choice : "full";
  const cap = reducedMotion ? "off" : performanceLow ? "reduced" : "full";
  return MOTION_LEVELS[Math.max(MOTION_LEVELS.indexOf(wanted), MOTION_LEVELS.indexOf(cap))];
}
