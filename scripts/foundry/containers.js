import {
  computeActorCarriedLbs as computeActorCarriedLbsCore,
  computeAdjustedLoad as computeAdjustedLoadCore,
  computeContainerLoadFromContents,
  evaluateContainerChanges,
  getCarriedShare as getCarriedShareCore,
  getContainerLoadSnapshot,
  summarizeContainers
} from "../core/containers.js";
import {
  validateContainerRestrictions as validateContainerRestrictionsCore
} from "../core/rules.js";
import {
  getCapacityLbs as resolveCapacityLbs,
  lbsToUnit
} from "../core/weight.js";
import {
  actorCurrencyLbs,
  containerCurrencyLbs,
  getSystemWeightUnit,
  getUnitConversionTable,
  getWeaponTypeMap,
  getWeightUnitLabel,
  lbsToDisplay,
  makeEncumbranceItemFilter
} from "../integrations/dnd5e.js";
import { LOG } from "./logger.js";
import { getModuleSetting } from "./runtime.js";

const onCycle = containerId => LOG.warn("Cycle detected", { containerId });

function hostWeightOptions() {
  return {
    defaultUnit: getSystemWeightUnit(),
    unitTable: getUnitConversionTable(),
    currencyLbs: containerCurrencyLbs,
    onCycle
  };
}

export function getCapacityLbs(containerItem) {
  const capacityLbs = resolveCapacityLbs(
    containerItem,
    getSystemWeightUnit(),
    getUnitConversionTable()
  );
  if (capacityLbs == null) {
    LOG.debug("capacity not resolved", {
      item: containerItem?.name,
      capacity: containerItem?.system?.capacity
    });
  }
  return capacityLbs;
}

export function computeAdjustedLoad(actor, containerId) {
  const { load, trace } = computeAdjustedLoadCore(actor, containerId, {
    includeNested: getModuleSetting("includeNested") !== false,
    ...hostWeightOptions(),
    collectTrace: true
  });
  return { load, trace };
}

// Carried weight always counts nested contents, matching the patched sheet.
export function computeActorCarriedLbs(actor) {
  return computeActorCarriedLbsCore(actor, {
    ...hostWeightOptions(),
    validateItem: makeEncumbranceItemFilter(actor),
    actorCurrencyLbs: actorCurrencyLbs(actor)
  });
}

// Matches computeActorCarriedLbs above, so no includeNested here either.
export function getCarriedShare(actor, item) {
  return getCarriedShareCore(actor, item, {
    validateItem: makeEncumbranceItemFilter(actor)
  });
}

export function validateContainerRestrictions(containerItem, itemData) {
  return validateContainerRestrictionsCore(containerItem, itemData, {
    weaponTypeMap: getWeaponTypeMap()
  });
}

export function getContainerLoad(actor, containerId) {
  const snapshot = getContainerLoadSnapshot(actor, containerId, {
    includeNested: getModuleSetting("includeNested") !== false,
    ...hostWeightOptions()
  });
  if (!snapshot) return null;

  const round = num => Number(Number(num).toFixed(2));
  return {
    loadLbs: round(snapshot.loadLbs),
    capacityLbs: snapshot.capacityLbs != null ? round(snapshot.capacityLbs) : null,
    load: round(lbsToDisplay(snapshot.loadLbs)),
    capacity: snapshot.capacityLbs != null ? round(lbsToDisplay(snapshot.capacityLbs)) : null,
    count: snapshot.count,
    capacityCount: snapshot.capacityCount,
    kind: snapshot.kind,
    unit: getSystemWeightUnit(),
    reductionPct: snapshot.reductionPct,
    pct: snapshot.pct,
    isOver: snapshot.isOver,
    hasCapacity: snapshot.hasCapacity
  };
}

/**
 * Pre-reduction contents weight of a container in its own weight units, used
 * to seed the rules dialog slider preview. Returns null when contents cannot
 * be read synchronously (such as compendium items).
 */
function resolveContainerRawLbs(containerItem, defaultUnit, unitTable) {
  if (containerItem.parent?.items) {
    return computeAdjustedLoadCore(containerItem.parent, containerItem.id, {
      includeNested: true,
      defaultUnit,
      unitTable,
      currencyLbs: containerCurrencyLbs,
      onCycle
    }).rawLbs;
  }
  const contents = containerItem.system?.contents;
  if (!contents || typeof contents[Symbol.iterator] !== "function") return null;
  return computeContainerLoadFromContents(containerItem, contents, {
    includeNested: true,
    defaultUnit,
    unitTable,
    currencyLbs: containerCurrencyLbs,
    onCycle
  })?.rawLbs ?? null;
}

export function getContainerRawPreviewWeight(containerItem) {
  if (!containerItem) return null;
  const defaultUnit = getSystemWeightUnit();
  const unitTable = getUnitConversionTable();
  const targetUnit = containerItem.system?.weight?.units || defaultUnit;
  const rawLbs = resolveContainerRawLbs(containerItem, defaultUnit, unitTable);
  if (typeof rawLbs !== "number") return null;
  return {
    raw: Number(lbsToUnit(rawLbs, targetUnit, unitTable).toFixed(4)),
    unit: getWeightUnitLabel(targetUnit)
  };
}

export function evaluateContainerChange(actor, candidates, { stopOnRestriction = false } = {}) {
  return evaluateContainerChanges(actor, candidates, {
    includeNested: getModuleSetting("includeNested") !== false,
    ...hostWeightOptions(),
    weaponTypeMap: getWeaponTypeMap(),
    stopOnRestriction
  });
}

export function summarizeActorContainers(actor) {
  const summary = {};
  for (const entry of summarizeContainers(actor, {
    includeNested: getModuleSetting("includeNested") !== false,
    ...hostWeightOptions()
  })) {
    const { item, capacityLbs, loadLbs, reductionPct, trace } = entry;
    summary[item.name] = {
      id: item.id,
      capacityLbs,
      loadLbs,
      loadDisplay: Number(lbsToDisplay(loadLbs).toFixed(2)),
      reductionPct,
      contentsWeight: item.system.contentsWeight,
      totalWeight: item.system.totalWeight,
      trace
    };
  }
  return summary;
}
