import { redactSecretsText, shareableText } from "./redaction.mjs";

export const SELF_PLUGIN_ID = "agy-relay";
export const MAX_IGNORED_SESSIONS = 200;

export const MAX_PROJECT_PREFS = 100;

export function safeProjectKey(key) {
  return typeof key === "string" && key.length > 0 && key.length <= 96 && key.trim() === key &&
    !/[\\/:\p{Cc}]|\.\./u.test(key) && shareableText(key) === key;
}

export function cleanProjectNote(note, tolerant = false) {
  if (typeof note !== "string" || (!tolerant && /\p{Cc}/u.test(note))) {
    throw new TypeError("Expected a note without control characters.");
  }
  const trimmed = note.replace(/\s+/g, " ").trim();
  const cleaned = Array.from(redactSecretsText(shareableText(trimmed)).text);
  if (!tolerant && (Array.from(trimmed).length > 120 || cleaned.length > 120)) {
    throw new TypeError("Project notes may contain at most 120 characters.");
  }
  return cleaned.slice(0, 120).join("").trim();
}

export function setProjectPref(state, { projectKey, pinned, note }) {
  if (!safeProjectKey(projectKey)) throw new TypeError("Invalid project key.");
  if (pinned === undefined && note === undefined) throw new TypeError("Provide pinned or note.");
  if (pinned !== undefined && typeof pinned !== "boolean") throw new TypeError("Expected a boolean pin.");
  if (note !== undefined) note = cleanProjectNote(note);
  state.projectPrefs ??= {};
  if (typeof state.projectPrefs !== "object" || ![Object.prototype, null].includes(Object.getPrototypeOf(state.projectPrefs))) {
    state.projectPrefs = {};
  }
  const prefs = state.projectPrefs;
  const exists = Object.hasOwn(prefs, projectKey);
  const previous = exists ? prefs[projectKey] : null;
  pinned ??= previous?.pinned ?? false;
  note ??= previous?.note ?? "";
  const pref = { pinned, note };
  if (!pinned && !note) {
    delete prefs[projectKey];
  } else {
    if (!exists && Object.keys(prefs).length >= MAX_PROJECT_PREFS) throw new TypeError("Too many project preferences.");
    pref.updatedAt = new Date().toISOString();
    Object.defineProperty(prefs, projectKey, { value: pref, enumerable: true, configurable: true, writable: true });
  }
  return { projectKey, pref, projectPrefs: prefs, presetState: state };
}

export function safeConversationId(id) {
  return typeof id === "string" && id.length <= 128 && id.trim().length > 0 && !/[\\/:\p{Cc}]|[. ]$/u.test(id);
}

export function safeDirectory(name) {
  return typeof name === "string" && /^[A-Za-z0-9._-]+$/.test(name) && !name.startsWith("-") && name !== "." && name !== "..";
}

export function protectSelf(directory, enabled, verb = "disable") {
  if (!enabled && directory?.toLowerCase() === SELF_PLUGIN_ID) {
    throw Object.assign(new Error("AGY Relay cannot " + verb + " itself."), { code: "SELF_PROTECTED" });
  }
}

export function emptyState() {
  return {
    schemaVersion: 1, activePresetId: null, pinnedPlugins: [SELF_PLUGIN_ID], presets: [], lastSnapshot: null,
    trackingEnabled: true, projectPrefs: {}, ignoredSessions: [],
  };
}

export function setTracking(state, enabled) {
  if (typeof enabled !== "boolean") throw new TypeError("enabled must be a boolean.");
  state.trackingEnabled = enabled;
  return { trackingEnabled: enabled, presetState: state };
}

export function setSessionIgnored(state, id, ignored) {
  if (!safeConversationId(id)) throw new TypeError("Invalid conversationId.");
  if (typeof ignored !== "boolean") throw new TypeError("ignored must be a boolean.");
  const sessions = new Set(state.ignoredSessions);
  if (ignored) {
    if (!sessions.has(id) && sessions.size >= MAX_IGNORED_SESSIONS) {
      throw new TypeError("At most " + MAX_IGNORED_SESSIONS + " sessions may be ignored.");
    }
    sessions.add(id);
  } else sessions.delete(id);
  state.ignoredSessions = [...sessions];
  return { conversationId: id, ignored, ignoredSessions: state.ignoredSessions, presetState: state };
}

export function pinEnabled(state, startupAudit) {
  const pins = new Set([SELF_PLUGIN_ID, ...state.pinnedPlugins]);
  const added = [];
  for (const { directory, enabled } of startupAudit.plugins) {
    if (enabled !== true || !safeDirectory(directory) || pins.has(directory)) continue;
    pins.add(directory);
    added.push(directory);
  }
  state.pinnedPlugins = [...pins];
  return { pinnedPlugins: state.pinnedPlugins, added, presetState: state };
}

export function findPreset(state, id) {
  if (typeof id !== "string" || !id.trim()) throw new Error("A preset ID or name is required.");
  const preset = state.presets.find((p) => p.id === id) ??
    state.presets.find((p) => p.name.toLowerCase() === id.toLowerCase());
  if (!preset) throw new Error("Preset not found.");
  return preset;
}

