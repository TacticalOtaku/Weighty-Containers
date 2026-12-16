import { MODULE_ID } from "../constants.js";
import { getReductionPct, validateContainerRestrictions } from "./rules.js";
import {
  DEFAULT_UNIT_CONVERSION,
  getCapacityCount,
  getCapacityLbs,
  isContainer,
  isWeightlessContainer,
  ownWeightLbs
} from "./weight.js";

const LOAD_EPSILON = 0.00001;
const NO_CURRENCY = () => 0;

/**
 * Item change paths that can move weight or break a content rule. Updates
 * touching none of them (charges, equipped, name...) skip projection.
 */
const RELEVANT_CHANGE_PATHS = [
  ["type"],
  ["system", "container"],
  ["system", "quantity"],
  ["system", "weight"],
  ["system", "capacity"],
  ["system", "currency"],
  ["system", "properties"],
  ["system", "type"],
  ["flags", MODULE_ID]
];

function touchesPath(changes, path) {
  let node = changes;
  for (const key of path) {
    if (!node || typeof node !== "object") return false;
    if (Object.hasOwn(node, `-=${key}`)) return true;
    if (!Object.hasOwn(node, key)) return false;
    node = node[key];
  }
  return true;
}

export function isRelevantExpandedChange(expanded) {
  return RELEVANT_CHANGE_PATHS.some(path => touchesPath(expanded, path));
}

export class ItemCollectionView {
  constructor(items = []) {
    this._items = Array.from(items);
    this._byId = new Map();
    for (const item of this._items) {
      if (item?.id != null) this._byId.set(item.id, item);
    }
  }

  get(id) {
    return id == null ? undefined : this._byId.get(id);
  }

  [Symbol.iterator]() {
    return this._items.values();
  }
}

function getItem(actor, id) {
  return actor?.items?.get(id) ?? null;
}

function buildContainerIndex(actor) {
  const index = new Map();
  if (!actor?.items) return index;
  for (const item of actor.items) {
    const containerId = item.system?.container ?? null;
    if (!containerId) continue;
    let bucket = index.get(containerId);
    if (!bucket) {
      bucket = [];
      index.set(containerId, bucket);
    }
    bucket.push(item);
  }
  return index;
}

function collectContainerAncestorIds(actor, containerId) {
  const ancestors = [];
  const visited = new Set();
  let currentId = containerId;
  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    const container = getItem(actor, currentId);
    if (!container || !isContainer(container)) break;
    ancestors.push(currentId);
    currentId = container.system?.container ?? null;
  }
  return ancestors;
}

function computeContentsCount(actor, containerId, { index = null, visited = null } = {}) {
  if (!actor || !containerId) return 0;
  const containerIndex = index ?? buildContainerIndex(actor);
  const visitedIds = visited ?? new Set();
  if (visitedIds.has(containerId)) return 0;
  visitedIds.add(containerId);

  let count = 0;
  for (const child of containerIndex.get(containerId) ?? []) {
    const qty = Number(child?.system?.quantity);
    count += Number.isFinite(qty) ? qty : 1;
    if (isContainer(child)) {
      count += computeContentsCount(actor, child.id, {
        index: containerIndex,
        visited: visitedIds
      });
    }
  }
  visitedIds.delete(containerId);
  return count;
}

function accumulateContainerLoad(
  container,
  containerKey,
  getChildren,
  {
    includeNested,
    defaultUnit,
    unitTable,
    memo,
    visited,
    currencyLbs,
    onCycle,
    collectTrace
  }
) {
  const trace = collectTrace ? [] : null;
  const memoKey = containerKey == null ? null : `${containerKey}|${includeNested}|${defaultUnit}`;
  if (memoKey && memo?.has(memoKey)) {
    return collectTrace ? { ...memo.get(memoKey), trace } : memo.get(memoKey);
  }
  if (visited.has(containerKey)) {
    // Deliberately not memoized: reaching this container through a cycle says
    // nothing about its load on a well-formed path.
    onCycle?.(containerKey);
    return {
      load: 0,
      rawLbs: 0,
      trace: collectTrace ? [{ type: "cycle-break", id: containerKey }] : []
    };
  }

  const children = getChildren(container, containerKey);
  if (children == null) return null;

  visited.add(containerKey);
  let raw = 0;
  for (const child of children) {
    if (isContainer(child)) {
      const ownLbs = ownWeightLbs(child, defaultUnit, unitTable);
      raw += ownLbs;
      trace?.push({ child: child.name, id: child.id, type: "container-self", wLbs: ownLbs });
      if (isWeightlessContainer(child)) {
        trace?.push({ child: child.name, id: child.id, type: "weightless" });
      } else if (includeNested) {
        const nestedKey = child.id ?? child;
        const nested = accumulateContainerLoad(child, nestedKey, getChildren, {
          includeNested,
          defaultUnit,
          unitTable,
          memo,
          visited,
          currencyLbs,
          onCycle,
          collectTrace
        });
        if (!nested) {
          visited.delete(containerKey);
          return null;
        }
        raw += nested.load;
        trace?.push({
          child: child.name,
          id: child.id,
          type: "container-contents",
          nestedLoad: nested.load
        });
      }
    } else {
      const weightLbs = ownWeightLbs(child, defaultUnit, unitTable);
      raw += weightLbs;
      trace?.push({ child: child.name, id: child.id, type: "item", wLbs: weightLbs });
    }
  }

  const currency = Number(currencyLbs(container)) || 0;
  if (currency) {
    raw += currency;
    trace?.push({ type: "currency", wLbs: currency });
  }

  visited.delete(containerKey);
  const reduction = getReductionPct(container) / 100;
  const rawLbs = Math.max(0, Number(raw.toFixed(5)));
  const load = Math.max(0, Number((raw * (1 - reduction)).toFixed(5)));
  trace?.push({ type: "reduction", reduction, rawLbs: raw, load });

  const cached = { load, rawLbs };
  if (memoKey && memo) memo.set(memoKey, cached);
  return collectTrace ? { ...cached, trace } : { ...cached, trace: [] };
}

