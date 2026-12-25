import { resolvePaths } from "./paths.mjs";
import { assertValidPluginDir, runAgyPluginToggle, withPluginLock } from "./plugin-control.mjs";
import {
  exportPresetBundle, finishChange, importPresetBundle, pinEnabled, planChange, removePreset, setPin, setProjectPref,
  setSessionIgnored, setTracking, upsert,
} from "./preset-model.mjs";
import { loadPresetState, persist } from "./preset-store.mjs";
import { auditStartup } from "./startup-diet.mjs";

export { loadPresetState };

export function setSessionTracking({ paths, enabled }) {
  return persist(paths, setTracking(loadPresetState({ paths }), enabled));
}

export function toggleIgnoredSession({ paths, conversationId, ignored }) {
  return persist(paths, setSessionIgnored(loadPresetState({ paths }), conversationId, ignored));
}

export function pinEnabledPlugins({ paths } = {}) {
  return persist(paths, pinEnabled(loadPresetState({ paths }), auditStartup({ paths })));
}

export function updateProjectPref({ paths, projectKey, pinned, note }) {
  return persist(paths, setProjectPref(loadPresetState({ paths }), { projectKey, pinned, note }));
}

export function exportPresets({ paths } = {}) {
  return exportPresetBundle(loadPresetState({ paths }));
}

export function importPresets({ paths, bundle, mode = "merge" } = {}) {
  return persist(paths, importPresetBundle(loadPresetState({ paths }), bundle, { mode }));
}

export function savePreset({ paths, ...options }) {
  return persist(paths, upsert(loadPresetState({ paths }), options));
}

export function deletePreset({ paths, id }) {
  return persist(paths, removePreset(loadPresetState({ paths }), id));
}

export function togglePinnedPlugin({ paths, directory, pinned }) {
  const result = setPin(loadPresetState({ paths }), directory, pinned);
  if (pinned) assertValidPluginDir(directory, resolvePaths(paths));
  return persist(paths, result);
}

async function transition({ paths, id, runner }, undo) {
  paths = resolvePaths(paths);
  const state = loadPresetState({ paths });
  const change = planChange(state, auditStartup({ paths }), id, undo);
  const actions = [...change.enabled, ...change.disabled];
  for (const directory of actions) assertValidPluginDir(directory, paths);

  // Save a recovery point before the first mutation. A partial failure can still be undone.
  if (!undo && actions.length) {
    persist(paths, { presetState: { ...state, lastSnapshot: change.snapshot, activePresetId: null } });
  }
  for (const [index, directory] of actions.entries()) {
    const result = await runAgyPluginToggle(directory, index < change.enabled.length, { paths, runner });
    if (!result.ok) {
      const latest = loadPresetState({ paths });
      if (!undo && index === 0) {
        // Restore only the recovery fields. Preferences may have changed during the CLI call.
        latest.lastSnapshot = state.lastSnapshot;
        latest.activePresetId = state.activePresetId;
        persist(paths, { presetState: latest });
      }
      return { ...result, startupAudit: auditStartup({ paths }), presetState: latest };
    }
  }
  const latest = loadPresetState({ paths });
  if (undo) latest.lastSnapshot = state.lastSnapshot;
  return persist(paths, finishChange(latest, change, auditStartup({ paths })));
}

export const applyPreset = (options) => withPluginLock(() => transition(options, false));
export const undoLastPreset = (options = {}) => withPluginLock(() => transition(options, true));

// Queue the catalog save with its transition so repeated installs cannot overwrite a pending preset.
export function saveAndApplyPreset({ paths, runner, ...options }) {
  return withPluginLock(() => {
    const { preset } = savePreset({ paths, ...options });
    return transition({ paths, id: preset.id, runner }, false);
  });
}
