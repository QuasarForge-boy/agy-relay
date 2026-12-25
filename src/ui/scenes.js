import { SELF_PLUGIN_ID } from "../core/preset-model.mjs";
import { badge, count, escape, fixed, icon, sceneGlyph } from "./elements.js";

const sceneName = (p, lang) => lang === "zh" && p.nameZh ? p.nameZh : p.name;
const checked = (on) => on ? "checked" : "";
const disabled = (on) => on ? "disabled" : "";
const catOrder = ["core", "dev", "office", "creative", "browser", "other"];
const catKey = { core: "catCore", dev: "catDev", office: "catOffice", creative: "catCreative", browser: "catBrowser", other: "catOther" };

export function recBanner(state, t) {
  const rec = state.workspaceRec;
  if (!rec?.recommendedPresetId || rec.alreadyActive || state.dismissedRec === rec.recommendedPresetId) return "";
  const preset = state.presetState?.presets?.find((p) => p.id === rec.recommendedPresetId);
  if (!preset) return "";
  const name = escape(sceneName(preset, state.lang));
  const signals = rec.signals?.length ? ` · ${rec.signals.slice(0, 3).map(escape).join(", ")}` : "";
  return `<div class="rec-banner aurora-edge" role="status">
    <div class="rec-copy">${icon("spark")}<span>${t.recPrefix} <code>${escape(rec.workspaceLabel || "workspace")}</code>${signals} · ${t.recSuggest} <strong>${name}</strong></span></div>
    <div class="rec-actions">
      <button type="button" class="button primary" data-apply="${escape(preset.id)}">${t.recSwitch}</button>
      <button type="button" class="button icon-button" id="dismiss-rec" title="${t.recIgnored}" aria-label="${t.recIgnored}">${icon("close")}</button>
    </div>
  </div>`;
}

function builder(draft, plugins, pins, t) {
  const choices = ["🎬", "⚡", "🎨", "📱", "🛠️", "📚"];
  const matchStr = Array.isArray(draft.matchers) ? draft.matchers.join(", ") : (draft.matchers ?? "");
  return `<form id="preset-form" class="card builder">
    <div class="fields">
      <label class="field">${t.presetIcon}<input id="preset-icon" name="icon" value="${escape(draft.icon)}" maxlength="8"></label>
      <label class="field">${t.presetName}<input id="preset-name" name="name" placeholder="${t.nameHint}" required maxlength="48" value="${escape(draft.name)}"></label>
    </div>
    <div class="emoji-list">${choices.map((emoji) => `<button type="button" data-emoji="${emoji}" aria-pressed="${draft.icon === emoji}">${emoji}</button>`).join("")}</div>
    <label class="field matcher-field">${t.presetMatchers}<input id="preset-matchers" name="matchers" placeholder="${t.matchersHint}" value="${escape(matchStr)}"></label>
    <div class="choices">${plugins.map(({ directory, displayName }) => {
      const pinned = pins.includes(directory);
      return `<label><input type="checkbox" value="${escape(directory)}" name="plugin" ${checked(pinned || draft.plugins.includes(directory))} ${disabled(pinned)}>
        ${escape(displayName)} ${pinned ? badge(t.always) : ""}</label>`;
    }).join("")}</div>
    <div class="actions"><button class="button primary" id="save-preset" type="submit">${icon("check")}${t.savePreset}</button>
      <button class="button" type="button" id="cancel-preset">${t.cancel}</button></div>
  </form>`;
}

function importBox(state, t) {
  return `<div id="import-box" class="card builder import-box">
    <div class="block-title compact-head"><h3>${t.importTitle}</h3>
      <label class="button file-btn">${icon("upload")}<span>${t.importFile}</span><input type="file" id="import-file" accept=".json,application/json" hidden></label>
    </div>
    <p class="hint">${t.importHint}</p>
    <textarea id="import-text" rows="5" spellcheck="false" placeholder='{"format":"agy-relay-presets","schemaVersion":1,"presets":[...]}'>${escape(state.importDraft || "")}</textarea>
    <div class="actions">
      <button type="button" class="button primary" id="run-import">${icon("check")}${t.importApply}</button>
      <button type="button" class="button" id="cancel-import">${t.cancel}</button>
    </div>
  </div>`;
}

