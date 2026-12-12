import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { buildHandoff } from "./handoff-format.mjs";
import { loadSession } from "./sessions.mjs";

export { redactSecretsText } from "./redaction.mjs";

const run = promisify(execFile);

function workspaceDirectory(uris) {
  for (const uri of uris) {
    try {
      if (uri.startsWith("file:")) {
        const url = new URL(uri);
        if (!url.hostname) return fileURLToPath(url);
      }
      if (path.isAbsolute(uri) && !/^[/\\]{2}/.test(uri)) return uri;
    } catch {
      // Only usable local workspace paths can supply a Git snapshot.
    }
  }
  return null;
}

function recordedWorkingDirectory(steps) {
  for (let index = steps.length - 1; index >= 0; index -= 1) {
    for (const call of steps[index].toolCalls) {
      let { args } = call;
      if (typeof args === "string") {
        try {
          args = JSON.parse(args);
        } catch {
          continue;
        }
      }
      const directory = args?.cwd ?? args?.workdir ?? args?.Cwd;
      if (typeof directory === "string" && path.isAbsolute(directory) && !/^[/\\]{2}/.test(directory)) {
        return directory;
      }
    }
  }
  return null;
}

async function gitSnapshot(cwd) {
  if (!cwd) return null;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  const options = {
    cwd,
    timeout: 2500,
    maxBuffer: 128 * 1024,
    windowsHide: true,
    env: { ...env, GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", GIT_TERMINAL_PROMPT: "0" },
  };
  const commands = [
    ["branch", "--show-current"],
    ["status", "--short"],
    ["diff", "--stat", "--no-ext-diff", "--no-textconv"],
  ];
  try {
    const results = await Promise.all(commands.map(
      (args) => run("git", ["-c", "core.fsmonitor=false", ...args], options),
    ));
    return results.map(({ stdout }, index) => {
      const command = commands[index].slice(0, 2).join(" ");
      return ["git " + command, stdout.trimEnd()].filter(Boolean).join("\n");
    }).join("\n\n");
  } catch {
    return null;
  }
}

export async function generateHandoff(conversationId, {
  paths,
  maxChars = 14000,
  includeGit = true,
  redactSecrets = true,
  lang = "en",
} = {}) {
  const { session, steps, titleRedactionCount } = await loadSession(conversationId, { paths });
  const workspace = paths?.workspaceDir ?? workspaceDirectory(session.workspaceUris) ?? recordedWorkingDirectory(steps);
  const git = includeGit ? await gitSnapshot(workspace) : null;
  return buildHandoff(session, steps, { maxChars, redactSecrets, lang, git, titleRedactionCount });
}