/**
 * Weight of everything inside a container, in pounds, with weight reductions
 * applied. Matches what dnd5e's capacity bar measures.
 */
export function computeAdjustedLoad(
  actor,
  containerId,
  {
    includeNested = true,
    defaultUnit = "lb",
    unitTable = DEFAULT_UNIT_CONVERSION,
    index = null,
    memo = null,
    visited = null,
    currencyLbs = NO_CURRENCY,
    onCycle = null,
    collectTrace = false
  } = {}
) {
  if (!actor || !containerId) return { load: 0, rawLbs: 0, trace: [] };
  const containerIndex = index ?? buildContainerIndex(actor);
  const memoMap = memo ?? new Map();
  const visitedIds = visited ?? new Set();
  const container = getItem(actor, containerId);

  return accumulateContainerLoad(
    container,
    containerId,
    (_entry, id) => containerIndex.get(id) ?? [],
    {
      includeNested,
      defaultUnit,
      unitTable,
      memo: memoMap,
      visited: visitedIds,
      currencyLbs,
      onCycle,
      collectTrace
    }
  );
}

/**
 * Compute adjusted and raw load in pounds directly from a container item and
 * its resolved children collection. Returns null when contents are unavailable
 * or async during nested traversal.
 */
export function computeContainerLoadFromContents(
  containerItem,
  directContents,
  {
    includeNested = true,
    defaultUnit = "lb",
    unitTable = DEFAULT_UNIT_CONVERSION,
    currencyLbs = NO_CURRENCY,
    onCycle = null
  } = {}
) {
  if (!directContents || typeof directContents[Symbol.iterator] !== "function") {
    return null;
  }
  const rootKey = containerItem?.id ?? containerItem ?? Symbol("container");
  return accumulateContainerLoad(
    containerItem,
    rootKey,
    entry => {
      if (entry === containerItem) return directContents;
      const nested = entry?.system?.contents;
      if (!nested || typeof nested[Symbol.iterator] !== "function") return null;
      return nested;
    },
    {
      includeNested,
      defaultUnit,
      unitTable,
      memo: null,
      visited: new Set(),
      currencyLbs,
      onCycle,
      collectTrace: false
    }
  );
}

/**
 * Total weight an actor carries, in pounds, with reductions applied.
 */
export function computeActorCarriedLbs(
  actor,
  {
    includeNested = true,
    defaultUnit = "lb",
    unitTable = DEFAULT_UNIT_CONVERSION,
    validateItem = null,
    currencyLbs = NO_CURRENCY,
    actorCurrencyLbs = 0,
    onCycle = null
  } = {}
) {
  if (!actor?.items) return 0;
  let total = Number(actorCurrencyLbs) || 0;
  const index = buildContainerIndex(actor);
  const memo = new Map();
  for (const item of actor.items) {
    if (item.system?.container) continue;
    if (validateItem && !validateItem(item)) continue;
    if (isContainer(item)) {
      total += ownWeightLbs(item, defaultUnit, unitTable);
      if (isWeightlessContainer(item)) continue;
      total += computeAdjustedLoad(actor, item.id, {
        includeNested,
        defaultUnit,
        unitTable,
        index,
        memo,
        currencyLbs,
        onCycle
      }).load;
    } else {
      total += ownWeightLbs(item, defaultUnit, unitTable);
    }
  }
  return Math.max(0, Number(total.toFixed(5)));
}