function catalogBox(state, t) {
  const items = state.catalog?.templates ?? [];
  const zh = state.lang === "zh";
  const cards = items.map((tpl) => {
    const id = escape(tpl.id);
    const title = escape(zh && tpl.nameZh ? tpl.nameZh : tpl.name);
    const desc = escape(zh && tpl.descriptionZh ? tpl.descriptionZh : tpl.description);
    const matchText = tpl.matchMode === "minimal"
      ? `${t.catalogMinimal} · ≈0 ${t.tokens}`
      : `${tpl.matchedPlugins.length} ${t.catalogMatched}${tpl.matchMode === "category" ? ` (${t.catalogCatMatch})` : ""} · ≈${count(tpl.estimatedTokens)} ${t.tokens}`;
    const missing = tpl.missingPlugins.length
      ? `<div class="tpl-miss">${t.catalogMissing}: ${tpl.missingPlugins.slice(0, 3).map(escape).join(", ")}${tpl.missingPlugins.length > 3 ? "…" : ""}</div>` : "";
    return `<article class="card tpl-card${tpl.alreadyInstalled ? " installed" : ""}">
      <div class="tpl-head"><span class="glyph-box">${sceneGlyph(tpl.icon, tpl.id)}</span><h4>${title}</h4><code>${escape(tpl.author)}</code></div>
      <p class="tpl-desc">${desc}</p>
      <div class="tpl-meta">${badge(matchText, tpl.matchedPlugins.length || tpl.matchMode === "minimal" ? "gold" : "neutral")}</div>
      ${missing}
      <div class="actions">
        ${tpl.alreadyInstalled
          ? `${badge(`✓ ${t.catalogAdded}`, "silver")}<button type="button" class="button sm" data-catalog-add="${id}">${t.catalogSync}</button><button type="button" class="button sm apply" data-catalog-apply="${id}">${t.apply}</button>`
          : `<button type="button" class="button sm" data-catalog-add="${id}">+ ${t.catalogAdd}</button><button type="button" class="button sm apply" data-catalog-apply="${id}">${t.catalogApply}</button>`}
      </div>
    </article>`;
  }).join("");
  return `<section id="catalog-box" class="card builder catalog-box">
    <div class="block-title compact-head">
      <div class="rec-copy">${icon("spark")}<h3>${t.catalogTitle}</h3>${badge(`${items.length}`, "gold")}</div>
      <button type="button" class="button icon-button" id="close-catalog" title="${t.cancel}" aria-label="${t.cancel}">${icon("close")}</button>
    </div>
    <p class="hint">${t.catalogHint}</p>
    <div class="catalog-grid">${cards}</div>
    <p class="tpl-foot">${icon("relay")}<span>${t.catalogFooter}</span></p>
  </section>`;
}

