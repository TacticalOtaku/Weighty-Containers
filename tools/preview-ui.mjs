// Visual fixture using the real templates, module CSS and installed Foundry CSS.
// Usage: node tools/preview-ui.mjs <Foundry resources/app> <runtime node_modules>
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { launchChromium } from "./launch-browser.mjs";

const require = createRequire(import.meta.url);
const [foundry, packages] = process.argv.slice(2);
if (!foundry || !packages) throw new Error("Pass Foundry resources/app and runtime node_modules paths.");
const Handlebars = require(path.join(foundry, "node_modules/handlebars"));
const { chromium } = require(path.join(packages, "playwright"));
const root = path.resolve(import.meta.dirname, "..");
const output = path.join(root, "docs/preview");
await fs.mkdir(output, { recursive: true });

const translations = JSON.parse(await fs.readFile(path.join(root, "lang/ru.json"), "utf8"));
const resolveKey = key => String(key).split(".").reduce((acc, part) => acc?.[part], translations);
const localize = key => {
  const value = resolveKey(key);
  return typeof value === "string" ? value : key;
};
const format = (key, data = {}) => localize(key).replace(/\{(\w+)\}/g, (_m, k) => data[k] ?? "");
globalThis.game = { i18n: { localize, format } };
globalThis.foundry = { utils: {} };
Handlebars.registerHelper("localize", localize);

const { renderRuleMultiselect } = await import("../scripts/ui/container-rules-multiselect.js");
const { listRulePresets } = await import("../scripts/core/rules.js");
const select = name => renderRuleMultiselect({
  name,
  idPrefix: "preview-rules",
  selectedValues: [],
  placeholder: "Без ограничений",
  groups: [{
    key: "items",
    label: "Предметы",
    options: [
      { value: "weapon", label: "Оружие" },
      { value: "equipment", label: "Снаряжение" },
      { value: "consumable", label: "Расходники" },
      { value: "loot", label: "Добыча" }
    ]
  }]
});

const context = {
  idPrefix: "preview-rules",
  containerName: "Походная сумка следопыта",
  capacityBadge: "12 / 30 фнт",
  capacityOver: false,
  reductionPct: 50,
  reductionSteps: [0, 25, 50, 75, 100].map(value => ({ value, label: `${value}%`, active: value === 50 })),
  previewBefore: "24",
  previewAfter: "12",
  previewUnit: "фнт",
  previewIsActual: true,
  modeAll: true,
  tabs: {
    presets: { id: "presets", group: "rules", cssClass: "active", label: "WC.presets.label", icon: "fa-solid fa-wand-magic-sparkles", active: true },
    restrictions: { id: "restrictions", group: "rules", cssClass: "", label: "WC.configDialog.sections.restrictions", icon: "fa-solid fa-shield-halved", active: false, badge: "restrictions" },
    properties: { id: "properties", group: "rules", cssClass: "", label: "WC.configDialog.sections.properties", icon: "fa-solid fa-sliders", active: false, badge: "properties" }
  },
  presets: listRulePresets().map(p => ({
    ...p,
    label: localize(p.label),
    summary: p.config.reductionPct !== undefined ? `${p.config.reductionPct}%` : "Consumable · Ammunition"
  })),
  allowedTypesSelect: select("allowedTypes"),
  allowedSubtypesSelect: select("allowedSubtypes"),
  requiredPropertiesSelect: select("requiredProperties"),
  forbiddenPropertiesSelect: select("forbiddenProperties")
};

const render = async file => Handlebars.compile(await fs.readFile(path.join(root, file), "utf8"))(context);
const cssUrl = file => pathToFileURL(file).href;
const html = `<!doctype html><html lang="ru"><meta charset="utf-8"><title>Weighty Containers — visual fixture</title>
<link rel="stylesheet" href="${cssUrl(path.join(foundry, "public/css/foundry2.css"))}">
<link rel="stylesheet" href="${cssUrl(path.join(foundry, "public/fonts/fontawesome/css/all.min.css"))}">
<link rel="stylesheet" href="${cssUrl(path.join(root, "styles/tokens.css"))}">
<link rel="stylesheet" href="${cssUrl(path.join(root, "styles/frame.css"))}">
<link rel="stylesheet" href="${cssUrl(path.join(root, "styles/container-rules.css"))}">
<style>body{margin:0;background:#77736d;display:grid;place-items:center;height:100vh} .application.container-rules{position:relative;inset:auto;width:880px;height:720px} .window-content{flex:1;min-height:0;display:flex;flex-direction:column}</style>
<body class="theme-dark"><form class="application wc-app container-rules cr-ready" data-theme="night">
<header class="window-header"><i class="fa-solid fa-box-open"></i><h1 class="window-title">Правила контейнера</h1><button type="button" class="header-control" aria-label="Закрыть">×</button></header>
<div class="window-content">${await render("templates/container-rules.hbs")}${await render("templates/container-rules-footer.hbs")}</div></form>
<script>
const root = document.querySelector(".container-rules");
root.style.setProperty("--cr-range-progress", "50%");
document.querySelectorAll("[data-selection]").forEach(el => {
  el.innerHTML = '<span class="cr-placeholder">Без ограничений</span>';
});
document.querySelectorAll(".cr-select-clear").forEach(el => { el.hidden = true; });
document.querySelector("[data-rule-summary]").innerHTML = "<p>Вес содержимого снижен на 50%.</p><p>Ограничений по типам и свойствам нет.</p>";
document.querySelectorAll("[data-action=selectTab]").forEach(button => {
  button.onclick = () => {
    const tab = button.dataset.tab;
    document.querySelectorAll(".cr-pane").forEach(p => p.classList.toggle("active", p.dataset.tab === tab));
    document.querySelectorAll(".cr-tab").forEach(t => {
      const active = t.dataset.tab === tab;
      t.classList.toggle("active", active);
      t.setAttribute("aria-selected", String(active));
    });
  };
});
</script></html>`;

