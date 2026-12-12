import { readFileSync } from "node:fs";
import { parseTranscriptText } from "./transcript-format.mjs";

export { parseTranscriptText };

export function parseTranscriptFile(filePath) {
  return parseTranscriptText(readFileSync(filePath, "utf8"));
}
