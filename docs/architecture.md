# Weighty Containers architecture

A map of the code for anyone extending it. Supported platform: Foundry VTT `14.371`, `dnd5e` `6.1.2`; `socketlib` optional.
The public API is documented in [`API.md`](../API.md).

## Layers

```text
scripts/
  main.js            composition root: startup hooks for settings, ContainerData patch, enforcement, sheet UI and public API
  constants.js       MODULE_ID, I18N (localisation root "WC"), log levels
  core/              pure logic — no game/ui/Hooks access, unit tested in plain Node
    weight.js          stateless unit conversion, own weight, capacity
    rules.js           container rule schema, flag persistence mapping, content validation, rule presets
    theme.js           motion cap calculation (`full` | `reduced` | `off`)
    containers.js      adjusted/direct load, actor carried weight, carried share, change evaluation (cycles detected)
  integrations/
    dnd5e.js           weight units, cached rule catalogs & labels, weapon types, currency weight, encumbrance filter
    item-piles.js      Item Piles pre-hooks that put items on an actor (optional module)
  foundry/           everything that touches the Foundry runtime
    runtime.js         module settings defaults & safe readers, ContainerData contentsWeight/computeCapacity patch
    containers.js      host-bound container operations binding core, dnd5e and runtime settings
    enforcement.js     batch _preCreateOperation / _preUpdateOperation + preCreateItem / preUpdateItem guards & sockets
    theme-root.js      automatic Foundry dark/light & OS reduced-motion sync onto `.wc-app` windows
    api.js             the public API v3 object and its hooks
    socket.js          socketlib facade with a native-socket fallback
    logger.js, debug.js
  ui/                ContainerRulesApp (ApplicationV2), state, multiselect widget and renderDocumentSheetV2 hooks
styles/
  tokens.css         bundled OFL fonts (`Onest`, `Unbounded`, `JetBrains Mono`) and Night/Parchment tokens
  frame.css          `.wc-app` window chrome, dialogs, scrollbars, motion gates, `.wc-inline-gear`
  container-rules.css  rules editor layout and multiselect panel styles
assets/fonts/        self-hosted WOFF2 variable fonts and OFL licenses
```

The dependency direction is one-way: `ui` → `foundry` / `integrations` → `core`. Core functions receive what they
need from the runtime as arguments (`computeAdjustedLoad(actor, id, { defaultUnit, unitTable, currencyLbs, onCycle })`).

## How the reduction reaches dnd5e

`foundry/runtime.js` patches dnd5e's `ContainerData#contentsWeight` getter and `computeCapacity` at `setup` so container reductions and mixed weight/capacity units stay consistent across sheets, capacity bars, and encumbrance tracks. If the patch cannot be installed at `setup` it is retried at `ready`, followed by one re-preparation of the actors.

Weights use dnd5e's own unit table (`CONFIG.DND5E.weightUnits`, where a kilogram is 2.5 lb). Actor Inventory Manager
relies on the same table; any other factor makes the two modules disagree.

## Enforcement

`preCreateItem` and `preUpdateItem` project the change and pass candidates to `core/containers.js#evaluateContainerChanges`.
Updates that touch no weight- or rule-relevant path skip the projection. The `enforceMode` world setting decides between
blocking and warning. Other modules and macros can bypass a check with the operation option
`{ "weighty-containers": { bypass: true } }`.

With Item Piles active, its transfers, trades and added items are checked as one batch in its own pre-hooks
(`integrations/item-piles.js`). Item Piles deletes from the source before it creates on the target, so the check
has to cancel the operation there; a refusal in `preCreateItem` would lose the items. The batch is projected in one
go, so a container taken with its contents is weighed full. In warn mode the guard warns and lets the operation run.

Rejections are shown to the users chosen by the `notifyScope` setting through the socket. The socket facade has no
"run as GM" method: no client can ask a GM to write documents on its behalf.

## Public API

`game.modules.get("weighty-containers").api` (API version 2) is the supported handle; `globalThis.weightyCont` remains
as a console handle. Hooks: `weighty-containers.ready` (api) and `weighty-containers.updateContainerRules`
(item, config). Container rules are stored as item flags `flags.weighty-containers.*`.

## Localisation

`lang/en.json` and `lang/ru.json`, nested under `WC`. Code builds keys from the `I18N` constant; hook names and flags
keep the module id.

## Checks

`npm run check` runs `tools/check-project.mjs` (manifest, ESM imports, locale parity), ESLint, and the `node --test` suite.
`tools/preview-ui.mjs` renders the real templates in Night and Parchment palettes for visual review, and
`tools/check-multiselect.mjs` drives the option lists with mouse and keyboard in a real browser; both take
`<Foundry resources/app> <node_modules with playwright>` and launch Playwright's Chromium (with fallback to Edge, or
`PLAYWRIGHT_CHANNEL` / `PLAYWRIGHT_EXECUTABLE_PATH`).
`tests/manual/foundry-v14-smoke.md` is the in-world scenario.
