import { SELF_PLUGIN_ID } from "../core/preset-model.mjs";
import { badge, count, escape, fixed, icon } from "./elements.js";

const sceneName = (p, lang) => lang === "zh" && p.nameZh ? p.nameZh : p.name;
const checked = (on) => on ? "checked" : "";
const disabled = (on) => on ? "disabled" : "";

function builder(draft, plugins, pins, t) {
  const choices = ["🎬", "⚡", "🎨", "📱", "🛠️", "📚"];
  return `<form id="preset-form" class="card builder">
    <div class="fields">
      <label class="field">${t.presetIcon}<input id="preset-icon" name="icon" value="${escape(draft.icon)}" maxlength="8"></label>
      <label class="field">${t.presetName}<input id="preset-name" name="name" placeholder="${t.nameHint}" required maxlength="48" value="${escape(draft.name)}"></label>
    </div>
    <div class="emoji-list">${choices.map((emoji) => `<button type="button" data-emoji="${emoji}" aria-pressed="${draft.icon === emoji}">${emoji}</button>`).join("")}</div>
    <div class="choices">${plugins.map(({ directory, displayName }) => {
      const pinned = pins.includes(directory);
      return `<label><input type="checkbox" value="${escape(directory)}" name="plugin" ${checked(pinned || draft.plugins.includes(directory))} ${disabled(pinned)}>
        ${escape(displayName)} ${pinned ? badge(t.always) : ""}</label>`;
    }).join("")}</div>
    <div class="actions"><button class="button primary" id="save-preset" type="submit">${icon("check")}${t.savePreset}</button>
      <button class="button" type="button" id="cancel-preset">${t.cancel}</button></div>
  </form>`;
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
    return `<article class="card scene${active ? " selected" : ""}">
      <div class="scene-title"><span>${escape(preset.icon)}</span><h3>${name}</h3>${active ? badge(t.active, "green") : ""}</div>
      <p>${preset.plugins.length} ${preset.plugins.length === 1 && lang === "en" ? "plugin" : t.plugins}</p>
      <div class="actions">${confirming ?
        `<button type="button" class="button danger" data-delete="${id}">${t.confirm}</button><button type="button" class="button" id="cancel-delete">${t.cancel}</button>` :
        `<button type="button" class="button apply" data-apply="${id}">${t.apply}</button>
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
  return `<fieldset id="scenes" ${disabled(pending || state.loading)} aria-busy="${!!pending}">
    <div class="block-title"><h2>${t.scenes}</h2><button type="button" id="new-preset" class="button primary">+ ${t.newPreset}</button></div>
    <p class="hint">${t.scenesHelp}</p>
    ${draftPreset ? builder(draftPreset, plugins, pins, t) : ""}
    ${cards ? `<div class="scene-grid">${cards}</div>` : draftPreset ? "" : `<p class="empty">${t.emptyScenes}</p>`}
    ${strip}
    <div class="block-title"><h2>${t.installed}</h2>${badge(`${plugins.filter((p) => p.enabled).length} / ${plugins.length} ${t.enabled}`, "green")}</div>
    <p class="hint">${t.pinHelp}</p>
    <div class="plugin-grid">${plugins.map((p) => {
      const dir = escape(p.directory);
      const locked = p.directory === SELF_PLUGIN_ID;
      const pinned = pins.includes(p.directory);
      const pinTitle = locked ? t.lock : pinned ? t.unpin : p.enabled ? t.pin : t.enablePin;
      const name = escape(p.displayName);
      return `<article class="card plugin">
        <div class="plugin-copy"><h3 title="${dir}">${name}</h3>
          <p>${escape(p.description || p.directory)}</p>
          <div class="footprint">${badge(`≈${count(p.estimatedTokens)} ${t.tokens}`, p.enabled ? "gold" : "neutral")}
            ${p.skillCount} ${t.skills} · ${p.mcpCount} MCP · ${p.subagentCount} ${t.agents}</div>
        </div>
        <button type="button" class="pin" data-pin="${dir}" aria-pressed="${pinned}" title="${pinTitle}" aria-label="${pinTitle} · ${name}"
          ${disabled(locked)}>${icon(locked ? "shield" : "pin")}</button>
        <button type="button" class="switch" role="switch" aria-checked="${p.enabled}" aria-label="${name}" data-toggle="${dir}"
          title="${pinned ? t.always : dir}" aria-busy="${pending === p.directory}" ${disabled(locked || (pinned && p.enabled))}></button>
      </article>`;
    }).join("")}</div>
    ${pending ? `<div class="pending" role="status">${t.working}</div>` : ""}
  </fieldset><div class="block-title"><h2>${t.diagnostics}</h2></div>`;
}

export function presetDraft(state, id) {
  const preset = state.presetState.presets.find((p) => p.id === id);
  return preset ? { id, name: sceneName(preset, state.lang), icon: preset.icon, plugins: [...preset.plugins] } :
    { name: "", icon: "⚡", plugins: state.startupAudit.plugins.filter((p) =>
      p.enabled && !state.presetState.pinnedPlugins.includes(p.directory)).map((p) => p.directory) };
}