const file = path.join(output, "index.html");
await fs.writeFile(file, html);
const browser = await launchChromium(chromium);
try {
  const page = await browser.newPage({ viewport: { width: 1080, height: 880 } });
  await page.goto(pathToFileURL(file).href);
  await page.waitForTimeout(1200);
  const results = [];
  for (const theme of ["light", "dark"]) {
    await page.evaluate(next => {
      document.body.className = `theme-${next}`;
      document.querySelector("form.application").dataset.theme = next === "light" ? "parchment" : "night";
    }, theme);
    for (const width of [880, 400]) {
      await page.locator("form.application").evaluate((el, w) => { el.style.width = `${w}px`; }, width);
      for (const tab of ["presets", "restrictions", "properties"]) {
        await page.locator(`[data-action=selectTab][data-tab=${tab}]`).click();
        await page.locator(".window-title").click();
        await page.waitForTimeout(300);
        const geometry = await page.evaluate(() => {
          const form = document.querySelector("form.application");
          const pane = document.querySelector(".cr-panes");
          const rawKeyTab = Array.from(document.querySelectorAll(".cr-tab")).some(el => el.textContent.includes("WC."));
          return {
            scheme: getComputedStyle(form).colorScheme,
            overflow: form.scrollWidth > form.clientWidth + 1,
            rawKeyTab,
            paneHeight: pane.clientHeight,
            footerVisible: document.querySelector(".cr-footer").getBoundingClientRect().bottom <= form.getBoundingClientRect().bottom + 1
          };
        });
        results.push({ theme, width, tab, ...geometry });
        if (geometry.overflow || geometry.rawKeyTab || !geometry.footerVisible || geometry.paneHeight < 80) {
          throw new Error(JSON.stringify(results.at(-1)));
        }
        if (tab === "presets") {
          const presetCheck = await page.locator(".cr-preset").evaluateAll(elements => ({
            clipped: elements.some(el => el.scrollHeight > el.clientHeight + 1),
            centered: elements.some(el => {
              const icon = el.querySelector(".cr-preset-icon");
              const inset = icon ? icon.getBoundingClientRect().left - el.getBoundingClientRect().left : 0;
              return getComputedStyle(el).justifyContent === "center" || inset > 20;
            }),
            activeTabOutline: getComputedStyle(document.querySelector(".cr-tab.active")).outlineStyle !== "none"
          }));
          if (presetCheck.clipped || presetCheck.centered || presetCheck.activeTabOutline) {
            throw new Error(`Preset layout failure: ${JSON.stringify(presetCheck)}`);
          }
        }
        await page.locator("form.application").screenshot({ path: path.join(output, `${theme}-${width}-${tab}.png`) });
      }
    }
  }
  await page.locator("[data-action=selectTab][data-tab=restrictions]").click();
  await page.evaluate(() => {
    const combo = document.querySelector('[data-select="allowedTypes"] .cr-combobox');
    const panel = document.querySelector('[data-select="allowedTypes"] .cr-select-panel');
    const rect = combo.getBoundingClientRect();
    const maxHeight = Math.max(180, Math.min(340, window.innerHeight - rect.bottom - 12));
    panel.hidden = false;
    Object.assign(panel.style, {
      left: `${rect.left}px`,
      width: `${rect.width}px`,
      top: `${rect.bottom + 4}px`,
      maxHeight: `${maxHeight}px`
    });
    panel.showPopover();
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(output, "popover.png") });
  await page.evaluate(() => {
    const panel = document.querySelector(".cr-select-panel");
    panel.hidePopover();
    panel.hidden = true;
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const duration = await page.locator(".cr-hero").evaluate(el => getComputedStyle(el).transitionDuration);
  if (duration.split(",").some(t => parseFloat(t) > 0.001)) throw new Error("Reduced motion failed");
  await fs.writeFile(path.join(output, "checks.json"), JSON.stringify({ results, reducedMotion: "passed" }, null, 2));
  console.log(JSON.stringify({ checks: results.length, reducedMotion: "passed", output }));
} finally {
  await browser.close();
}
