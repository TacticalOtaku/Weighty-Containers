import { I18N } from "../constants.js";
import { RULE_SELECTION_NAMES, normalizeToken, parseTokenList } from "../core/rules.js";

export function escapeHtml(value) {
  const text = String(value ?? "");
  const escape = globalThis.foundry?.utils?.escapeHTML;
  if (escape) return escape(text);
  return text.replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  }[c]));
}

export function prepareRuleGroups(groups, selectedValues) {
  const selected = new Set(parseTokenList(selectedValues));
  const known = new Set(
    groups.flatMap(group => group.options.map(option => normalizeToken(option.value)))
  );
  const unknownOptions = Array.from(selected)
    .filter(value => !known.has(value))
    .map(value => ({ value, label: value }));
  if (!unknownOptions.length) return groups;
  return [...groups, {
    key: "savedValues",
    label: game.i18n.localize(`${I18N}.configDialog.groups.savedValues`),
    options: unknownOptions,
    saved: true,
    types: []
  }];
}

export function renderRuleMultiselect({
  name,
  groups,
  selectedValues,
  placeholder,
  idPrefix = "wc"
}) {
  const selected = new Set(parseTokenList(selectedValues));
  const allGroups = prepareRuleGroups(groups, selectedValues);
  // Several rules windows can be open at once; ids must not collide.
  const panelId = `${idPrefix}-${name}-options`;
  const checkedAttr = value => selected.has(normalizeToken(value)) ? " checked" : "";
  const groupMarkup = allGroups.map((group, groupIndex) => {
    const groupKey = group.key ?? `group-${groupIndex}`;
    const groupTypes = (group.types ?? []).map(normalizeToken).filter(Boolean).join(",");
    const options = group.options.map(option => {
      const value = normalizeToken(option.value);
      return `
        <label class="cr-option-row" data-search="${escapeHtml(`${option.label} ${value}`.toLocaleLowerCase())}">
          <input type="checkbox" name="${escapeHtml(name)}" value="${escapeHtml(value)}"
                 data-label="${escapeHtml(option.label)}"${checkedAttr(value)}>
          <span class="cr-checkbox-mark" aria-hidden="true"><i class="fa-solid fa-check"></i></span>
          <span class="cr-option-label">${escapeHtml(option.label)}</span>
        </label>`;
    }).join("");
    return `
      <section class="cr-option-group" data-group="${escapeHtml(groupKey)}"
               data-types="${escapeHtml(groupTypes)}"${group.saved ? ' data-saved="true"' : ""}>
        <label class="cr-option-group-header">
          <input type="checkbox" data-group-toggle="true">
          <span class="cr-checkbox-mark" aria-hidden="true"><i class="fa-solid fa-check"></i></span>
          <span>${escapeHtml(group.label)}</span>
          <span class="cr-group-count" aria-hidden="true"></span>
        </label>
        <div class="cr-option-group-items">${options}</div>
      </section>`;
  }).join("");

  return `
    <div class="cr-multiselect" data-select="${escapeHtml(name)}" data-placeholder="${escapeHtml(placeholder)}">
      <div class="cr-combobox" role="combobox" tabindex="0" aria-haspopup="listbox"
           aria-expanded="false" aria-controls="${escapeHtml(panelId)}">
        <div class="cr-selection" data-selection></div>
        <button type="button" class="cr-icon-button cr-select-clear" data-action="clearSelect"
                data-select-name="${escapeHtml(name)}" aria-label="${escapeHtml(game.i18n.localize(`${I18N}.configDialog.actions.clear`))}"
                title="${escapeHtml(game.i18n.localize(`${I18N}.configDialog.actions.clear`))}">
          <i class="fa-solid fa-xmark"></i>
        </button>
        <button type="button" class="cr-icon-button cr-select-toggle" data-action="toggleSelect"
                data-select-name="${escapeHtml(name)}" aria-label="${escapeHtml(game.i18n.localize(`${I18N}.configDialog.actions.open`))}">
          <i class="fa-solid fa-chevron-down"></i>
        </button>
      </div>
      <div id="${escapeHtml(panelId)}" class="cr-select-panel" role="listbox" aria-multiselectable="true"
           popover="manual" hidden>
        <div class="cr-select-toolbar">
          <label class="cr-search">
            <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
            <input type="search" data-select-search autocomplete="off"
                   placeholder="${escapeHtml(game.i18n.localize(`${I18N}.configDialog.search`))}">
            <button type="button" class="cr-search-clear" data-action="clearSearch"
                    data-select-name="${escapeHtml(name)}" hidden
                    aria-label="${escapeHtml(game.i18n.localize(`${I18N}.configDialog.actions.clearSearch`))}"
                    title="${escapeHtml(game.i18n.localize(`${I18N}.configDialog.actions.clearSearch`))}">
              <i class="fa-solid fa-xmark" aria-hidden="true"></i>
            </button>
          </label>
          <div class="cr-select-actions">
            <button type="button" data-action="selectVisible" data-select-name="${escapeHtml(name)}">
              ${escapeHtml(game.i18n.localize(`${I18N}.configDialog.actions.selectVisible`))}
            </button>
            <button type="button" data-action="deselectVisible" data-select-name="${escapeHtml(name)}">
              ${escapeHtml(game.i18n.localize(`${I18N}.configDialog.actions.deselectVisible`))}
            </button>
            <button type="button" data-action="clearSelect" data-select-name="${escapeHtml(name)}">
              ${escapeHtml(game.i18n.localize(`${I18N}.configDialog.actions.clear`))}
            </button>
            <span class="cr-select-total" data-select-total></span>
          </div>
        </div>
        <div class="cr-options wc-scrollable">${groupMarkup}</div>
        <div class="cr-select-empty" data-select-empty hidden>
          <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
          <span>${escapeHtml(game.i18n.localize(`${I18N}.configDialog.emptySearch`))}</span>
          <button type="button" data-action="clearSearch" data-select-name="${escapeHtml(name)}">
            ${escapeHtml(game.i18n.localize(`${I18N}.configDialog.actions.clearSearch`))}
          </button>
        </div>
        <div class="cr-select-result" data-select-result></div>
      </div>
    </div>`;
}

