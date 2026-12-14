import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { shareableText } from "./redaction.mjs";
import { rankPresets } from "./workspace-model.mjs";

const markers = {
  harmonyos: /^(oh-package\.json5|build-profile\.json5|hvigorfile\.ts|AppScope)$/i,
  video: /^remotion\.config\.(ts|mjs|js)$/i,
  creative: /^(.+\.blend|workflow_api\.json|comfyui)$/i,
  design: /^((figma|tailwind)\.config\..+|stitch\.json)$/i,
  web: /^(next|vite|nuxt|astro)\.config\..+$/i,
  python: /^(pyproject\.toml|requirements\.txt)$/i,
  node: /^package\.json$/i,
};

const drive = /^[a-z]:[\\/]/i;

export function parseWorkspacePath(uriOrPath) {
  if (typeof uriOrPath !== "string" || !uriOrPath.trim() || /\p{Cc}/u.test(uriOrPath)) return null;
  let value = uriOrPath;
  if (/^file:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      if (url.hostname || url.search || url.hash || /%5c/i.test(url.pathname)) return null;
      // Older Node releases require a drive letter for fileURLToPath on Windows.
      url.pathname = url.pathname.replace(/^\/([a-z])%3a\//i, "/$1:/");
      if (process.platform === "win32" && !/^\/[a-z]:\//i.test(url.pathname)) {
        url.pathname = "/C:" + url.pathname;
        value = fileURLToPath(url).slice(2).replaceAll("\\", "/");
      } else {
        value = fileURLToPath(url);
        if (/^\/[a-z]:\//i.test(value)) value = value.slice(1);
      }
    } catch {
      return null;
    }
  }
  if (!value || /\p{Cc}/u.test(value) || /^[\\/]{2}/.test(value)) return null;
  if (drive.test(value)) return path.win32.normalize(value);
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return null;
  return value.startsWith("/") ? path.posix.normalize(value) : path.resolve(value);
}

export function workspaceBasename(paths) {
  for (const input of paths ?? []) {
    const root = parseWorkspacePath(input);
    if (!root) continue;
    const label = path.win32.basename(root);
    if (label && label !== "." && label !== "..") return shareableText(label);
  }
  return "";
}

export function detectWorkspaceSignals(workspacePaths = []) {
  const roots = new Set(), names = new Set();
  for (const input of workspacePaths) {
    const root = parseWorkspacePath(input);
    if (!root || roots.has(root) || (process.platform !== "win32" && drive.test(root))) continue;
    try {
      for (const name of readdirSync(root)) names.add(name);
      roots.add(root);
      if (roots.size === 4) break;
    } catch {
      // A previously opened workspace may be offline or no longer accessible.
    }
  }
  const entries = [...names].sort();
  const signals = Object.keys(markers).filter((tag) => entries.some((entry) => markers[tag].test(entry)));
  return { workspaceLabel: workspaceBasename(roots), entries, signals };
}

export function recommendPreset({ workspacePaths = [], presetState, startupAudit } = {}) {
  return rankPresets(detectWorkspaceSignals(workspacePaths), presetState, startupAudit);
}
