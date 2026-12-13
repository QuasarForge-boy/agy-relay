import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export function tempWorkspace(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), "agy-relay-test-"));
  t.after(() => {
    try {
      rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
    } catch (error) {
      if (!["EBUSY", "ENOTEMPTY", "EPERM"].includes(error?.code)) throw error;
    }
  });
  const paths = {
    agyDir: path.join(root, "antigravity"),
    configDir: path.join(root, "config"),
    agentsDir: path.join(root, "agents"),
  };
  return { root, paths };
}

export function put(file, content) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, "utf8");
  return file;
}

export function putJson(file, value) {
  return put(file, JSON.stringify(value));
}

export const iso = (seconds) => new Date(Date.UTC(2026, 4, 12, 0) + seconds * 1000).toISOString();

export function record(step_index, type, seconds, fields = {}) {
  return { step_index, type, status: "COMPLETED", created_at: iso(seconds), ...fields };
}

export function planner(index, seconds, input_tokens, cache_read_tokens, fields = {}) {
  return record(index, "PLANNER_RESPONSE", seconds, {
    model: "gemini-4-neon-xhigh", input_tokens, cache_read_tokens, output_tokens: 100, ...fields,
  });
}

export function jsonl(records) {
  return records.map((record) => JSON.stringify(record)).join("\n") + "\n";
}

export function writeSession(paths, id, records, { mtime = 1, tail = "" } = {}) {
  const file = put(path.join(paths.agyDir, "brain", id, ".system_generated", "logs", "transcript.jsonl"),
    jsonl(records) + tail);
  utimesSync(file, new Date(iso(mtime)), new Date(iso(mtime)));
  return file;
}
