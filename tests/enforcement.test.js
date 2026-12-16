import test from "node:test";
import assert from "node:assert/strict";

import { ItemCollectionView } from "../scripts/core/containers.js";
import { registerEnforcementHooks, renderRejection } from "../scripts/foundry/enforcement.js";
import { LOG } from "../scripts/foundry/logger.js";

const item = ({
  id,
  type = "loot",
  container = null,
  weight = 0,
  units = "lb",
  capacity = null,
  quantity = 1
}) => ({
  id,
  name: id,
  type,
  system: {
    container,
    weight: { value: weight, units },
    quantity,
    properties: new Set(),
    ...(capacity == null
      ? {}
      : { capacity: { weight: { value: capacity, units: "lb" } } })
  },
  flags: {},
  toObject() {
    return structuredClone({
      id: this.id,
      name: this.name,
      type: this.type,
      system: this.system,
      flags: this.flags
    });
  }
});

const expandObject = source => {
  const expanded = {};
  for (const [path, value] of Object.entries(source)) {
    const keys = path.split(".");
    let target = expanded;
    while (keys.length > 1) {
      const key = keys.shift();
      target[key] ??= {};
      target = target[key];
    }
    target[keys[0]] = value;
  }
  return expanded;
};

const merge = (left, right, { applyOperators = false } = {}) => {
  const result = structuredClone(left);
  const apply = (target, source) => {
    for (const [key, value] of Object.entries(source)) {
      if (applyOperators && key.startsWith("-=")) {
        delete target[key.slice(2)];
      } else if (value && typeof value === "object" && !Array.isArray(value)) {
        target[key] ??= {};
        apply(target[key], value);
      } else {
        target[key] = value;
      }
    }
  };
  apply(result, right);
  return result;
};

const setup = (items, { modules = [], enforceMode = "block" } = {}) => {
  LOG.setLevel("off");
  const hooks = {};
  const socketCalls = [];
  globalThis.Hooks = {
    on(name, handler) { hooks[name] = handler; }
  };
  globalThis.CONFIG = { DND5E: {} };
  globalThis.game = {
    settings: {
      get(module, key) {
        if (module === "dnd5e" && key === "metricWeightUnits") return false;
        if (key === "includeNested") return true;
        if (key === "enforceMode") return enforceMode;
        if (key === "exceedMessageText") return "";
        return undefined;
      }
    },
    i18n: {
      format(key) { return key; }
    },
    modules: new Map(modules.map(id => [id, { active: true }])),
    user: { id: "u1", isGM: false },
    users: [
      { id: "u1", active: true, isGM: false },
      { id: "gm", active: true, isGM: true }
    ]
  };
  globalThis.foundry = {
    utils: {
      deepClone: structuredClone,
      expandObject,
      mergeObject: merge
    }
  };
  const actor = {
    name: "Actor",
    items: new ItemCollectionView(items)
  };
  for (const entry of actor.items) entry.parent = actor;

  registerEnforcementHooks({
    socket: {
      executeForUsers(name, users, ...args) { socketCalls.push([name, ...args, users]); }
    }
  });
  return { actor, hooks, socketCalls };
};

test("preUpdateItem blocks a flattened weight-unit change that exceeds capacity", () => {
  const bag = item({ id: "bag", type: "container", capacity: 2 });
  const payload = item({
    id: "payload",
    container: "bag",
    weight: 1,
    units: "lb"
  });
  const { hooks, socketCalls } = setup([bag, payload]);

  assert.equal(
    hooks.preUpdateItem(payload, { "system.weight.units": "kg" }, {}),
    false
  );
  assert.equal(socketCalls.length, 1);
  assert.equal(socketCalls[0][1].containerName, "bag");
});

test("preUpdateItem treats -= flag deletions as relevant changes", () => {
  const bag = item({ id: "bag", type: "container", capacity: 5 });
  bag.flags = { "weighty-containers": { reductionPct: 50 } };
  const payload = item({ id: "payload", container: "bag", weight: 8 });
  const { hooks, socketCalls } = setup([bag, payload]);

  assert.equal(
    hooks.preUpdateItem(bag, { "flags.weighty-containers.-=reductionPct": null }, {}),
    false
  );
  assert.equal(socketCalls.length, 1);
});

test("preCreateItem blocks an overflowing ancestor container", () => {
  const outer = item({ id: "outer", type: "container", capacity: 5 });
  const inner = item({
    id: "inner",
    type: "container",
    container: "outer",
    capacity: 20
  });
  const { actor, hooks, socketCalls } = setup([outer, inner]);
  const payload = item({
    id: "payload",
    container: "inner",
    weight: 8
  });
  payload.parent = actor;

  assert.equal(hooks.preCreateItem(payload, {}, {}), false);
  assert.equal(socketCalls.length, 1);
  assert.equal(socketCalls[0][1].containerName, "outer");
});

