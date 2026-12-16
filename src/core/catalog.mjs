import { readFileSync } from "node:fs";
import { buildPresetFromTemplate, resolveCatalog, validateCatalog } from "./catalog-model.mjs";
import { loadPresetState, saveAndApplyPreset, savePreset } from "./presets.mjs";
import { auditStartup } from "./startup-diet.mjs";

export function loadCatalog({ catalogPath = new URL("../../presets/catalog.json", import.meta.url) } = {}) {
  return validateCatalog(JSON.parse(readFileSync(catalogPath, "utf8")));
}

export function getCatalogView({ paths, catalogPath } = {}) {
  return resolveCatalog(loadCatalog({ catalogPath }), auditStartup({ paths }), loadPresetState({ paths }));
}

export async function installCatalogPreset({ templateId, id, name, lang = "en", apply = false, paths, catalogPath, runner } = {}) {
  const catalog = loadCatalog({ catalogPath });
  const startupAudit = auditStartup({ paths });
  const view = resolveCatalog(catalog, startupAudit, loadPresetState({ paths }));
  const template = view.templates.find((item) => item.id === templateId);
  const preset = buildPresetFromTemplate(template, { id, name, lang });
  const result = apply === true
    ? await saveAndApplyPreset({ paths, ...preset, runner })
    : { ok: true, ...savePreset({ paths, ...preset }), startupAudit };
  return {
    ...result, templateId, matchedPlugins: template.matchedPlugins, missingPlugins: template.missingPlugins,
    catalog: getCatalogView({ paths, catalogPath }),
  };
}
