import { createReadStream, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { auditCache } from "./cache-audit.mjs";
import { analyzeLatency } from "./latency.mjs";
import { resolvePaths } from "./paths.mjs";
import { safeConversationId } from "./preset-model.mjs";
import { redactSecretsText } from "./redaction.mjs";
import { parseTranscriptFile, parseTranscriptText } from "./transcript.mjs";

const transcriptParts = [".system_generated", "logs", "transcript.jsonl"];

function readBrain(agyDir) {
  try {
    return realpathSync(path.join(agyDir, "brain"));
  } catch {
    return null;
  }
}

function locateTranscript(brain, id) {
  if (!brain || !safeConversationId(id)) return null;
  const file = path.join(brain, id, ...transcriptParts);
  try {
    if (realpathSync(file) !== file) return null;
    const stats = statSync(file);
    return stats.isFile() ? { id, file, mtime: stats.mtime } : null;
  } catch {
    return null;
  }
}

function decodePbtxtString(value) {
  try {
    return JSON.parse('"' + value + '"');
  } catch {
    const chunks = [];
    let cursor = 0;
    const escapes = { a: "\x07", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v" };
    for (const match of value.matchAll(/\\(x[0-9a-f]{1,2}|[0-7]{1,3}|u[0-9a-f]{4}|U[0-9a-f]{8}|.)/gi)) {
      const code = match[1];
      chunks.push(Buffer.from(value.slice(cursor, match.index)));
      if (/^[0-7]/.test(code) || code.startsWith("x")) {
        const byte = code.startsWith("x") ? Number.parseInt(code.slice(1), 16) : Number.parseInt(code, 8);
        chunks.push(Buffer.from([byte]));
      } else if (code.length > 1) {
        const point = Number.parseInt(code.slice(1), 16);
        chunks.push(Buffer.from(point <= 0x10ffff ? String.fromCodePoint(point) : "\ufffd"));
      } else {
        chunks.push(Buffer.from(escapes[code] ?? code));
      }
      cursor = match.index + match[0].length;
    }
    chunks.push(Buffer.from(value.slice(cursor)));
    return Buffer.concat(chunks).toString("utf8");
  }
}

function annotationTitle(agyDir, id) {
  const annotations = path.join(agyDir, "annotations");
  try {
    const file = path.join(realpathSync(annotations), id + ".pbtxt");
    if (realpathSync(file) !== file) return "";
    const source = readFileSync(file, "utf8");
    const quoted = /(?:^|[\s{])title\s*:\s*"((?:\\.|[^"\\])*)"/m.exec(source)?.[1];
    return quoted === undefined ? "" : decodePbtxtString(quoted).trim();
  } catch {
    return "";
  }
}

async function firstUserInput(file) {
  const input = createReadStream(file, { encoding: "utf8" });
  const lines = createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      const [step] = parseTranscriptText(line);
      if (step?.type === "USER_INPUT") return step.content;
    }
  } catch {
    // The transcript may have disappeared after discovery.
  } finally {
    lines.close();
    input.destroy();
  }
  return "";
}

function sqlIdentifier(name) {
  return '"' + name.replaceAll('"', '""') + '"';
}

async function readSummaries(agyDir, ids) {
  const rows = new Map();
  if (!ids.length) return rows;
  let db;
  try {
    const file = path.join(realpathSync(agyDir), "conversation_summaries.db");
    if (realpathSync(file) !== file || !statSync(file).isFile()) return rows;
    const { DatabaseSync } = await import("node:sqlite");
    const location = pathToFileURL(file);
    location.search = "?mode=ro";
    db = new DatabaseSync(location, { readOnly: true });
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all();
    for (const { name } of tables) {
      const columns = db.prepare("PRAGMA table_info(" + sqlIdentifier(name) + ")").all()
        .map((column) => column.name);
      const idColumn = ["conversation_id", "conversationId", "id"].find((column) => columns.includes(column));
      const fields = ["title", "workspace_uris", "status", "parent_conversation_id", "not_fully_idle"]
        .filter((column) => columns.includes(column));
      if (!idColumn || !fields.length) continue;
      if (idColumn === "id" && !["conversation_summaries", "conversations"].includes(name)) continue;
      const lookup = db.prepare(
        "SELECT " + fields.join(", ") + " FROM " + sqlIdentifier(name) +
        " WHERE " + sqlIdentifier(idColumn) + " = ? LIMIT 1",
      );
      for (const id of ids) {
        const row = lookup.get(id);
        if (row) rows.set(id, { ...row, ...rows.get(id) });
      }
    }
  } catch {
    // SQLite is optional, including on Node 20 and while the database is locked.
  } finally {
    try {
      db?.close();
    } catch {
      // Ignore optional database cleanup failures.
    }
  }
  return rows;
}