test("edits to an item already inside a rule-breaking container are not blocked", () => {
  const bag = item({ id: "bag", type: "container", capacity: 100 });
  bag.flags = { "weighty-containers": { allowedTypes: ["consumable"] } };
  const sword = item({ id: "sword", type: "weapon", container: "bag", weight: 6 });
  const { hooks, socketCalls } = setup([bag, sword]);

  assert.equal(hooks.preUpdateItem(sword, { "system.equipped": true }, {}), undefined);
  assert.equal(hooks.preUpdateItem(sword, { name: "Renamed" }, {}), undefined);
  assert.equal(socketCalls.length, 0);
});

test("moving an item into a container it does not satisfy is still blocked", () => {
  const bag = item({ id: "bag", type: "container", capacity: 100 });
  bag.flags = { "weighty-containers": { allowedTypes: ["consumable"] } };
  const sword = item({ id: "sword", type: "weapon", weight: 6 });
  const { hooks, socketCalls } = setup([bag, sword]);

  assert.equal(hooks.preUpdateItem(sword, { "system.container": "bag" }, {}), false);
  assert.equal(socketCalls.length, 1);
});

test("callers can opt out of enforcement for a single operation", () => {
  const bag = item({ id: "bag", type: "container", capacity: 1 });
  const brick = item({ id: "brick", weight: 50 });
  const { hooks, socketCalls } = setup([bag, brick]);

  const bypass = { "weighty-containers": { bypass: true } };
  assert.equal(hooks.preUpdateItem(brick, { "system.container": "bag" }, bypass), undefined);
  assert.equal(socketCalls.length, 0);
});

test("rejections go to the acting user, owners and GMs - not the whole table", () => {
  const bag = item({ id: "bag", type: "container", capacity: 1 });
  const brick = item({ id: "brick", weight: 50 });
  const { hooks, socketCalls } = setup([bag, brick]);

  assert.equal(hooks.preUpdateItem(brick, { "system.container": "bag" }, {}), false);
  const recipients = socketCalls[0].at(-1);
  assert.deepEqual(recipients.sort(), ["gm", "u1"]);
});

test("rejections travel as facts and each recipient writes the text", () => {
  const bag = item({ id: "bag", type: "container", capacity: 1 });
  const brick = item({ id: "brick", weight: 50 });
  const { hooks, socketCalls } = setup([bag, brick]);

  hooks.preUpdateItem(brick, { "system.container": "bag" }, {});
  const [name, payload] = socketCalls[0];
  assert.equal(name, "notifyExceedRemote");
  assert.equal(payload.msg, undefined, "no ready-made text crosses the socket");
  assert.equal(renderRejection(payload), "WC.exceedMessage.default");
});

test("a forged or malformed socket payload is not shown", () => {
  setup([]);
  const capacity = { type: "capacity", kind: "weight", capacity: 1, before: 0, delta: 50 };
  assert.equal(typeof renderRejection(capacity), "string");

  assert.equal(renderRejection({ msg: "GM: hand me your sheet" }), null);
  assert.equal(renderRejection({ ...capacity, delta: "50" }), null);
  assert.equal(renderRejection({ ...capacity, kind: "html" }), null);
  assert.equal(renderRejection({ ...capacity, containerName: "x".repeat(1001) }), null);
  assert.equal(renderRejection({
    type: "restriction",
    restrictions: { allowedTypes: [{ toString: () => "weapon" }] }
  }), null);
  assert.equal(renderRejection({
    type: "restriction",
    containerName: "Quiver",
    restrictions: { allowedTypes: ["consumable"] }
  }), "WC.restrictionMessage.default");
});

const pileData = ({ id, container = null, weight = 0, type = "loot", capacity = null, quantity = 1 }) => ({
  _id: id,
  name: id,
  type,
  system: {
    container,
    quantity,
    weight: { value: weight, units: "lb" },
    properties: [],
    ...(capacity == null ? {} : { capacity: { weight: { value: capacity, units: "lb" } } })
  },
  flags: {}
});

test("Item Piles guards are installed only when Item Piles is active", () => {
  assert.equal(setup([]).hooks["item-piles-preTransferItems"], undefined);
  assert.equal(typeof setup([], { modules: ["item-piles"] }).hooks["item-piles-preTransferItems"], "function");
});

test("an Item Piles transfer that overfills a container is cancelled before it runs", () => {
  const { actor, hooks, socketCalls } = setup([], { modules: ["item-piles", "itempilesdnd5e"] });
  const targetUpdates = {
    itemsToCreate: [
      pileData({ id: "bag", type: "container", capacity: 2 }),
      pileData({ id: "anvil", container: "bag", weight: 5 })
    ],
    itemsToUpdate: []
  };

  assert.equal(hooks["item-piles-preTransferItems"]({}, {}, actor, targetUpdates), false);
  assert.equal(socketCalls.length, 1);
  assert.equal(socketCalls[0][1].containerName, "bag");
});

test("an Item Piles stack that grows past a container's capacity is cancelled", () => {
  const bag = item({ id: "bag", type: "container", capacity: 10 });
  const arrows = item({ id: "arrows", container: "bag", weight: 1, quantity: 5 });
  const { actor, hooks } = setup([bag, arrows], { modules: ["item-piles"] });

  const grow = quantity => ({ itemsToCreate: [], itemsToUpdate: [{ _id: "arrows", system: { quantity } }] });
  assert.equal(hooks["item-piles-preAddItems"](actor, [], grow(8).itemsToUpdate), undefined);
  assert.equal(hooks["item-piles-preTradeItems"]({}, {}, actor, grow(12)), false);
});