function pluginCard(p, pins, pending, expanded, showAllDesc, t) {
  const dir = escape(p.directory);
  const locked = p.directory === SELF_PLUGIN_ID;
  const pinned = pins.includes(p.directory);
  const pinTitle = locked ? t.lock : pinned ? t.unpin : p.enabled ? t.pin : t.enablePin;
  const name = escape(p.displayName);
  const hasDesc = Boolean(p.description && p.description !== p.directory);
  const open = showAllDesc || expanded.has(p.directory);
  const tip = hasDesc ? `${p.directory} — ${p.description}` : p.directory;
  return `<article class="card plugin${open ? " expanded" : ""}${p.enabled ? " is-on" : ""}">
    <div class="plugin-top">
      <div class="plugin-head" data-expand="${dir}" title="${escape(tip)}">
        <i class="cat-dot${p.enabled ? " on" : ""}" aria-hidden="true"></i>
        <h3>${name}</h3>
      </div>
      <div class="plugin-ctrls">
        <button type="button" class="info-btn" data-expand="${dir}" aria-expanded="${open}" title="${t.expandDesc}" aria-label="${t.expandDesc} · ${name}">${icon("info")}</button>
        <button type="button" class="pin" data-pin="${dir}" aria-pressed="${pinned}" title="${pinTitle}" aria-label="${pinTitle} · ${name}"
          ${disabled(locked)}>${icon(locked ? "shield" : "pin")}</button>
        <button type="button" class="switch" role="switch" aria-checked="${p.enabled}" aria-label="${name}" data-toggle="${dir}"
          title="${pinned ? t.always : dir}" aria-busy="${pending === p.directory}" ${disabled(locked || (pinned && p.enabled))}></button>
      </div>
    </div>
    <div class="footprint">${badge(`≈${count(p.estimatedTokens)} ${t.tokens}`, p.enabled ? "gold" : "neutral")}
      <span>${p.skillCount} ${t.skills} · ${p.mcpCount} MCP · ${p.subagentCount} ${t.agents}</span></div>
    ${open ? `<div class="plugin-detail">${hasDesc ? `<p>${escape(p.description)}</p>` : ""}<code>${dir}</code></div>` : ""}
  </article>`;
}

