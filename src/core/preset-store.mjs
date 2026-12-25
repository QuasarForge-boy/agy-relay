import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { resolvePaths } from "./paths.mjs";
import {
  cleanProjectNote, MAX_PROJECT_PREFS, safeProjectKey, emptyState, MAX_IGNORED_SESSIONS, normalizeMatchers, safeConversationId, safeDirectory, SELF_PLUGIN_ID,
} from "./preset-model.mjs";

const directoryList = (value) => Array.isArray(value) && value.every(safeDirectory);

export function loadPresetState({ paths } = {}) {
  const file = path.join(resolvePaths(paths).dataDir, "presets.json");
  let state;
  try {
    state = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT" || error instanceof SyntaxError) return emptyState();
    throw error;
  }
  if (state?.schemaVersion !== 1 || !Array.isArray(state.presets)) return emptyState();
  const presets = state.presets.filter((preset) =>
    typeof preset?.id === "string" && preset.id && typeof preset.name === "string" &&
    preset.name.trim() && directoryList(preset.plugins));
  for (const preset of presets) {
    try {
      preset.matchers = normalizeMatchers(preset.matchers ?? []);
    } catch {
      preset.matchers = [];
    }
  }
  const entries = [];
  if (state.projectPrefs && typeof state.projectPrefs === "object" && !Array.isArray(state.projectPrefs)) {
    for (const [key, value] of Object.entries(state.projectPrefs)) {
      if (!safeProjectKey(key) || !value || typeof value !== "object" || Array.isArray(value)) continue;
      const pinned = Boolean(value.pinned);
      const note = typeof value.note === "string" ? cleanProjectNote(value.note, true) : "";
      if (!pinned && !note) continue;
      const pref = { pinned, note };
      if (typeof value.updatedAt === "string" && Number.isFinite(Date.parse(value.updatedAt))) {
        pref.updatedAt = new Date(value.updatedAt).toISOString();
      }
      entries.push([key, pref]);
      if (entries.length === MAX_PROJECT_PREFS) break;
    }
  }
  const pins = Array.isArray(state.pinnedPlugins) ? state.pinnedPlugins.filter(safeDirectory) : [];
  const ignored = Array.isArray(state.ignoredSessions) ? state.ignoredSessions.filter(safeConversationId) : [];
  return {
    schemaVersion: 1, presets, projectPrefs: Object.fromEntries(entries), pinnedPlugins: [...new Set([SELF_PLUGIN_ID, ...pins])],
    trackingEnabled: state.trackingEnabled !== false,
    ignoredSessions: [...new Set(ignored)].slice(0, MAX_IGNORED_SESSIONS),
    activePresetId: presets.some((p) => p.id === state.activePresetId) ? state.activePresetId : null,
    lastSnapshot: directoryList(state.lastSnapshot?.enabledPlugins) ? state.lastSnapshot : null,
  };
}

export function persist(paths, result) {
  const { dataDir } = resolvePaths(paths);
  mkdirSync(dataDir, { recursive: true });
  const temp = path.join(dataDir, randomUUID() + ".tmp");
  try {
    writeFileSync(temp, JSON.stringify(result.presetState, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    renameSync(temp, path.join(dataDir, "presets.json"));
  } finally {
    rmSync(temp, { force: true });
  }
  return result;
}