function safeText(value) {
  return typeof value === "string" ? redactSecretsText(value).text : "";
}

function workspaceUris(value) {
  if (typeof value !== "string" || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.filter((uri) => typeof uri === "string");
    if (typeof parsed === "string") return [parsed];
  } catch {
    return value.split(/\r?\n/).map((uri) => uri.trim()).filter(Boolean);
  }
  return [];
}

async function sessionMetadata(record, agyDir, summary, steps) {
  const storedTitle = annotationTitle(agyDir, record.id) ||
    (typeof summary?.title === "string" ? summary.title.trim() : "");
  let promptTitle = "";
  if (!storedTitle) {
    const firstPrompt = steps
      ? steps.find((step) => step.type === "USER_INPUT")?.content ?? ""
      : await firstUserInput(record.file);
    promptTitle = firstPrompt.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? "";
  }
  const { text: safeTitle, redactionCount: titleRedactionCount } = redactSecretsText(storedTitle || promptTitle);
  const title = storedTitle ? safeTitle : Array.from(safeTitle).slice(0, 80).join("");
  return {
    titleRedactionCount,
    session: {
      conversationId: record.id,
      title,
      modifiedAt: record.mtime.toISOString(),
      workspaceUris: workspaceUris(summary?.workspace_uris).map(safeText),
      status: typeof summary?.status === "number" ? summary.status : safeText(summary?.status) || null,
      parentConversationId: safeText(summary?.parent_conversation_id) || null,
      notFullyIdle: summary?.not_fully_idle == null
        ? null
        : [true, 1, "1", "true"].includes(summary.not_fully_idle),
    },
  };
}

function recentTranscripts(agyDir, limit, ignored) {
  const brain = readBrain(agyDir);
  if (!brain || limit === 0) return [];
  return readdirSync(brain, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !ignored?.has(entry.name))
    .map((entry) => locateTranscript(brain, entry.name))
    .filter(Boolean)
    .sort((left, right) => right.mtime - left.mtime || left.id.localeCompare(right.id))
    .slice(0, limit);
}

export function resolveTranscript(conversationId, { paths } = {}) {
  const { agyDir } = resolvePaths(paths);
  const record = conversationId === undefined
    ? recentTranscripts(agyDir, 1)[0]
    : locateTranscript(readBrain(agyDir), conversationId);
  if (!record) throw new Error("Conversation transcript not found: " + safeText(conversationId));
  return record;
}

// Workspace matching only needs the session index, never the transcript contents.
export async function sessionWorkspaceUris(conversationId, { paths } = {}) {
  const { agyDir } = resolvePaths(paths);
  const record = conversationId === undefined
    ? recentTranscripts(agyDir, 1)[0]
    : resolveTranscript(conversationId, { paths });
  if (!record) return [];
  const summaries = await readSummaries(agyDir, [record.id]);
  return workspaceUris(summaries.get(record.id)?.workspace_uris);
}

export async function listSessions({ paths, limit = 30, ignoredSessions } = {}) {
  if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError("limit must be a nonnegative integer");
  const { agyDir } = resolvePaths(paths);
  // Exclude ignored IDs before even looking up transcripts, summaries or fallback prompt titles.
  const ignored = Array.isArray(ignoredSessions) ? new Set(ignoredSessions) : ignoredSessions;
  const records = recentTranscripts(agyDir, limit, ignored instanceof Set ? ignored : undefined);
  const summaries = await readSummaries(agyDir, records.map(({ id }) => id));
  const recordsWithMetadata = await Promise.all(
    records.map((record) => sessionMetadata(record, agyDir, summaries.get(record.id))),
  );
  return recordsWithMetadata.map(({ session }) => session);
}

export async function loadSession(conversationId, { paths } = {}) {
  const { agyDir } = resolvePaths(paths);
  const record = resolveTranscript(conversationId, { paths });
  const steps = parseTranscriptFile(record.file);
  const summaries = await readSummaries(agyDir, [record.id]);
  const metadata = await sessionMetadata(record, agyDir, summaries.get(record.id), steps);
  return { ...metadata, steps };
}

export async function analyzeSession(conversationId, { paths, watermarks } = {}) {
  const { session, steps } = await loadSession(conversationId, { paths });
  return { session, stepCount: steps.length, cache: auditCache(steps, watermarks), latency: analyzeLatency(steps) };
}