export class ContainerRulesMultiselectController {
  constructor({ rules, getElement, animate, onSelectionChange }) {
    this.rules = rules;
    this.getElement = getElement;
    this.animate = animate;
    this.onSelectionChange = onSelectionChange;
    this._domCache = new WeakMap();
  }

  _dom(root) {
    if (!root) return null;
    let cached = this._domCache.get(root);
    if (!cached) {
      const inputs = Array.from(root.querySelectorAll('.cr-option-row input[type="checkbox"]'));
      const groups = Array.from(root.querySelectorAll(".cr-option-group")).map(group => {
        const groupInputs = Array.from(group.querySelectorAll('.cr-option-row input[type="checkbox"]'));
        return {
          group,
          toggle: group.querySelector("[data-group-toggle]"),
          count: group.querySelector(".cr-group-count"),
          inputs: groupInputs,
          rows: groupInputs.map(input => ({ input, row: input.closest(".cr-option-row") }))
        };
      });
      cached = {
        selection: root.querySelector("[data-selection]"),
        clearBtn: root.querySelector(".cr-select-clear"),
        totalEl: root.querySelector("[data-select-total]"),
        resultEl: root.querySelector("[data-select-result]"),
        searchInput: root.querySelector("[data-select-search]"),
        searchClear: root.querySelector(".cr-search-clear"),
        emptyEl: root.querySelector("[data-select-empty]"),
        optionsEl: root.querySelector(".cr-options"),
        combobox: root.querySelector(".cr-combobox"),
        panel: root.querySelector(".cr-select-panel"),
        inputs,
        uniqueCount: new Set(inputs.map(input => normalizeToken(input.value))).size,
        groups
      };
      this._domCache.set(root, cached);
    }
    return cached;
  }

  get element() {
    return this.getElement();
  }

  setRules(rules) {
    this.rules = rules;
  }

  root(name) {
    return this.element?.querySelector?.(`.cr-multiselect[data-select="${name}"]`) ?? null;
  }

  setPropertyError(hasErrors) {
    for (const name of ["requiredProperties", "forbiddenProperties"]) {
      const root = this.root(name);
      root?.classList.toggle("is-invalid", hasErrors);
      root?.querySelector(".cr-combobox")?.setAttribute("aria-invalid", String(hasErrors));
    }
  }

  focusSelect(name) {
    this.root(name)?.querySelector(".cr-combobox")?.focus();
  }

  setSelection(name, values) {
    if (!this.rules.setSelection(name, values)) return;
    this.syncSelection(name);
    this.onSelectionChange(name);
  }

  removeSelection(name, token) {
    if (!this.rules.removeSelection(name, token)) return;
    this.syncSelection(name);
    this.onSelectionChange(name);
  }

  removeUnavailableSubtypes() {
    this.rules.removeUnavailableSubtypes();
    this.syncSelection("allowedSubtypes");
    this.onSelectionChange("allowedSubtypes");
  }

