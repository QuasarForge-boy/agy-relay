import { shareableText, redactSecretsText } from "./redaction.mjs";
import { safeProjectKey } from "./preset-model.mjs";
import { rankPresets } from "./workspace-model.mjs";

const priority = { read: 1, created: 2, edited: 3 };
const actions = new Map();
for (const [action, names] of Object.entries({
  edited: ["edit_file", "replace_file_content", "multi_replace_file_content", "apply_patch", "patch_file", "edit"],
  created: ["write_file", "write_to_file", "create_file"],
  read: ["read_file", "view_file", "view_file_outline", "view_code_item", "open_file"],
})) for (const name of names) actions.set(name, action);

const keys = ["path", "Path", "file_path", "filePath", "TargetFile", "target_file", "AbsolutePath", "absolute_path"];
const drive = /^[a-z]:(?:\/|$)/i;
const normalize = (value) => value.replaceAll("\\", "/").replace(/\/+/g, "/").replace(/\/$/, "");
const fold = (value) => drive.test(value) ? value.toLowerCase() : value;

function filePath(args, roots) {
  for (const key of keys) {
    const value = args?.[key];
    if (typeof value !== "string") continue;
    const path = normalize(value.split(/[?#]/, 1)[0].trim());
    if (!path || /^(?:https?|file):/i.test(path) || /%2f|%5c/i.test(path)) continue;
    const root = roots.find((prefix) => fold(path).startsWith(fold(prefix) + "/"));
    // A workspace can itself be /home or C:/Users. Never keep the username as a relative segment.
    const home = /^(?:[a-z]:)?\/(?:users|home)\/[^/]+(?:\/|$)/i.exec(path);
    const start = root === undefined ? 0 : root.length + 1;
    const relative = path.slice(Math.max(start, home?.[0].length ?? 0));
    let parts = relative.split("/").filter((part) => part && part !== ".");
    if (!parts.length || parts.includes("..")) continue;
    const external = root === undefined && (drive.test(path) || path.startsWith("/") || path.startsWith("~/"));
    if (external) parts = parts.filter((part) => !/^(?:[a-z]:|~)$/i.test(part)).slice(-3);
    if (!parts.length) continue;
    return (external ? "…/" : "") + redactSecretsText(parts.map(shareableText).join("/")).text;
  }
}

function iso(value) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : "";
}

export function extractRecentFilesFromSteps(steps, {
  conversationId, sessionTitle = "", workspaceLabel = "", workspacePaths = [], limit = 20,
} = {}) {
  const roots = workspacePaths.filter(Boolean).map(normalize).sort((a, b) => b.length - a.length);
  const files = [];
  for (const step of steps) {
    for (const call of step.toolCalls ?? []) {
      if (typeof call?.name !== "string") continue;
      const action = actions.get(call.name.toLowerCase());
      if (!action) continue;
      const displayPath = filePath(call.args, roots);
      if (!displayPath) continue;
      files.push({
        name: displayPath.split("/").at(-1), displayPath, action, touches: 1,
        lastTouchedAt: iso(step.createdAt ?? step.timestampMs ?? step.timestamp),
        conversationId, sessionTitle: shareableText(sessionTitle), workspaceLabel: shareableText(workspaceLabel),
      });
    }
  }
  return mergeRecentFiles([files], { limit });
}

export function mergeRecentFiles(fileLists, { limit = 20 } = {}) {
  const files = new Map();
  for (const list of fileLists) for (const file of list) {
    const key = (file.workspaceLabel || "") + "::" + file.displayPath.toLowerCase();
    const prior = files.get(key);
    if (!prior) files.set(key, { ...file });
    else {
      const newest = file.lastTouchedAt > prior.lastTouchedAt ? file : prior;
      files.set(key, {
        ...newest, touches: prior.touches + file.touches,
        action: priority[file.action] > priority[prior.action] ? file.action : prior.action,
      });
    }
  }
  return [...files.values()].sort((a, b) =>
    b.lastTouchedAt.localeCompare(a.lastTouchedAt) || b.touches - a.touches).slice(0, limit);
}

function projectHash(key) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function assignProjectKeys(groups) {
  const used = new Set(), repeated = new Set();
  for (const group of groups.values()) {
    group.label = shareableText(group.latest.workspaceLabel.trim());
    const slug = group.label.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "") || "project";
    const base = slug.slice(0, 96).replace(/[\uD800-\uDBFF]$/, "");
    group.base = safeProjectKey(base) ? base : "project";
    if (used.has(group.base)) repeated.add(group.base);
    used.add(group.base);
  }
  // Reserve literal slugs first, then resolve even hash collisions in stable order.
  for (const key of [...groups.keys()].sort()) {
    const group = groups.get(key);
    group.projectKey = group.base;
    if (!repeated.has(group.base) && group.label !== "[REDACTED]") continue;
    const stem = group.base.slice(0, 87).replace(/[\uD800-\uDBFF]$/, "");
    const prefix = safeProjectKey(stem + "-00000000") ? stem : "project";
    let attempt = 0;
    do {
      group.projectKey = prefix + "-" + projectHash(attempt ? key + ":" + attempt : key);
      attempt++;
    } while (used.has(group.projectKey));
    used.add(group.projectKey);
  }
}

export function buildRecentProjects(sessionContexts, { presetState, startupAudit, limit = 8 } = {}) {
  const groups = new Map();
  for (const context of sessionContexts) {
    const label = context.workspaceLabel?.trim();
    if (!label) continue;
    const key = fold(normalize(context.workspaceKey?.trim() || label.toLowerCase()));
    const group = groups.get(key) ?? { entries: new Set(), signals: new Set(), sessionCount: 0 };
    for (const entry of context.entries ?? []) group.entries.add(entry);
    for (const signal of context.signals ?? []) group.signals.add(shareableText(signal));
    group.sessionCount++;
    const time = iso(context.modifiedAt);
    if (!group.latest || time > group.lastActiveAt) {
      group.latest = context;
      group.lastActiveAt = time;
    }
    groups.set(key, group);
  }
  assignProjectKeys(groups);
  return [...groups.values()].map(({ latest, sessionCount, lastActiveAt, entries, signals, label, projectKey }) => {
    const pref = presetState?.projectPrefs?.[projectKey];
    const workspace = { workspaceLabel: label, entries: [...entries], signals: [...signals].sort() };
    const { recommendedPresetId, recommendedPresetName, alreadyActive, confidence } =
      rankPresets(workspace, presetState, startupAudit);
    return {
      projectKey, pinned: Boolean(pref?.pinned), note: typeof pref?.note === "string" ? pref.note : "",
      id: latest.conversationId, label, signals: workspace.signals, sessionCount, lastActiveAt,
      latestSessionId: latest.conversationId, latestSessionTitle: shareableText(latest.title ?? ""),
      recommendedPresetId, recommendedPresetName, alreadyActive, confidence,
    };
  }).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.lastActiveAt.localeCompare(a.lastActiveAt) ||
    b.sessionCount - a.sessionCount || a.label.localeCompare(b.label)).slice(0, limit);
}
