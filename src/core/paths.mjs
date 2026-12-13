import os from "node:os";
import path from "node:path";

export function resolvePaths(overrides = {}) {
  const home = os.homedir();
  const paths = {
    agyDir: process.env.AGY_RELAY_AGY_DIR || path.join(home, ".gemini", "antigravity"),
    configDir: process.env.AGY_RELAY_CONFIG_DIR || path.join(home, ".gemini", "config"),
    agentsDir: process.env.AGY_RELAY_AGENTS_DIR || path.join(home, ".agents"),
    ...overrides,
  };
  paths.dataDir = overrides.dataDir || process.env.AGY_RELAY_DATA_DIR || path.join(paths.agyDir, "plugin_data", "agy-relay");
  return paths;
}
