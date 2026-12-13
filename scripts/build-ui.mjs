import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build, transform } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const uiDir = path.join(rootDir, "src", "ui");
const distDir = path.join(rootDir, "dist");
const docsDir = path.join(rootDir, "docs");
const maxPageBytes = 245_000;

// Authorize the decoded script by hash as well as the small inline loader.
// Both execute through script elements, without blob URLs, network, or eval.
const loader = `
(async (nonce) => {
  const payload = document.getElementById('relay-payload');
  const bytes = Uint8Array.from(atob(payload.textContent), (character) => character.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const script = document.createElement('script');
  script.nonce = nonce;
  script.text = await new Response(stream).text();
  payload.replaceWith(script);
})(document.currentScript.nonce).catch((error) => {
  console.error(error);
  document.getElementById('panel').textContent = 'AGY Relay could not start. / AGY Relay 无法启动。';
});
`;

async function main() {
  const htmlTemplate = readFileSync(path.join(uiDir, "index.html"), "utf8");
  const cssText = readFileSync(path.join(uiDir, "styles.css"), "utf8");

  const result = await build({
    entryPoints: [path.join(uiDir, "app.js")],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: ["es2022"],
    minify: true,
    write: false,
    legalComments: "eof",
  });

  const script = result.outputFiles[0].text;
  const css = await transform(cssText, { loader: "css", minify: true });
  const safeCss = css.code.replace(/<\/style/gi, "<\\/style");

  const hash = (source) => `'sha256-${createHash("sha256").update(source).digest("base64")}'`;
  const payload = gzipSync(script, { level: 9 }).toString("base64");
  const createPage = (bootstrap) => {
    const html = htmlTemplate
      .replace("__CSP__", `default-src 'none'; script-src ${hash(bootstrap)} ${hash(script)}; style-src ${hash(safeCss)}; img-src data:; base-uri 'none'; form-action 'none'`)
      .replace("/*__INLINE_CSS__*/", () => safeCss)
      .replace("__INLINE_PAYLOAD__", () => payload)
      .replace("/*__INLINE_JS__*/", () => bootstrap);
    if (Buffer.byteLength(html) > maxPageBytes) throw new Error(`UI bundle exceeds ${maxPageBytes} bytes`);
    return html;
  };
  const builtHtml = createPage(loader);
  const demoHtml = createPage("window.__AGY_RELAY_DEFAULT_DEMO__ = true;\n" + loader);

  mkdirSync(distDir, { recursive: true });
  mkdirSync(docsDir, { recursive: true });

  const distPath = path.join(distDir, "app.html");
  writeFileSync(distPath, builtHtml, "utf8");

  const docsPath = path.join(docsDir, "index.html");
  writeFileSync(docsPath, demoHtml, "utf8");

  const sizeKb = (Buffer.byteLength(builtHtml, "utf8") / 1024).toFixed(1);
  console.log(`[build-ui] Wrote ${distPath} (${sizeKb} KB) and ${docsPath}`);
}

main().catch((err) => {
  console.error("[build-ui] Failed:", err);
  process.exit(1);
});