  resolvePropertyConflicts(keep) {
    const changed = this.rules.resolvePropertyConflicts(keep);
    this.syncSelection(changed);
    this.onSelectionChange(changed);
  }

  syncInputs(names = RULE_SELECTION_NAMES) {
    for (const name of names) {
      const root = this.root(name);
      const selected = new Set(this.rules.getSelection(name));
      for (const input of root?.querySelectorAll?.('.cr-option-row input[type="checkbox"]') ?? []) {
        input.checked = selected.has(normalizeToken(input.value));
      }
    }
  }

  syncSelection(name) {
    this.syncInputs([name]);
    this.refresh(this.root(name));
    if (name === "allowedTypes") {
      this.applyFilter(this.root("allowedSubtypes"));
      this.refreshSubtypeWarning();
    }
    if (name === "allowedSubtypes") this.refreshSubtypeWarning();
  }

  bulkVisible(name, checked) {
    const root = this.root(name);
    if (!root) return;
    const values = new Set(this.rules.getSelection(name));
    for (const input of this.visibleRowInputs(root)) {
      const token = normalizeToken(input.value);
      checked ? values.add(token) : values.delete(token);
    }
    this.setSelection(name, Array.from(values));
  }

  visibleRowInputs(root) {
    if (!root) return [];
    return Array.from(root.querySelectorAll('.cr-option-row input[type="checkbox"]'))
      .filter(input => (
        !input.closest(".cr-option-row").hidden
        && !input.closest(".cr-option-group").hidden
      ));
  }

  refreshAll() {
    for (const name of RULE_SELECTION_NAMES) this.refresh(this.root(name));
    this.applyFilter(this.root("allowedSubtypes"));
    this.refreshSubtypeWarning();
  }

  refresh(root) {
    if (!root) return;
    const dom = this._dom(root);
    const name = root.dataset.select;
    const selected = new Set(this.rules.getSelection(name));
    const labels = this.rules.selectionLabels(name);
    const selection = dom.selection;
    const visibleLabels = labels.slice(0, 3);
    const hiddenNames = labels.slice(3).map(entry => entry.label).join(", ");
    const chips = visibleLabels.map(({ value, label }) => `
      <button type="button" class="cr-chip" data-action="removeSelection"
              data-select-name="${escapeHtml(name)}" data-token="${escapeHtml(value)}"
              title="${escapeHtml(game.i18n.localize(`${I18N}.configDialog.actions.remove`))}">
        <span>${escapeHtml(label)}</span><i class="fa-solid fa-xmark" aria-hidden="true"></i>
      </button>`).join("");
    const more = labels.length > 3
      ? `<span class="cr-chip cr-chip-more" title="${escapeHtml(hiddenNames)}">+${labels.length - 3}</span>`
      : "";
    const placeholder = `<span class="cr-placeholder">${escapeHtml(root.dataset.placeholder)}</span>`;
    const mobile = `<span class="cr-mobile-selection">${escapeHtml(game.i18n.format(
      `${I18N}.configDialog.selectedCount`,
      { count: labels.length }
    ))}</span>`;
    const previousCount = Number(root.dataset.selectionCount ?? -1);
    selection.innerHTML = labels.length ? `${chips}${more}${mobile}` : placeholder;
    selection.title = labels.map(entry => entry.label).join(", ");
    root.dataset.selectionCount = String(labels.length);
    if (previousCount >= 0 && previousCount !== labels.length) {
      for (const [index, chip] of Array.from(selection.querySelectorAll(".cr-chip")).entries()) {
        this.animate(chip, [
          { opacity: .35, transform: "translateY(3px) scale(.96)" },
          { opacity: 1, transform: "translateY(0) scale(1)" }
        ], { delay: Math.min(index, 3) * 24 });
      }
    }

    if (dom.clearBtn) dom.clearBtn.hidden = selected.size === 0;
    if (dom.totalEl) dom.totalEl.textContent = game.i18n.format(`${I18N}.configDialog.selectedOf`, {
      selected: selected.size,
      total: dom.uniqueCount
    });
    this._refreshResultFooter(root);

    for (const groupEntry of dom.groups) {
      for (const { input, row } of groupEntry.rows) {
        row.classList.toggle("is-selected", input.checked);
        row.setAttribute("aria-selected", String(input.checked));
      }
      this.refreshGroupState(groupEntry);
    }
  }

