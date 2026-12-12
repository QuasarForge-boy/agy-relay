import os from "node:os";
import path from "node:path";

export function resolvePaths(overrides = {}) {
  const home = os.homedir();
  return {
    agyDir: process.env.AGY_RELAY_AGY_DIR || path.join(home, ".gemini", "antigravity"),
    configDir: process.env.AGY_RELAY_CONFIG_DIR || path.join(home, ".gemini", "config"),
    agentsDir: process.env.AGY_RELAY_AGENTS_DIR || path.join(home, ".agents"),
    ...overrides,
  };
}
