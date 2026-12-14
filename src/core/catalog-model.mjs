import { normalizeMatchers, safeDirectory, SELF_PLUGIN_ID } from "./preset-model.mjs";
import { shareableText } from "./redaction.mjs";

const categories = new Set(["core", "dev", "office", "creative", "browser", "other"]);
const templateFields = ["id", "name", "nameZh", "description", "descriptionZh", "icon", "author",
  "tags", "plugins", "categories", "matchers", "workflowHint"];

function checkFields(value, allowed, label) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some((key) => !allowed.includes(key))) {
    throw new TypeError("Invalid or unexpected fields in " + label + ".");
  }
}

function checkText(value, field, limit) {
  if (typeof value !== "string" || !value.trim() || Array.from(value).length > limit || /\p{Cc}/u.test(value)) {
    throw new TypeError(field + " must contain 1–" + limit + " non-control characters.");
  }
  if (shareableText(value) !== value) throw new TypeError(field + " contains a local path or secret.");
}

export function validateCatalog(catalog) {
  checkFields(catalog, ["schemaVersion", "updatedAt", "templates"], "catalog");
  if (catalog.schemaVersion !== 1) throw new TypeError("Expected catalog schemaVersion 1.");
  const { updatedAt, templates } = catalog;
  if (typeof updatedAt !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(updatedAt) ||
      !Number.isFinite(Date.parse(updatedAt)) || new Date(updatedAt).toISOString().slice(0, 10) !== updatedAt) {
    throw new TypeError("Expected a valid catalog updatedAt date (YYYY-MM-DD).");
  }
  if (!Array.isArray(templates) || !templates.length) throw new TypeError("Expected a non-empty templates array.");
  const ids = new Set();
  for (const [index, template] of templates.entries()) {
    const label = "templates[" + index + "]";
    checkFields(template, templateFields, label);
    const { id, author, tags, plugins, matchers, workflowHint } = template;
    if (typeof id !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || shareableText(id) !== id) {
      throw new TypeError(label + " requires a valid slug ID.");
    }
    if (ids.has(id)) throw new TypeError("Duplicate template ID in " + label + ".");
    ids.add(id);
    checkText(template.name, label + ".name", 48);
    checkText(template.description, label + ".description", 160);
    if (template.nameZh !== undefined) checkText(template.nameZh, label + ".nameZh", 48);
    if (template.descriptionZh !== undefined) checkText(template.descriptionZh, label + ".descriptionZh", 160);
    checkText(template.icon, label + ".icon", 8);
    if (/[<>]/.test(template.icon)) throw new TypeError("Invalid icon in " + label + ".");
    if (typeof author !== "string" || !/^@[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(author) ||
        shareableText(author) !== author) throw new TypeError("Invalid author handle in " + label + ".");
    if (!Array.isArray(tags)) throw new TypeError("Expected tags array in " + label + ".");
    for (const tag of tags) checkText(tag, label + ".tags", 64);
    if (!Array.isArray(plugins) || !plugins.every((dir) => safeDirectory(dir) && shareableText(dir) === dir) ||
        new Set(plugins).size !== plugins.length) throw new TypeError("Invalid or duplicate plugin directory in " + label + ".");
    if (!Array.isArray(template.categories) || !template.categories.every((item) => categories.has(item))) {
      throw new TypeError("Invalid categories in " + label + ".");
    }
    normalizeMatchers(matchers);
    for (const matcher of matchers) checkText(matcher, label + ".matchers", 64);
    if (!["switch_and_relay", "diet_minimal"].includes(workflowHint)) {
      throw new TypeError("Invalid workflowHint in " + label + ".");
    }
  }
  return catalog;
}

export function resolveCatalog({ schemaVersion, updatedAt, templates }, startupAudit, presetState) {
  const installed = new Map();
  for (const plugin of startupAudit.plugins) {
    const { directory } = plugin;
    if (safeDirectory(directory) && directory.toLowerCase() !== SELF_PLUGIN_ID) installed.set(directory, plugin);
  }
  const saved = new Set(presetState.presets.map((preset) => preset.id));
  const resolved = templates.map((template) => {
    const matchedPlugins = template.plugins.filter((dir) => installed.has(dir));
    const missingPlugins = template.plugins.filter((dir) => !installed.has(dir));
    let matchMode = "exact";
    if (!matchedPlugins.length && template.categories.length) {
      matchMode = "category";
      for (const [dir, plugin] of installed) {
        if (template.categories.includes(plugin.category)) matchedPlugins.push(dir);
      }
    }
    if (!matchedPlugins.length && template.id === "minimal-coding") matchMode = "minimal";
    // Count the template's own footprint. Applying a preset adds the user's pins separately.
    const estimatedTokens = matchedPlugins.reduce((sum, dir) => sum + (installed.get(dir).estimatedTokens ?? 0), 0);
    return { ...template, matchedPlugins, missingPlugins, matchMode, estimatedTokens, alreadyInstalled: saved.has(template.id) };
  });
  return { schemaVersion, updatedAt, templates: resolved };
}

export function buildPresetFromTemplate(template, { id, name, lang = "en" } = {}) {
  if (!template) throw new TypeError("Catalog template not found.");
  return {
    id: id ?? template.id,
    name: name ?? (lang === "zh" ? template.nameZh ?? template.name : template.name),
    icon: template.icon,
    plugins: [...template.matchedPlugins],
    matchers: [...template.matchers],
  };
}