  refreshGroupState(groupOrEntry) {
    const isEntry = Boolean(groupOrEntry && "group" in groupOrEntry && Array.isArray(groupOrEntry.inputs));
    const inputs = isEntry
      ? groupOrEntry.inputs
      : Array.from(groupOrEntry.querySelectorAll('.cr-option-row input[type="checkbox"]'));
    const checked = inputs.filter(input => input.checked).length;
    const toggle = isEntry ? groupOrEntry.toggle : groupOrEntry.querySelector("[data-group-toggle]");
    if (toggle) {
      toggle.checked = inputs.length > 0 && checked === inputs.length;
      toggle.indeterminate = checked > 0 && checked < inputs.length;
    }
    const count = isEntry ? groupOrEntry.count : groupOrEntry.querySelector(".cr-group-count");
    if (count) count.textContent = `${checked} / ${inputs.length}`;
  }

  _refreshResultFooter(root, visibleRows = null) {
    const dom = this._dom(root);
    if (!dom?.resultEl) return;
    const name = root.dataset.select;
    const selectedCount = this.rules.getSelection(name).length;
    const query = normalizeToken(dom.searchInput?.value);
    if (query && visibleRows !== null) {
      dom.resultEl.textContent = game.i18n.format(`${I18N}.configDialog.filteredCount`, {
        shown: visibleRows,
        total: dom.uniqueCount
      });
      return;
    }
    dom.resultEl.textContent = game.i18n.format(`${I18N}.configDialog.selectedCount`, {
      count: selectedCount
    });
  }

  applyFilter(root) {
    if (!root) return;
    const dom = this._dom(root);
    const query = normalizeToken(dom.searchInput?.value);
    if (dom.searchClear) dom.searchClear.hidden = !query;
    const allowedTypes = new Set(this.rules.allowedTypes);
    const showUnavailable = root.classList.contains("show-unavailable");
    let totalVisible = 0;
    for (const groupEntry of dom.groups) {
      const { group, inputs, rows } = groupEntry;
      const groupTypes = parseTokenList(group.dataset.types);
      const typeAvailable = root.dataset.select !== "allowedSubtypes"
        || !allowedTypes.size
        || (!group.hasAttribute("data-saved") && (
          !groupTypes.length || groupTypes.some(type => allowedTypes.has(type))
        ));
      const allowHiddenSelection = showUnavailable && inputs.some(input => input.checked);
      let visibleCount = 0;
      for (const { input, row } of rows) {
        const matchesSearch = !query || row.dataset.search.includes(query);
        row.hidden = !(matchesSearch && (
          typeAvailable || (allowHiddenSelection && input.checked)
        ));
        if (!row.hidden) visibleCount += 1;
      }
      group.hidden = visibleCount === 0;
      group.classList.toggle("is-unavailable", !typeAvailable);
      totalVisible += visibleCount;
      this.refreshGroupState(groupEntry);
    }
    const isEmpty = totalVisible === 0;
    if (dom.emptyEl) dom.emptyEl.hidden = !isEmpty;
    if (dom.optionsEl) dom.optionsEl.hidden = isEmpty;
    this._refreshResultFooter(root, totalVisible);
  }

  clearSearch(root) {
    const dom = this._dom(root);
    if (!dom?.searchInput) return;
    dom.searchInput.value = "";
    this.applyFilter(root);
    dom.searchInput.focus?.();
  }

  repositionOpen(scrollContainer = null) {
    const open = this.element?.querySelector(".cr-multiselect.is-open");
    if (!open) return;
    if (scrollContainer?.getBoundingClientRect) {
      const comboRect = open.querySelector(".cr-combobox")?.getBoundingClientRect?.();
      const boxRect = scrollContainer.getBoundingClientRect();
      if (comboRect && (comboRect.bottom < boxRect.top || comboRect.top > boxRect.bottom)) {
        this.close(open);
        return;
      }
    }
    this.positionPanel(open);
  }

  refreshSubtypeWarning() {
    const values = this.rules.unavailableSubtypeValues();
    const warning = this.element?.querySelector("[data-subtype-warning]");
    if (!warning) return;
    warning.hidden = values.length === 0;
    const text = warning.querySelector("[data-warning-text]");
    if (text) text.textContent = game.i18n.format(
      `${I18N}.configDialog.unavailableSubtypes`,
      { count: values.length }
    );
  }