/**
 * Share (0 to 1) of an item's own total weight that its actor carries, as
 * {@link computeActorCarriedLbs} counts it.
 */
export function getCarriedShare(actor, item, { includeNested = true, validateItem = null } = {}) {
  if (!item) return 0;
  let share = 1;
  let current = item;
  const visited = new Set();
  for (let depth = 0; current.system?.container; depth++) {
    if ((depth && !includeNested) || visited.has(current.id)) return 0;
    visited.add(current.id);
    const container = getItem(actor, current.system.container);
    if (!isContainer(container) || isWeightlessContainer(container)) return 0;
    share *= 1 - getReductionPct(container) / 100;
    current = container;
  }
  if (validateItem && !validateItem(current)) return 0;
  return share;
}

/**
 * Snapshot of a container's current load, count, and capacity state.
 */
export function getContainerLoadSnapshot(
  actor,
  containerId,
  {
    includeNested = true,
    defaultUnit = "lb",
    unitTable = DEFAULT_UNIT_CONVERSION,
    currencyLbs = NO_CURRENCY,
    onCycle = null
  } = {}
) {
  if (!actor || !containerId) return null;
  const container = getItem(actor, containerId);
  if (!container) return null;

  const index = buildContainerIndex(actor);
  const { load } = computeAdjustedLoad(actor, containerId, {
    includeNested,
    defaultUnit,
    unitTable,
    index,
    currencyLbs,
    onCycle
  });
  const capacityLbs = getCapacityLbs(container, defaultUnit, unitTable);
  const hasWeightCapacity = typeof capacityLbs === "number" && capacityLbs > 0;
  const capacityCount = getCapacityCount(container);
  const count = computeContentsCount(actor, containerId, { index });
  const kind = capacityCount ? "count" : (hasWeightCapacity ? "weight" : null);
  const [value, max] = kind === "count" ? [count, capacityCount] : [load, capacityLbs];

  return {
    loadLbs: load,
    capacityLbs: hasWeightCapacity ? capacityLbs : null,
    count,
    capacityCount,
    kind,
    reductionPct: getReductionPct(container),
    pct: kind ? Math.min(100, Math.max(0, Math.round((value / max) * 100))) : null,
    isOver: kind ? value > max : false,
    hasCapacity: Boolean(kind)
  };
}

/**
 * Diagnostic summary across all containers on an actor.
 */
export function summarizeContainers(
  actor,
  {
    includeNested = true,
    defaultUnit = "lb",
    unitTable = DEFAULT_UNIT_CONVERSION,
    currencyLbs = NO_CURRENCY,
    onCycle = null
  } = {}
) {
  const index = buildContainerIndex(actor);
  const memo = new Map();
  const entries = [];
  for (const item of actor?.items ?? []) {
    if (!isContainer(item)) continue;
    const { load, trace } = computeAdjustedLoad(actor, item.id, {
      includeNested,
      defaultUnit,
      unitTable,
      index,
      memo,
      currencyLbs,
      onCycle,
      collectTrace: true
    });
    entries.push({
      item,
      capacityLbs: getCapacityLbs(item, defaultUnit, unitTable),
      loadLbs: load,
      reductionPct: getReductionPct(item),
      trace
    });
  }
  return entries;
}

function createProjectedActor(actor, candidateItems) {
  const candidates = [].concat(candidateItems);
  const byId = new Map(candidates.filter(item => item?.id != null).map(item => [item.id, item]));
  const items = Array.from(actor?.items ?? [], item => byId.get(item.id) ?? item);
  for (const candidate of candidates) {
    if (candidate?.id == null || !getItem(actor, candidate.id)) items.push(candidate);
  }
  return { items: new ItemCollectionView(items) };
}

function collectAffectedContainerIds(currentActor, projectedActor, candidates) {
  const affected = new Set();
  const addChain = (actor, startId) => {
    for (const id of collectContainerAncestorIds(actor, startId)) affected.add(id);
  };
  for (const candidate of candidates) {
    if (isContainer(candidate) && candidate.id != null) {
      addChain(projectedActor, candidate.id);
    }
    const nextContainer = candidate.system?.container ?? null;
    if (nextContainer) addChain(projectedActor, nextContainer);
    const prevContainer = candidate.id != null
      ? (getItem(currentActor, candidate.id)?.system?.container ?? null)
      : null;
    if (prevContainer) addChain(currentActor, prevContainer);
  }
  return affected;
}

