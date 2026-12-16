# Foundry V14 release smoke test

Run this checklist in Foundry `14.371` with D&D5e `6.1.2`. libWrapper is no longer
required. Run steps 12–16 with a second browser signed in as a **player** who
owns the test character — a lot of the module's behaviour only differs there.

## Rules dialog

### UI and automatic theme regression

- Switch Foundry's UI color scheme between Dark (`Night`) and Light (`Parchment`) while
  a Container Rules window is open; verify it updates smoothly without losing drafts.
- Open two rules windows and confirm both update together when Foundry's theme changes.
- Change a rule and close: the confirmation dialog must share Foundry's active theme.
  Continue preserves the draft; discard closes cleanly.
- Open a container inside a locked compendium as GM and confirm the locked read-only banner displays.
- Open a container on a Tidy5e container sheet (`Tidy5eContainerSheetQuadrone`) if installed and
  verify the header gear button and active-rules dot indicator appear.
- Inspect all three tabs at 880px and 400px width, including long Russian labels.
  Preset descriptions must wrap, tab labels stay visible, quick reduction pills (`0%`–`100%`)
  work, and Save stays accessible.
- Open each multiselect near the bottom of the window, scroll `.cr-panes` / resize the window,
  and search for a non-matching term to verify the empty state and **Clear search** button.
- Use Left/Right/Home/End arrow keys across the tab bar, keyboard focus rings, and OS
  reduced-motion / Foundry low-performance mode; decorative motion stops cleanly.
- Verify GM editing and player read-only mode in both palettes.
- In a long subtype/property list, scroll to Shield (or another late option)
  and click its label. Search, options and count must stay visible. Repeat with
  End/Home + Space and with a group checkbox; only the options area should scroll.

The offline fixture in `tools/preview-ui.mjs` checks presentation with actual
Foundry CSS; these steps additionally verify the running application lifecycle.

1. Open a container item and choose **Container Rules**.
2. Confirm the window opens above the sheet, centered in the viewport, at a usable size.
3. Confirm the weight preview reads **Current contents** and shows the container's
   real load with a unit, e.g. `13.5 → 6.75 lb`. Dragging the slider updates it live.
4. Apply the **Quiver** preset: item types and categories change, the reduction does
   not. Apply **Clear all**: everything resets, slider and number field included.
5. Select and remove item types, subtypes, required properties, and forbidden properties.
6. Search inside each multiselect and use Arrow keys, Enter, Space, Escape, Home, and End.
7. Create a required/forbidden property conflict and confirm Save is disabled until resolved.
8. Save the rules, close the item, reopen it, and confirm every selection persists.

## Weight parity — the numbers must agree with dnd5e's own

Do this once with **Metric Weight Units off** and once with it **on**.

9. With a 50% reduction, confirm all three of these show the same load:
   - the capacity bar at the bottom of the container sheet;
   - `game.modules.get("weighty-containers").api.getContainerLoad(actor, containerId).loadLbs`;
   - `container.system.contentsWeight`.
10. Put a container inside a container, give both a reduction, and confirm the outer
    reduction also applies to what is in the inner one (they compound).
11. Tick dnd5e's `weightlessContents` property on a container: its contents must stop
    counting entirely, on the sheet and in the actor's encumbrance. Put coins in a
    container and confirm they count toward its load and are reduced with it.

## Enforcement and multi-user behaviour

12. Move an allowed item into the container and confirm its adjusted weight is displayed.
13. Try a forbidden item and a capacity overflow in both `block` and `warn` enforcement
    modes. Repeat with a container limited by **item count** instead of weight.
14. Give a container rules that its current contents do **not** satisfy, then equip,
    rename and change the quantity of an item already inside. All must succeed with no
    notification; only moving an item *into* the container is rejected.
15. As a player, overfill your own bag. Confirm the warning reaches you and the GM but
    **not** the other players (setting: *Who sees rejections*). As that player, open a
    container sheet: the header shows an eye icon, and the rules open read-only — banner
    shown, no presets, no Save.
16. Drop multiple items or a full sub-container (`createWithContents` / batch move) into
    a restricted or nearly-full container and verify combined limits block (or warn) atomically.

Expected result: no console errors from `weighty-containers`, the rules window remains
floating, saved flags survive reopening the item, and no number the module renders
disagrees with the number dnd5e renders beside it.
