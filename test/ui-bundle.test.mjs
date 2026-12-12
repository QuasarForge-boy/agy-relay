import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Script } from "node:vm";
import { gunzipSync } from "node:zlib";
import { getDemoBundle } from "../src/core/demo-data.mjs";

const files = ["dist/app.html", "docs/index.html"];
const hash = (text) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

for (const file of files) {
  test(`${file} is a complete, self-contained MCP App document`, () => {
    const bytes = readFileSync(new URL(`../${file}`, import.meta.url));
    assert.ok(bytes.length < 240_000, `${file} takes ${bytes.length} bytes`);
    const html = bytes.toString("utf8").replace(/\r\n?/g, "\n");
    assert.match(html, /^<!doctype html>\s*<html\b[^>]*>\s*<head>[^]*<\/head>\s*<body>[^]*<\/body>\s*<\/html>\s*$/i);
    assert.match(html, /<title>AGY Relay<\/title>/);
    assert.match(html, /<main\b[^>]+id="panel"[^>]+role="tabpanel"/);
    assert.match(html, /<nav\b[^>]+role="tablist"/);
    assert.doesNotMatch(html, /<script\b[^>]*\bsrc\s*=/i);
    assert.doesNotMatch(html, /<link\b[^>]*\bstylesheet\b/i);
    assert.doesNotMatch(html, /__INLINE_(?:CSS|JS|PAYLOAD)__|__CSP__/);

    const [, csp] = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"\s*>/) ?? [];
    const [, css] = html.match(/<style>([^]*?)<\/style>/) ?? [];
    const [, encoded] = html.match(/<script id="relay-payload" type="application\/octet-stream">([A-Za-z0-9+/=]+)<\/script>/) ?? [];
    const [, loader] = html.match(/<script>([^]*?)<\/script>/) ?? [];
    assert.ok(csp && css && encoded && loader, "Missing CSP, inline stylesheet, SDK payload, or loader");
    assert.doesNotMatch(css, /@import\b|url\(\s*['"]?(?:https?:)?\/\//i);
    assert.match(css, /\[data-theme=light\]|\[data-theme="light"\]/);

    const sdkBundle = gunzipSync(Buffer.from(encoded, "base64")).toString("utf8");
    assert.doesNotThrow(() => new Script(loader));
    assert.doesNotThrow(() => new Script(sdkBundle));
    for (const signature of ["ui/initialize", "ui/notifications/initialized", "ui/notifications/tool-result", "ui/message", "getHostCapabilities", "callServerTool", "relay_rpc"]) {
      assert.ok(sdkBundle.includes(signature), `Missing bundled MCP App SDK or app signature ${signature}`);
    }
    assert.ok(loader.includes("DecompressionStream('gzip')"));
    assert.equal(loader.includes("window.__AGY_RELAY_DEFAULT_DEMO__ = true"), file === "docs/index.html");

    assert.deepEqual(csp.split("; "), ["default-src 'none'", `script-src ${hash(loader)} ${hash(sdkBundle)}`,
      `style-src ${hash(css)}`, "base-uri 'none'", "form-action 'none'"]);
  });
}

test("offline fixtures exercise both sessions, cache-break causes, and live handoff options", () => {
  const heavy = getDemoBundle();
  assert.deepEqual(new Set(heavy.activeAnalysis.cache.breaks.map(({ cause }) => cause)), new Set([
    "MODEL_SWITCH", "TTL_IDLE_EXPIRE", "SYSTEM_WAKEUP_SHIFT", "COMPACTION_RESET", "PREFIX_DRIFT_OTHER",
  ]));
  assert.ok(heavy.activeAnalysis.latency.totals.bgWaitSec > 0);
  assert.ok(heavy.activeAnalysis.latency.totals.userIdleSec > 0);
  assert.equal(heavy.handoffPreview.redactionCount, 1);
  assert.match(heavy.handoffPreview.markdown, /Workspace Git snapshot/);
  const revised = getDemoBundle({ handoffOptions: { maxChars: 8000, lang: "zh", includeGit: false, redactSecrets: false } });
  assert.ok(revised.handoffPreview.markdown.length <= 8000);
  assert.match(revised.handoffPreview.markdown, /会话交接/);
  assert.doesNotMatch(revised.handoffPreview.markdown, /Git 快照/);
  assert.equal(revised.handoffPreview.redactionCount, 0);
  const lean = getDemoBundle({ conversationId: "demo-lean" });
  assert.equal(lean.activeAnalysis.cache.health, "healthy");
  assert.equal(lean.handoffPreview.conversationId, lean.activeAnalysis.session.conversationId);
});
