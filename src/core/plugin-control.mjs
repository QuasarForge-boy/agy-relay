import { execFile } from "node:child_process";
import { existsSync, lstatSync, realpathSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { resolvePaths } from "./paths.mjs";
import { protectSelf, safeDirectory } from "./preset-model.mjs";
import { loadPresetState } from "./preset-store.mjs";
import { auditStartup } from "./startup-diet.mjs";

export { SELF_PLUGIN_ID } from "./preset-model.mjs";

const run = promisify(execFile);
let pluginQueue = Promise.resolve();

export function withPluginLock(task) {
  const result = pluginQueue.then(() => task());
  // Keep the queue ready for the next caller while returning failures to this one.
  pluginQueue = result.then(() => {}, () => {});
  return result;
}

export function assertValidPluginDir(directory, { configDir }) {
  if (!safeDirectory(directory) || (process.platform === "win32" && directory.endsWith("."))) {
    throw new Error("Invalid plugin directory.");
  }
  const root = path.join(configDir, "plugins");
  const folder = path.join(root, directory);
  // Only address actual entries visible to the startup scanner, never aliases or junctions.
  if (!lstatSync(folder, { throwIfNoEntry: false })?.isDirectory() ||
      realpathSync(folder) !== path.join(realpathSync(root), directory)) {
    throw new Error("Plugin directory not found or unsafe.");
  }
  return folder;
}

async function officialRunner(directory, enabled, { agyDir }) {
  const args = ["plugin", enabled ? "enable" : "disable", directory];
  if (process.platform !== "win32") return run("agy", args, { timeout: 15000 });
  const local = path.resolve(agyDir, "bin", "agy.cmd");
  const bin = existsSync(local) ? local : "agy";
  if (/["\r\n]/.test(bin)) throw new Error("Unsafe CLI path.");
  // /s strips the outer quotes. Preserve a quoted executable even for installations
  // under a directory with spaces. Expand the path once, with delayed expansion off.
  if (/[\s&|<>^%!()]/.test(bin)) {
    return run("cmd.exe", ["/d", "/v:off", "/s", "/c", '""%RELAY_AGY_BIN%"', "plugin", args[1], directory + '"'], {
      windowsVerbatimArguments: true, windowsHide: true, timeout: 15000, env: { ...process.env, RELAY_AGY_BIN: bin },
    });
  }
  return run("cmd.exe", ["/d", "/s", "/c", bin, ...args], { timeout: 15000, windowsHide: true });
}

export async function runAgyPluginToggle(directory, enabled, { paths, runner = officialRunner } = {}) {
  paths = resolvePaths(paths);
  if (typeof enabled !== "boolean") throw new TypeError("enabled must be a boolean.");
  assertValidPluginDir(directory, paths);
  protectSelf(directory, enabled);
  const fallbackCommand = "agy plugin " + (enabled ? "enable " : "disable ") + directory;
  try {
    const result = await runner(directory, enabled, paths);
    if (result?.ok === false) return { fallbackCommand, ...result };
    return { ok: true, directory, enabled };
  } catch (error) {
    const missing = error.code === "ENOENT" || error.code === 9009 ||
      (process.platform === "win32" && error.code === 1 && /not recognized|不是内部或外部命令/i.test(error.stderr));
    return {
      ok: false, code: missing ? "AGY_CLI_NOT_FOUND" : "AGY_CLI_FAILED", fallbackCommand,
      message: missing ? "Antigravity CLI not found. Install agy or add it to PATH." : "Antigravity could not change this plugin.",
    };
  }
}

export async function togglePlugin(directory, enabled, { paths, runner } = {}) {
  return withPluginLock(async () => {
    if (enabled === false && typeof directory === "string") {
      protectSelf(directory, enabled);
      if (loadPresetState({ paths }).pinnedPlugins.includes(directory)) {
        throw Object.assign(new Error("Unpin this plugin before disabling it."), { code: "PINNED" });
      }
    }
    const result = await runAgyPluginToggle(directory, enabled, { paths, runner });
    return result.ok ? { ...result, startupAudit: auditStartup({ paths }) } : result;
  });
}
