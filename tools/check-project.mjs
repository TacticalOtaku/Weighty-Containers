import fs from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

async function readJson(relPath) {
  const fullPath = path.join(ROOT, relPath);
  const raw = await fs.readFile(fullPath, "utf8");
  return JSON.parse(raw);
}

function collectLeafKeys(node, prefix = "", out = new Set()) {
  if (!node || typeof node !== "object" || Array.isArray(node)) {
    if (prefix) out.add(prefix);
    return out;
  }
  for (const [key, value] of Object.entries(node)) {
    const next = prefix ? `${prefix}.${key}` : key;
    collectLeafKeys(value, next, out);
  }
  return out;
}

async function listFiles(dir, ext) {
  const results = [];
  const entries = await fs.readdir(path.join(ROOT, dir), { withFileTypes: true });
  for (const entry of entries) {
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...(await listFiles(rel, ext)));
    else if (entry.name.endsWith(ext)) results.push(rel);
  }
  return results;
}

const errors = [];
const [manifest, pkg, en, ru] = await Promise.all([
  readJson("module.json"),
  readJson("package.json"),
  readJson("lang/en.json"),
  readJson("lang/ru.json")
]);

if (manifest.version !== pkg.version) {
  errors.push(`Version mismatch: module.json (${manifest.version}) !== package.json (${pkg.version})`);
}

for (const asset of [
  ...(manifest.esmodules ?? []),
  ...(manifest.styles ?? []),
  ...(manifest.languages ?? []).map(lang => lang.path)
]) {
  try {
    await fs.access(path.join(ROOT, asset));
  } catch {
    errors.push(`Missing manifest asset: ${asset}`);
  }
}

const enKeys = collectLeafKeys(en);
const ruKeys = collectLeafKeys(ru);
for (const key of enKeys) {
  if (!ruKeys.has(key)) errors.push(`Missing in lang/ru.json: ${key}`);
}
for (const key of ruKeys) {
  if (!enKeys.has(key)) errors.push(`Extra key in lang/ru.json: ${key}`);
}

const jsFiles = await listFiles("scripts", ".js");
const hbsFiles = await listFiles("templates", ".hbs");

for (const rel of jsFiles) {
  const source = await fs.readFile(path.join(ROOT, rel), "utf8");
  const dir = path.posix.dirname(rel);
  for (const match of source.matchAll(/from\s+["'](\.[^"']+)["']/g)) {
    const target = path.posix.normalize(path.posix.join(dir, match[1]));
    try {
      await fs.access(path.join(ROOT, target));
    } catch {
      errors.push(`Broken import in ${rel}: ${match[1]}`);
    }
  }
  for (const match of source.matchAll(/(?:\$\{I18N\}|["'`]WC)\.([a-zA-Z0-9_.]+)/g)) {
    const suffix = match[1];
    if (suffix.endsWith(".")) continue;
    const key = `WC.${suffix}`;
    if (!enKeys.has(key) || !ruKeys.has(key)) {
      errors.push(`Missing i18n key referenced in ${rel}: ${key}`);
    }
  }
}

for (const rel of hbsFiles) {
  const source = await fs.readFile(path.join(ROOT, rel), "utf8");
  for (const match of source.matchAll(/localize\s+["']([^"']+)["']/g)) {
    const key = match[1];
    if (!enKeys.has(key) || !ruKeys.has(key)) {
      errors.push(`Missing i18n key referenced in ${rel}: ${key}`);
    }
  }
}

if (errors.length) {
  console.error("Project integrity check failed:\n" + errors.map(e => `  - ${e}`).join("\n"));
  process.exit(1);
}

console.log(`check-project: ${jsFiles.length} scripts, ${hbsFiles.length} templates, ${enKeys.size} locale keys ok.`);