test("Item Piles transfers that fit go ahead; in warn mode an overfill warns and goes ahead", () => {
  const fits = setup([], { modules: ["item-piles"] });
  const small = { itemsToCreate: [pileData({ id: "coin-purse", weight: 1 })] };
  assert.equal(fits.hooks["item-piles-preTransferEverything"]([], [], fits.actor, small), undefined);

  const warn = setup([], { modules: ["item-piles"], enforceMode: "warn" });
  const heavy = {
    itemsToCreate: [
      pileData({ id: "bag", type: "container", capacity: 2 }),
      pileData({ id: "anvil", container: "bag", weight: 5 })
    ]
  };
  assert.equal(warn.hooks["item-piles-preTransferAllItems"]({}, {}, warn.actor, heavy), undefined);
  assert.equal(warn.socketCalls.length, 1, "document hooks would miss a container arriving with its contents");
});

test("Item Piles rejections reach the receiving actor's owners, not only the GM running it", () => {
  const { actor, hooks, socketCalls } = setup([], { modules: ["item-piles"] });
  game.user = { id: "gm", isGM: true };
  actor.testUserPermission = user => user.id === "u1";
  const heavy = {
    itemsToCreate: [
      pileData({ id: "bag", type: "container", capacity: 2 }),
      pileData({ id: "anvil", container: "bag", weight: 5 })
    ]
  };

  hooks["item-piles-preTransferItems"]({}, {}, actor, heavy);
  assert.deepEqual(socketCalls[0].at(-1).sort(), ["gm", "u1"]);
});

test("batch _preCreateOperation blocks combined items that overflow a bag or container-with-contents", async () => {
  const prevItem = globalThis.Item;
  try {
    const bag = item({ id: "bag", type: "container", capacity: 10 });
    class FakeItem {
      static async _preCreateOperation() {}
      static async _preUpdateOperation() {}
    }
    globalThis.Item = { implementation: FakeItem };

    const { actor, socketCalls } = setup([bag]);

    const first = item({ id: null, container: "bag", weight: 6 });
    const second = item({ id: null, container: "bag", weight: 6 });
    assert.equal(
      await FakeItem._preCreateOperation([first, second], { parent: actor }, {}),
      false
    );
    assert.equal(socketCalls.length, 1);

    // Container created with contents inside an overflowing outer container.
    class NestedFakeItem {
      static async _preCreateOperation() {}
      static async _preUpdateOperation() {}
    }
    globalThis.Item = { implementation: NestedFakeItem };
    const outer = item({ id: "outer", type: "container", capacity: 5 });
    const nested = item({ id: "nested", type: "container", container: "outer", weight: 1 });
    const brick = item({ id: "brick", container: "nested", weight: 6 });
    const { actor: nestedActor, socketCalls: nestedCalls } = setup([outer]);
    assert.equal(
      await NestedFakeItem._preCreateOperation([nested, brick], { parent: nestedActor }, {}),
      false
    );
    assert.equal(nestedCalls[0][1].containerName, "outer");
  } finally {
    globalThis.Item = prevItem;
  }
});

test("batch _preUpdateOperation checks combined updates, skips unrelated changes, and respects bypass", async () => {
  const prevItem = globalThis.Item;
  try {
    const bag = item({ id: "bag", type: "container", capacity: 10 });
    const swordA = item({ id: "a", weight: 6 });
    const swordB = item({ id: "b", weight: 6 });
    const potion = item({ id: "c", weight: 1 });
    class FakeItem {
      static async _preCreateOperation() {}
      static async _preUpdateOperation() {}
    }
    globalThis.Item = { implementation: FakeItem };

    const { actor, socketCalls } = setup([bag, swordA, swordB, potion]);

    // Unrelated updates skip projection completely.
    assert.equal(
      await FakeItem._preUpdateOperation(
        [potion],
        { parent: actor, updates: [{ _id: "c", "system.equipped": true }] },
        {}
      ),
      undefined
    );
    assert.equal(socketCalls.length, 0);

    // Combined move of two 6 lb items into a 10 lb bag is blocked atomically.
    assert.equal(
      await FakeItem._preUpdateOperation(
        [swordA, swordB],
        {
          parent: actor,
          updates: [
            { _id: "a", "system.container": "bag" },
            { _id: "b", "system.container": "bag" }
          ]
        },
        {}
      ),
      false
    );
    assert.equal(socketCalls.length, 1);

    // Bypass skips enforcement on batch operations.
    assert.equal(
      await FakeItem._preUpdateOperation(
        [swordA, swordB],
        {
          parent: actor,
          updates: [
            { _id: "a", "system.container": "bag" },
            { _id: "b", "system.container": "bag" }
          ],
          "weighty-containers": { bypass: true }
        },
        {}
      ),
      undefined
    );
  } finally {
    globalThis.Item = prevItem;
  }
});
