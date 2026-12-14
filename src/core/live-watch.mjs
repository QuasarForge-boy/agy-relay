import { closeSync, openSync, readSync, statSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";
import { evaluateAlert } from "./cache-audit.mjs";
import { analyzeSession, resolveTranscript } from "./sessions.mjs";
import { parseTranscriptText } from "./transcript.mjs";

export { evaluateAlert };

function countTail(file, offset, size) {
  const buffer = Buffer.allocUnsafe(Math.min(65536, size - offset));
  const decoder = new StringDecoder("utf8");
  const fd = openSync(file, "r");
  let pending = "", count = 0;
  try {
    while (offset < size) {
      const bytes = readSync(fd, buffer, 0, Math.min(buffer.length, size - offset), offset);
      if (!bytes) throw new Error("Transcript changed while reading.");
      offset += bytes;
      pending += decoder.write(buffer.subarray(0, bytes));
      const end = pending.lastIndexOf("\n") + 1;
      if (end) {
        count += parseTranscriptText(pending.slice(0, end)).length;
        pending = pending.slice(end);
      }
    }
    return count + parseTranscriptText(pending + decoder.end()).length;
  } finally {
    closeSync(fd);
  }
}

export async function pollSessionDelta({
  conversationId, byteOffset = 0, prevSize = 0, prevMtimeMs = 0, prevBreakCount = 0, paths,
} = {}) {
  if (![byteOffset, prevSize, prevBreakCount].every((n) => Number.isSafeInteger(n) && n >= 0) ||
      !Number.isFinite(prevMtimeMs) || prevMtimeMs < 0) throw new RangeError("Invalid transcript cursor.");
  const { id, file } = resolveTranscript(conversationId, { paths });
  const { size, mtimeMs } = statSync(file);
  const cursor = { conversationId: id, byteOffset: size, size, mtimeMs: Math.floor(mtimeMs) };
  if (size === prevSize && cursor.mtimeMs === Math.floor(prevMtimeMs) && byteOffset === size) {
    return { changed: false, ...cursor };
  }

  const reset = size < byteOffset;
  const offset = reset ? 0 : byteOffset;
  const addedBytes = size - offset;
  const appended = offset && addedBytes ? countTail(file, offset, size) : 0;
  // Cache breaks and overlapping tool intervals can span the previous end of file.
  const analysis = await analyzeSession(id, { paths });
  const deltaSteps = offset ? appended : analysis.stepCount;
  const alert = evaluateAlert(analysis.cache, { prevBreakCount: reset ? 0 : prevBreakCount });
  return { changed: true, reset, ...cursor, addedBytes, deltaSteps, analysis, alert };
}
