import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { stampTheme } from "../scripts/foundry/theme-root.js";

const ROOT = path.resolve(import.meta.dirname, "..");

function parseHexVars(block) {
  const vars = {};
  for (const match of block.matchAll(/(--wc-[\w-]+):\s*(#[0-9a-fA-F]{6})\b/g)) {
    vars[match[1]] = match[2];
  }
  return vars;
}

function relativeLuminance(hex) {
  const rgb = [1, 3, 5].map(offset => {
    const c = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrastRatio(a, b) {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

test("Night and Parchment palette tokens satisfy WCAG AA 4.5:1 text contrast", () => {
  const css = fs.readFileSync(path.join(ROOT, "styles/tokens.css"), "utf8");
  const nightMatch = css.match(/\.wc-app\s*\{([^}]+)\}/);
  const parchmentMatch = css.match(/\.wc-app\[data-theme="parchment"\][^{]*\{([^}]+)\}/);
  assert.ok(nightMatch, "Night theme block must exist");
  assert.ok(parchmentMatch, "Parchment theme block must exist");

  const themes = {
    night: parseHexVars(nightMatch[1]),
    parchment: parseHexVars(parchmentMatch[1])
  };
  const surfaces = ["--wc-canvas-bg", "--wc-surface", "--wc-surface-2", "--wc-elevated"];
  const foregrounds = ["--wc-text", "--wc-text-2", "--wc-muted", "--wc-positive", "--wc-warning", "--wc-danger"];

  for (const [themeName, tokens] of Object.entries(themes)) {
    for (const surface of surfaces) {
      for (const fg of foregrounds) {
        const ratio = contrastRatio(tokens[fg], tokens[surface]);
        assert.ok(
          ratio >= 4.5,
          `${themeName}: ${fg} (${tokens[fg]}) on ${surface} (${tokens[surface]}) is ${ratio.toFixed(2)}:1 (< 4.5:1)`
        );
      }
    }
    const accentRatio = contrastRatio(tokens["--wc-accent-ink"], tokens["--wc-accent"]);
    assert.ok(
      accentRatio >= 4.5,
      `${themeName}: --wc-accent-ink on --wc-accent is ${accentRatio.toFixed(2)}:1 (< 4.5:1)`
    );
  }
});

test("stampTheme synchronizes Night/Parchment scheme and motion cap onto .wc-app roots", () => {
  const prevDoc = globalThis.document;
  const prevMatchMedia = globalThis.matchMedia;
  try {
    const makeClasses = initial => {
      const set = new Set(initial);
      return {
        contains: cls => set.has(cls),
        add: cls => set.add(cls),
        remove: cls => set.delete(cls)
      };
    };

    const bodyClasses = makeClasses(["theme-dark"]);
    globalThis.document = { body: { classList: bodyClasses } };
    globalThis.matchMedia = () => ({ matches: false });

    const el = { classList: makeClasses(["wc-app"]), dataset: {} };
    stampTheme(el);
    assert.equal(el.dataset.theme, "night");
    assert.equal(el.dataset.tooltipClass, "wc-tooltip");
    assert.equal(el.dataset.motion, "full");

    bodyClasses.remove("theme-dark");
    bodyClasses.add("theme-light");
    stampTheme(el);
    assert.equal(el.dataset.theme, "parchment");

    el.classList.add("theme-dark");
    stampTheme(el);
    assert.equal(el.dataset.theme, "night");

    bodyClasses.add("performance-low");
    stampTheme(el);
    assert.equal(el.dataset.motion, "reduced");

    globalThis.matchMedia = () => ({ matches: true });
    stampTheme(el);
    assert.equal(el.dataset.motion, "off");
  } finally {
    globalThis.document = prevDoc;
    globalThis.matchMedia = prevMatchMedia;
  }
});