export function scenesView(state, t) {
  const { presetState, startupAudit: { plugins }, draftPreset, pending, feedback, lang } = state;
  const { presets, pinnedPlugins: pins, lastSnapshot, activePresetId } = presetState;
  const cards = presets.map((preset) => {
    const id = escape(preset.id);
    const name = escape(sceneName(preset, lang));
    const active = preset.id === activePresetId && plugins.every((p) =>
      p.enabled === (pins.includes(p.directory) || preset.plugins.includes(p.directory)));
    const confirming = state.confirmDelete === preset.id;
    const mCount = preset.matchers?.length || 0;
    const targetSet = new Set([...preset.plugins, ...pins, SELF_PLUGIN_ID]);
    const willOn = plugins.filter((p) => !p.enabled && targetSet.has(p.directory)).length;
    const willOff = plugins.filter((p) => p.enabled && !targetSet.has(p.directory)).length;
    const previewTip = `+${willOn} / −${willOff} · ${t.applyTip}`;
    return `<article class="card scene${active ? " selected aurora-edge" : ""}">
      <div class="scene-title"><span class="glyph-box">${sceneGlyph(preset.icon, preset.id)}</span><h3>${name}</h3>${active ? badge(t.active, "gold") : ""}</div>
      <p>${preset.plugins.length} ${preset.plugins.length === 1 && lang === "en" ? "plugin" : t.plugins}${mCount ? ` · ${mCount} ${mCount === 1 ? t.matcherCount : t.matchersCount}` : ""}</p>
      <div class="actions">${confirming ?
        `<button type="button" class="button danger" data-delete="${id}">${t.confirm}</button><button type="button" class="button" id="cancel-delete">${t.cancel}</button>` :
        `<button type="button" class="button apply" data-apply="${id}" title="${escape(previewTip)}">${t.apply}</button>
        ${state.analysis ? `<button type="button" class="button icon-button relay-go" data-relay-apply="${id}" title="${t.relaySwitchTip}" aria-label="${t.relaySwitch} · ${name}">${icon("relay")}</button>` : ""}
        <button type="button" class="button icon-button" data-edit="${id}" title="${t.edit}" aria-label="${t.edit} · ${name}">${icon("edit")}</button>
        <button type="button" class="button icon-button" data-remove="${id}" title="${t.remove}" aria-label="${t.remove} · ${name}">${icon("trash")}</button>`}</div>
    </article>`;
  }).join("");
  const snapPreset = lastSnapshot && presets.find((p) => p.id === lastSnapshot.presetId);
  const snapTitle = snapPreset ? sceneName(snapPreset, lang) : lastSnapshot?.presetName;
  const strip = lastSnapshot ? `<div class="feedback" role="status">
    <span>${escape(snapTitle)}${feedback ?
      ` · +${feedback.enabled.length} ${t.enabled} · −${feedback.disabled.length} ${t.off} · ${t.budgetShort} ${fixed(feedback.beforeBudgetPct)}% → ${fixed(feedback.afterBudgetPct)}%` : ""}</span>
    <button class="button" id="undo-preset" type="button">↶ ${t.undo}</button></div>` : "";

  const filter = state.pluginFilter ?? "all";
  const query = (state.pluginQuery ?? "").trim().toLowerCase();
  const grouped = state.pluginGrouped ?? true;
  const showAllDesc = state.pluginShowDesc ?? false;
  const expanded = state.expandedPlugins instanceof Set ? state.expandedPlugins : new Set(state.expandedPlugins ?? []);

  const enabledCount = plugins.filter((p) => p.enabled).length;
  const offCount = plugins.length - enabledCount;
  const mcpCount = plugins.filter((p) => p.mcpCount > 0).length;
  const catCounts = new Map();
  for (const p of plugins) {
    const c = p.category || "other";
    catCounts.set(c, (catCounts.get(c) ?? 0) + 1);
  }
  const presentCats = catOrder.filter((c) => catCounts.has(c));

  const filtered = plugins.filter((p) => {
    if (filter === "enabled" && !p.enabled) return false;
    if (filter === "disabled" && p.enabled) return false;
    if (filter === "mcp" && !p.mcpCount) return false;
    if (filter.startsWith("cat:") && (p.category || "other") !== filter.slice(4)) return false;
    if (query) {
      const hay = `${p.displayName} ${p.directory} ${p.description || ""}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  const chip = (key, label, num, tone = "") => `<button type="button" class="chip${tone ? " " + tone : ""}" data-pfilter="${key}" aria-pressed="${filter === key}">${label}<em>${num}</em></button>`;
  const toolbar = `<div class="plugin-toolbar">
    <div class="plugin-search-row">
      <label class="search-wrap">${icon("search")}<input type="search" id="plugin-search" placeholder="${t.searchPlugins}" value="${escape(state.pluginQuery || "")}" aria-label="${t.searchPlugins}"></label>
      <div class="toolbar-toggles">
        <button type="button" class="button sm" id="toggle-group" aria-pressed="${grouped}" title="${grouped ? t.groupView : t.flatView}">${icon("layers")}<span>${grouped ? t.groupView : t.flatView}</span></button>
        <button type="button" class="button sm" id="toggle-desc" aria-pressed="${showAllDesc}">${icon("info")}<span>${showAllDesc ? t.hideDesc : t.showDesc}</span></button>
      </div>
    </div>
    <div class="chip-bar" role="group">
      ${chip("all", t.filterAll, plugins.length)}
      ${chip("enabled", t.filterOn, enabledCount)}
      ${chip("disabled", t.filterOff, offCount)}
      ${mcpCount ? chip("mcp", t.filterMcp, mcpCount) : ""}
      ${presentCats.length > 1 ? '<span class="chip-sep" aria-hidden="true"></span>' : ""}
      ${presentCats.length > 1 ? presentCats.map((c) => chip(`cat:${c}`, t[catKey[c]], catCounts.get(c))).join("") : ""}
    </div>
  </div>`;

  const useGroups = grouped && filter === "all" && !query && presentCats.length > 1;
  let pluginList;
  if (!filtered.length) {
    pluginList = `<p class="empty">${t.noMatchPlugins}</p>`;
  } else if (useGroups) {
    pluginList = presentCats.map((cat) => {
      const items = filtered.filter((p) => (p.category || "other") === cat);
      if (!items.length) return "";
      const onInGroup = items.filter((p) => p.enabled).length;
      return `<div class="plugin-group">
        <div class="group-head"><i class="cat-dot${onInGroup ? " on" : ""}"></i><h3>${t[catKey[cat]]}</h3><span>${onInGroup}/${items.length}</span></div>
        <div class="plugin-grid">${items.map((p) => pluginCard(p, pins, pending, expanded, showAllDesc, t)).join("")}</div>
      </div>`;
    }).join("");
  } else {
    pluginList = `<div class="plugin-grid">${filtered.map((p) => pluginCard(p, pins, pending, expanded, showAllDesc, t)).join("")}</div>`;
  }

  const catalogOpen = state.catalogOpen ?? (!presets.length && Boolean(state.catalog?.templates?.length));
  const catalogCount = state.catalog?.templates?.length || 0;
  const needSlim = state.startupAudit.budget.budgetPct >= 60 && !presets.some((p) => p.id === "minimal-coding");
  const slimNudge = needSlim ? `<div class="rec-banner slim-nudge" role="status">
    <div class="rec-copy">${icon("diet")}<span>${t.quickMinimalHint}</span></div>
    <button type="button" class="button sm primary" data-catalog-add="minimal-coding">${icon("bolt")}<span>${t.quickMinimal}</span></button>
  </div>` : "";
  return `<fieldset id="scenes" ${disabled(pending || state.loading)} aria-busy="${!!pending}">
    ${recBanner(state, t)}
    ${slimNudge}
    <div class="block-title">
      <h2>${t.scenes}</h2>
      <div class="title-actions">
        ${catalogCount ? `<button type="button" id="toggle-catalog" class="button sm tpl-toggle" aria-pressed="${catalogOpen}">${icon("spark")}<span>${t.templates}</span><em>${catalogCount}</em></button>` : ""}
        <button type="button" id="export-presets" class="button sm" title="${t.exportJson}">${icon("download")}<span>${t.exportJson}</span></button>
        <button type="button" id="import-presets" class="button sm" aria-pressed="${!!state.importOpen}" title="${t.importJson}">${icon("upload")}<span>${t.importJson}</span></button>
        <button type="button" id="new-preset" class="button primary">+ ${t.newPreset}</button>
      </div>
    </div>
    <p class="hint">${t.scenesHelp}</p>
    ${catalogOpen && catalogCount ? catalogBox(state, t) : ""}
    ${draftPreset ? builder(draftPreset, plugins, pins, t) : ""}
    ${state.importOpen ? importBox(state, t) : ""}
    ${cards ? `<div class="scene-grid">${cards}</div>` : draftPreset || state.importOpen || catalogOpen ? "" : `<p class="empty">${t.emptyScenes}</p>`}
    ${strip}
    <div class="block-title">
      <h2>${t.installed}</h2>
      <div class="title-actions">
        <button type="button" id="pin-enabled" class="button sm" title="${t.pinHelp}">${icon("pin")}<span>${t.pinEnabled}</span></button>
        ${badge(`${enabledCount} / ${plugins.length} ${t.enabled}`, "silver")}
      </div>
    </div>
    <p class="hint">${t.pinHelp}</p>
    ${toolbar}
    ${pluginList}
    ${pending ? `<div class="pending" role="status">${t.working}</div>` : ""}
  </fieldset>`;
}

export function presetDraft(state, id) {
  const preset = state.presetState.presets.find((p) => p.id === id);
  return preset ? { id, name: sceneName(preset, state.lang), icon: preset.icon, plugins: [...preset.plugins], matchers: [...(preset.matchers ?? [])] } :
    { name: "", icon: "⚡", plugins: state.startupAudit.plugins.filter((p) =>
      p.enabled && !state.presetState.pinnedPlugins.includes(p.directory)).map((p) => p.directory), matchers: [] };
}
