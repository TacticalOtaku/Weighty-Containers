# Changelog

## 4.0.0

### Breaking Changes
- Updated platform requirements to Foundry VTT `14.371` and D&D 5e `6.1.2`.
- Raised `apiVersion` to `3` and removed the deprecated `openReductionDialog` alias (use `openRulesDialog`). Legacy `weightLbs` fields were also removed from capacity violation payloads in favor of display units (`before`, `after`, `capacity`, `delta`, `unit`, `kind`).
- Removed the manual Window Theme client setting; module windows now follow Foundry's active light or dark scheme automatically.

### Added
- Batch validation when creating or updating multiple items at once, including containers spawned with contents, so bulk moves can no longer slip past container capacity or restriction rules.
- Support for the container rules header button on Tidy5e container sheets alongside core D&D 5e container sheets, plus a subtle indicator dot when a container has saved rules.
- Quick percentage buttons (`0%`, `25%`, `50%`, `75%`, `100%`), a live load/capacity badge in the dialog header, locked compendium read-only banners, empty-search states with quick clear buttons, and left/right arrow-key navigation between tabs.

### Changed
- Redesigned the Container Rules dialog with automatic Night and Parchment palettes, bundled archival fonts (`Onest`, `Unbounded`, `JetBrains Mono`), container-query responsive layouts, and OS/Foundry reduced-motion support.
- Updated confirmation prompts and dropdown search panels to match the active Foundry theme and stay anchored during window moves or pane scrolls.

### Fixed
- Fixed load calculations when a container's item weight unit differs from its capacity weight unit, matching D&D 5e's container capacity bar even when nested container weight is excluded.
- Fixed batch item creation without temporary IDs so newly created items sum together instead of overwriting one another.
- Updated D&D 5e metric setting detection and per-subtype property catalog resolution for `dnd5e 6.1.2`.

### Performance
- Container enforcement skips full item serialization during pre-create and pre-update checks, ignores unrelated updates before expanding change diffs, and caches rule catalogs and dropdown element references.

## 3.10.1

### Fixed
- `containerCurrencyLbs` fallback for plain-object projections (without a live `system.currencyWeight` getter) now converts from the world display unit instead of the container's `weight.units`, preventing coin weight drift in metric worlds when `weight.units` differs.
- Unguarded `game.settings.get` reads during enforcement (`enforceMode`, `includeNested`) now use the shared safe settings reader with canonical defaults.
- `directContentsWeight` now respects the system display unit when a container's `weight.units` is unset and shares core load arithmetic with capacity enforcement.

### Changed
- Consolidated host-bound container operations into `scripts/foundry/containers.js`, removing pass-through injection bags from `api.js` and `debug.js`, internal cache parameters from `api.computeAdjustedLoad`, and duplicate host wiring from `main.js` and `enforcement.js`.
- Merged unit conversion into stateless `scripts/core/weight.js`, consolidated rule schema, flag persistence mapping, restriction validation, and rule presets into `scripts/core/rules.js`, and moved dnd5e catalog and label resolution into `scripts/integrations/dnd5e.js`.
- Inlined single-caller UI modules into `container-rules-app.js` and unified multiselect rendering and interaction in `scripts/ui/container-rules-multiselect.js`.
- Added Playwright Chromium/Edge fallback launcher (`tools/launch-browser.mjs`) for `tools/preview-ui.mjs` and `tools/check-multiselect.mjs`.

## 3.10.0

### Added
- `api.getCarriedShare(actor, item)`: the share (0 to 1) of an item's weight that its actor carries, with reductions,
  `weightlessContents` and the encumbrance filter applied as in `api.computeActorCarriedLbs`. Lets other modules
  show an actor's load after a change without re-implementing the container walk.

## 3.9.0

### Added
- Item Piles integration (with or without the Item Piles: D&D 5e bridge). Transfers, trades, "take all" and added
  items are checked in Item Piles' own pre-hooks and cancelled whole, before Item Piles removes anything from the
  source. A refusal half-way through would have lost the items. A container taken with its contents is weighed full;
  in warn mode it is warned about and goes through.
- `api.getContainerLoad` returns `count`, `capacityCount` and `kind`.

### Fixed
- In metric worlds coins weighed 2.5 times too little: dnd5e's coin weight is in kilograms there, and the module
  added it as pounds. A container's coins now count in its own weight units, an actor's in the display unit, as on
  the sheet. Capacity checks and `api.computeActorCarriedLbs` were affected.
- `api.getContainerLoad` judged a container with an item-count capacity by weight. `pct`, `isOver` and
  `hasCapacity` now follow the count, as dnd5e does.

### Changed
- Toggling "Include nested containers" no longer re-prepares every actor and token: encumbrance does not depend on
  it. Open container sheets are still redrawn.
- Pre-dnd5e 3.0 data shapes (`capacity.value`, a bare-number capacity or weight, object-shaped properties) are no
  longer read; dnd5e 5.3.3 migrates them on load.

## 3.8.0

### Fixed
- `api.computeActorCarriedLbs` ignored nested contents when "Include nested containers" was off, so it could report
  less than the sheet's encumbrance. The setting is documented to leave carried weight alone; now it does.
- Giving a container its first capacity below what it already holds is judged like lowering an existing capacity.
  Before, lowering 10 → 5 was blocked while setting none → 5 went through.
- Rejection notices no longer show text taken from the socket. Each client rebuilds the message from checked fields
  with the world's own wording, so a forged socket message cannot impersonate the module. Clients on 3.7.0 and 3.8.0
  do not understand each other's notices; update every client together.

### Changed
- Removed the attempt to weigh a container together with the contents dropped with it: Foundry never passes the rest
  of the batch to `preCreateItem`, so it never ran. The limit is documented in `docs/architecture.md`.
- `weightyCont.dumpLog()` prints the in-memory log buffer, which the log settings fill but nothing could read.
- Rule label catalogs are built once per rejection message instead of once per rule.

### Development
- Tests for the rule preset registry, the option-list controller and socket payload validation.
- `tools/check-multiselect.mjs` explains its arguments instead of crashing; both browser tools are described in
  `docs/architecture.md`.
- Dead code removed: `displayToLbs`, `WCSocket#executeForEveryone`, `ItemCollectionView#find`, `WCLogger#keepBuffer`.

## 3.7.0

### Changed
- The manifest caps compatibility at Foundry 14 until the next core generation is tested.
- socketlib is listed under `relationships.recommends`, so Foundry shows it as a recommended module. The previous
  `optional` key is not part of Foundry's manifest schema and was dropped silently.
- Localisation keys are nested under `WC` in `lang/*.json` (they were flat `weighty-containers.*` keys). Translations
  maintained outside this repository need the same move.

### Development
- ESLint and Prettier; `npm run check`, `deploy`, `package` and `release` as in the other TacticalOtaku modules.
  `npm run deploy` replaces `npm run sync`; `FOUNDRY_DATA` now names the Foundry `Data` folder.
- `npm run release` validates `module.json` and writes `dist/weighty-containers-v<version>.zip`; it never replaces an
  existing archive.
- Font Awesome classes use the current `fa-solid` names.
- Architecture notes in `docs/architecture.md`.

## 3.6.0 and earlier

This file starts after 3.6.0. Earlier versions are listed on the
[GitHub releases page](https://github.com/TacticalOtaku/Weighty-Containers/releases).
