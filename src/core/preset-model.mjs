export const SELF_PLUGIN_ID = "agy-relay";

export function safeDirectory(name) {
  return typeof name === "string" && /^[A-Za-z0-9._-]+$/.test(name) && !name.startsWith("-") && name !== "." && name !== "..";
}

export function protectSelf(directory, enabled, verb = "disable") {
  if (!enabled && directory?.toLowerCase() === SELF_PLUGIN_ID) {
    throw Object.assign(new Error("AGY Relay cannot " + verb + " itself."), { code: "SELF_PROTECTED" });
  }
}

export function emptyState() {
  return { schemaVersion: 1, activePresetId: null, pinnedPlugins: [SELF_PLUGIN_ID], presets: [], lastSnapshot: null };
}

export function findPreset(state, id) {
  if (typeof id !== "string" || !id.trim()) throw new Error("A preset ID or name is required.");
  const preset = state.presets.find((p) => p.id === id) ??
    state.presets.find((p) => p.name.toLowerCase() === id.toLowerCase());
  if (!preset) throw new Error("Preset not found.");
  return preset;
}

export function upsert(state, { id, name, icon = "⚡", plugins = [] }) {
  name = typeof name === "string" ? name.trim() : "";
  if (!name || Array.from(name).length > 48 || /[\x00-\x1f]/.test(name)) {
    throw new Error("Preset names must contain 1–48 characters.");
  }
  if (!Array.isArray(plugins) || !plugins.every(safeDirectory)) throw new Error("Invalid plugin list.");
  if (id === undefined) {
    const slug = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "preset";
    id = slug;
    for (let n = 2; state.presets.some((p) => p.id === id); n++) id = slug + "-" + n;
  }
  if (typeof id !== "string" || !/^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u.test(id)) throw new Error("Invalid preset ID.");
  icon = typeof icon === "string" ? Array.from(icon.replace(/[\x00-\x1f<>]/g, "").trim()).slice(0, 8).join("") : "";
  const preset = { id, name, icon: icon || "⚡", plugins: [...new Set(plugins)], updatedAt: new Date().toISOString() };
  const index = state.presets.findIndex((p) => p.id === id);
  if (index < 0) state.presets.push(preset);
  else state.presets[index] = preset;
  return { preset, presetState: state };
}

export function removePreset(state, key) {
  const { id } = findPreset(state, key);
  state.presets = state.presets.filter((p) => p.id !== id);
  if (state.activePresetId === id) state.activePresetId = null;
  return { deleted: true, id, presetState: state };
}

export function setPin(state, directory, pinned) {
  if (typeof pinned !== "boolean" || !safeDirectory(directory)) throw new Error("Invalid pin.");
  protectSelf(directory, pinned, "unpin");
  const pins = new Set(state.pinnedPlugins);
  if (pinned) pins.add(directory);
  else pins.delete(directory);
  state.pinnedPlugins = [...pins];
  return { directory, pinned, presetState: state };
}

// Compute both transitions against the current inventory, ignoring uninstalled plugins.
export function planChange(state, audit, id, undo) {
  if (undo && !state.lastSnapshot) throw new Error("No preset change to undo.");
  const preset = undo ? null : findPreset(state, id);
  const target = new Set(undo ? state.lastSnapshot.enabledPlugins : [...preset.plugins, ...state.pinnedPlugins]);
  target.add(SELF_PLUGIN_ID);
  const enabled = [], disabled = [], before = [];
  for (const { directory, enabled: on } of audit.plugins) {
    if (on) before.push(directory);
    if (target.has(directory) !== on) (on ? disabled : enabled).push(directory);
  }
  const snapshot = undo ? null : {
    savedAt: new Date().toISOString(), presetId: preset.id, presetName: preset.name, enabledPlugins: before,
  };
  return { preset, snapshot, enabled, disabled, beforeBudgetPct: audit.budget.budgetPct };
}

export function finishChange(state, change, startupAudit) {
  const { preset, snapshot, enabled, disabled, beforeBudgetPct } = change;
  const details = preset ? { preset } : { restored: state.lastSnapshot };
  state.activePresetId = preset?.id ?? null;
  state.lastSnapshot = snapshot;
  return {
    ok: true, ...details, enabled, disabled, beforeBudgetPct, afterBudgetPct: startupAudit.budget.budgetPct,
    startupAudit, presetState: state,
  };
}