export function normalizeMatchers(value) {
  if (!Array.isArray(value) || value.length > 12) throw new TypeError("Expected at most 12 preset matchers.");
  const matchers = new Set();
  for (const item of value) {
    if (typeof item !== "string" || !item.trim() || Array.from(item.trim()).length > 64 || /\p{Cc}/u.test(item)) {
      throw new TypeError("Preset matchers must contain 1–64 non-control characters.");
    }
    matchers.add(item.trim());
  }
  return [...matchers];
}

const validId = (id) => typeof id === "string" && /^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u.test(id);

export function upsert(state, { id, name, icon = "⚡", plugins = [], matchers }) {
  name = typeof name === "string" ? name.trim() : "";
  if (!name || Array.from(name).length > 48 || /\p{Cc}/u.test(name)) {
    throw new TypeError("Preset names must contain 1–48 characters.");
  }
  if (!Array.isArray(plugins) || !plugins.every(safeDirectory)) throw new TypeError("Invalid plugin list.");
  if (id === undefined) {
    const slug = shareableText(name).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "preset";
    id = slug;
    for (let n = 2; state.presets.some((p) => p.id === id); n++) id = slug + "-" + n;
  }
  if (!validId(id)) throw new TypeError("Invalid preset ID.");
  icon = typeof icon === "string" ? Array.from(icon.replace(/[\p{Cc}<>]/gu, "").trim()).slice(0, 8).join("") : "";
  const index = state.presets.findIndex((p) => p.id === id);
  matchers = normalizeMatchers(matchers === undefined ? state.presets[index]?.matchers ?? [] : matchers);
  const preset = { id, name, icon: icon || "⚡", plugins: [...new Set(plugins)], matchers, updatedAt: new Date().toISOString() };
  if (index < 0) state.presets.push(preset);
  else state.presets[index] = preset;
  return { preset, presetState: state };
}

const bundleFormat = "agy-relay-presets";

export function exportPresetBundle(state) {
  const pinnedPlugins = [...new Set([SELF_PLUGIN_ID, ...state.pinnedPlugins.filter(safeDirectory)])];
  const presets = state.presets.map(({ id, name, icon, plugins, matchers = [] }) => {
    if (!validId(id)) throw new TypeError("Invalid preset ID.");
    return {
      id, name: Array.from(shareableText(name)).slice(0, 48).join(""),
      icon: typeof icon === "string" && shareableText(icon) === icon ? icon : "⚡",
      plugins: [...new Set(plugins.filter(safeDirectory))],
      matchers: normalizeMatchers(matchers).filter((item) => shareableText(item) === item),
    };
  });
  return { format: bundleFormat, schemaVersion: 1, exportedAt: new Date().toISOString(), pinnedPlugins, presets };
}

function hasOnlyFields(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).every((key) => keys.includes(key));
}

export function importPresetBundle(state, bundle, { mode = "merge" } = {}) {
  if (mode !== "merge" || !hasOnlyFields(bundle, ["format", "schemaVersion", "exportedAt", "pinnedPlugins", "presets"]) ||
      (bundle.format !== undefined && bundle.format !== bundleFormat) || bundle.schemaVersion !== 1 ||
      (bundle.exportedAt !== undefined && (typeof bundle.exportedAt !== "string" || !Number.isFinite(Date.parse(bundle.exportedAt)))) ||
      !Array.isArray(bundle.presets)) throw new TypeError("Invalid preset bundle or import mode.");
  const { pinnedPlugins = [] } = bundle;
  if (!Array.isArray(pinnedPlugins) || !pinnedPlugins.every(safeDirectory)) throw new TypeError("Invalid pinned plugins.");

  // Stage every change so an invalid later record cannot partially mutate the caller's state.
  const next = { ...state, presets: [...state.presets] };
  const seen = new Set();
  let importedCount = 0, updatedCount = 0, skippedCount = 0;
  for (const item of bundle.presets) {
    if (!hasOnlyFields(item, ["id", "name", "icon", "plugins", "matchers"]) || !validId(item.id) ||
        !Array.isArray(item.plugins) || typeof item.name !== "string" || /\p{Cc}/u.test(item.name) ||
        (item.icon !== undefined && (typeof item.icon !== "string" || !item.icon.trim() ||
          Array.from(item.icon.trim()).length > 8 || /[\p{Cc}<>]/u.test(item.icon)))) {
      throw new TypeError("Invalid preset in bundle.");
    }
    const duplicate = seen.has(item.id);
    const before = next.presets.length;
    upsert(duplicate ? emptyState() : next, item);
    if (duplicate) skippedCount++;
    else if (next.presets.length === before) updatedCount++;
    else importedCount++;
    seen.add(item.id);
  }
  state.presets = next.presets;
  state.pinnedPlugins = [...new Set([SELF_PLUGIN_ID, ...state.pinnedPlugins, ...pinnedPlugins])];
  return { importedCount, updatedCount, skippedCount, presetState: state };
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