  handleChange(target) {
    if (target.matches("[data-group-toggle]")) {
      const root = target.closest(".cr-multiselect");
      const group = target.closest(".cr-option-group");
      const name = root?.dataset.select;
      if (!name || !group) return true;
      const values = new Set(this.rules.getSelection(name));
      for (const input of group.querySelectorAll('.cr-option-row input[type="checkbox"]')) {
        const token = normalizeToken(input.value);
        target.checked ? values.add(token) : values.delete(token);
      }
      this.setSelection(name, Array.from(values));
      return true;
    }
    if (!target.matches('.cr-option-row input[type="checkbox"]')) return false;
    const root = target.closest(".cr-multiselect");
    const name = root?.dataset.select;
    if (!name) return true;
    const token = normalizeToken(target.value);
    const values = new Set(this.rules.getSelection(name));
    target.checked ? values.add(token) : values.delete(token);
    this.setSelection(name, Array.from(values));
    return true;
  }

  handleLocalClick(event) {
    const combo = event.target.closest(".cr-combobox");
    if (!combo || event.target.closest("button")) return false;
    const root = combo.closest(".cr-multiselect");
    root.classList.contains("is-open") ? this.close(root) : this.open(root);
    return true;
  }

  handleKeyDown(event) {
    if (event.key === "Escape") {
      const open = this.element?.querySelector(".cr-multiselect.is-open");
      if (!open) return false;
      event.preventDefault();
      event.stopPropagation();
      this.close(open);
      return true;
    }

    const combo = event.target.closest?.(".cr-combobox");
    if (combo && ["Enter", " ", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      const root = combo.closest(".cr-multiselect");
      if (!root.classList.contains("is-open")) this.open(root);
      if (event.key === "ArrowDown") this.focusRow(root, 0);
      return true;
    }

    const rowInput = event.target.matches?.('.cr-option-row input[type="checkbox"]')
      ? event.target
      : null;
    if (!rowInput || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      return false;
    }
    event.preventDefault();
    const root = rowInput.closest(".cr-multiselect");
    const visible = this.visibleRowInputs(root);
    const current = visible.indexOf(rowInput);
    const index = event.key === "Home" ? 0
      : event.key === "End" ? visible.length - 1
        : Math.min(visible.length - 1, Math.max(0, current + (event.key === "ArrowDown" ? 1 : -1)));
    visible[index]?.focus();
    return true;
  }

  showUnavailable() {
    const root = this.root("allowedSubtypes");
    root?.classList.toggle("show-unavailable");
    this.applyFilter(root);
    if (root && !root.classList.contains("is-open")) this.open(root);
  }

  toggle(name) {
    const root = this.root(name);
    if (!root) return;
    root.classList.contains("is-open") ? this.close(root) : this.open(root);
  }

  open(root) {
    this.closeAll(root);
    root.classList.add("is-open");
    const panel = root.querySelector(".cr-select-panel");
    panel.hidden = false;
    try {
      panel.showPopover?.();
    } catch {
      panel.removeAttribute("popover");
    }
    root.querySelector(".cr-combobox")?.setAttribute("aria-expanded", "true");
    this.applyFilter(root);
    this.positionPanel(root);
    requestAnimationFrame(() => root.querySelector("[data-select-search]")?.focus());
  }

  close(root) {
    if (!root) return;
    root.classList.remove("is-open");
    const panel = root.querySelector(".cr-select-panel");
    if (panel) {
      try {
        if (panel.matches(":popover-open")) panel.hidePopover();
      } catch {
        // Without popover support the hidden attribute below closes the panel.
      }
      panel.hidden = true;
      panel.removeAttribute("style");
    }
    root.querySelector(".cr-combobox")?.setAttribute("aria-expanded", "false");
  }

  closeAll(except = null) {
    for (const root of this.element?.querySelectorAll?.(".cr-multiselect.is-open") ?? []) {
      if (root !== except) this.close(root);
    }
  }

  positionPanel(root) {
    const combo = root.querySelector(".cr-combobox");
    const panel = root.querySelector(".cr-select-panel");
    if (!combo || !panel) return;
    const rect = combo.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - 12;
    const above = rect.top - 12;
    const openUp = below < 280 && above > below;
    const available = Math.max(180, Math.min(380, openUp ? above : below));
    Object.assign(panel.style, {
      left: `${rect.left}px`,
      width: `${rect.width}px`,
      maxHeight: `${available}px`,
      top: openUp ? "auto" : `${rect.bottom + 4}px`,
      bottom: openUp ? `${window.innerHeight - rect.top + 4}px` : "auto"
    });
    root.classList.toggle("opens-up", openUp);
  }

  focusRow(root, index) {
    this.visibleRowInputs(root)[index]?.focus();
  }
}
