const patterns = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,
  /\b((?:[a-z][a-z0-9]*_)*(?:password|api[_-]?key|token|secret)["']?\s*[:=]\s*)(?!["']?\[REDACTED\])(?:"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|(?:Bearer[ \t]+)?[^\s"',;)}\]]+)/gi,
  /\bBearer[ \t]+[A-Za-z0-9._~+\/=-]+/gi,
  /\b(?:ghp_[A-Za-z0-9_]+|gho_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+|sk-[A-Za-z0-9_-]+|AIza[A-Za-z0-9_-]+|AKIA[A-Z0-9]+)/g,
];

export function redactSecretsText(text) {
  let redactionCount = 0;
  for (const [index, pattern] of patterns.entries()) {
    text = text.replace(pattern, (match, prefix) => {
      redactionCount += 1;
      return index === 1 ? `${prefix}[REDACTED]` : "[REDACTED]";
    });
  }
  return { text, redactionCount };
}

// A path can include whitespace or be cut short by the session title limit.
// Suppress the whole label in that case instead of guessing where the path ends.
export function shareableText(value) {
  if (/[\\/]|\bfile:|%2f|%5c/i.test(value)) return "[REDACTED]";
  return redactSecretsText(value).text.replace(/\p{Cc}/gu, " ");
}