function findCapacityViolations(
  currentActor,
  projectedActor,
  candidates,
  { includeNested, defaultUnit, unitTable, currencyLbs, onCycle }
) {
  const affectedIds = collectAffectedContainerIds(currentActor, projectedActor, candidates);
  if (!affectedIds.size) return [];

  const violations = [];
  const currentIndex = buildContainerIndex(currentActor);
  const projectedIndex = buildContainerIndex(projectedActor);
  const currentMemo = new Map();
  const projectedMemo = new Map();

  for (const containerId of affectedIds) {
    const projectedContainer = getItem(projectedActor, containerId);
    if (!projectedContainer || !isContainer(projectedContainer)) continue;

    const currentContainer = getItem(currentActor, containerId);
    const countCapacity = getCapacityCount(projectedContainer);
    const capacityLbs = countCapacity
      ? null
      : getCapacityLbs(projectedContainer, defaultUnit, unitTable);
    if (!countCapacity && !capacityLbs) continue;

    const measure = countCapacity
      ? (actorLike, index) => computeContentsCount(actorLike, containerId, { index })
      : (actorLike, index, memo) => computeAdjustedLoad(actorLike, containerId, {
        includeNested,
        defaultUnit,
        unitTable,
        index,
        memo,
        currencyLbs,
        onCycle
      }).load;

    const before = currentContainer ? measure(currentActor, currentIndex, currentMemo) : 0;
    const after = measure(projectedActor, projectedIndex, projectedMemo);
    const capacity = countCapacity ?? capacityLbs;
    const previousCapacity = currentContainer
      ? (countCapacity
        ? getCapacityCount(currentContainer)
        : getCapacityLbs(currentContainer, defaultUnit, unitTable))
      : null;

    const loadIncreased = after > before + LOAD_EPSILON;
    const capacityDecreased = previousCapacity == null
      || capacity < previousCapacity - LOAD_EPSILON;

    if (after > capacity + LOAD_EPSILON && (loadIncreased || capacityDecreased)) {
      violations.push({
        container: projectedContainer,
        kind: countCapacity ? "count" : "weight",
        capacity,
        before,
        after,
        delta: Math.max(0, after - before)
      });
    }
  }
  return violations;
}

function evaluateRestrictions(currentActor, projectedActor, candidates, weaponTypeMap, stopOnRestriction) {
  const restrictionFailures = [];
  for (const candidate of candidates) {
    const destinationId = candidate.system?.container ?? null;
    const previousId = candidate.id != null
      ? (getItem(currentActor, candidate.id)?.system?.container ?? null)
      : null;
    if (!destinationId || destinationId === previousId || !getItem(currentActor, destinationId)) {
      continue;
    }
    const destination = getItem(projectedActor, destinationId);
    const result = validateContainerRestrictions(destination, candidate, { weaponTypeMap });
    if (!result.ok) {
      restrictionFailures.push({
        container: destination,
        itemData: candidate,
        restrictions: result.restrictions,
        reason: result.reason
      });
      if (stopOnRestriction) return { restrictionFailures, aborted: true };
    }
  }
  return { restrictionFailures, aborted: false };
}

function pickPriorityViolation(projectedActor, candidates, violations) {
  if (!violations.length) return null;
  const preferredOrder = candidates.flatMap(candidate => [
    ...(candidate.system?.container
      ? collectContainerAncestorIds(projectedActor, candidate.system.container)
      : []),
    ...(isContainer(candidate) && candidate.id != null ? [candidate.id] : [])
  ]);
  return preferredOrder
    .map(containerId => violations.find(entry => entry.container.id === containerId))
    .find(Boolean) ?? violations[0];
}

/**
 * Evaluate candidate item creations/updates on an actor against container
 * entry restrictions and capacity rules, selecting the nearest-to-root
 * overflowing container first.
 */
export function evaluateContainerChanges(
  currentActor,
  candidates,
  {
    includeNested = true,
    defaultUnit = "lb",
    unitTable = DEFAULT_UNIT_CONVERSION,
    currencyLbs = NO_CURRENCY,
    weaponTypeMap = {},
    onCycle = null,
    stopOnRestriction = false
  } = {}
) {
  const projectedActor = createProjectedActor(currentActor, candidates);
  const { restrictionFailures, aborted } = evaluateRestrictions(
    currentActor,
    projectedActor,
    candidates,
    weaponTypeMap,
    stopOnRestriction
  );
  if (aborted) {
    return { ok: false, restrictionFailures, capacityViolation: null };
  }

  const violations = findCapacityViolations(currentActor, projectedActor, candidates, {
    includeNested,
    defaultUnit,
    unitTable,
    currencyLbs,
    onCycle
  });
  const capacityViolation = pickPriorityViolation(projectedActor, candidates, violations);

  return {
    ok: restrictionFailures.length === 0 && !capacityViolation,
    restrictionFailures,
    capacityViolation
  };
}
