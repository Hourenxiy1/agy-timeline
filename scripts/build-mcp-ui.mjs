#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { TOOLS } from '../mcp/server.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const GENERATED_BANNER = '<!-- GENERATED FILE: DO NOT EDIT. Run "node scripts/build-mcp-ui.mjs". -->';
const MAX_APP_HTML_BYTES = 10 * 1024 * 1024;

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8').replace(/\r\n/g, '\n');
}

function getPluginVersion() {
  const meta = JSON.parse(readText(path.join('plugin-manifest', 'plugin.json')));
  const ver = typeof meta.version === 'string' ? meta.version.trim() : '';
  if (!ver) {
    throw new Error('plugin-manifest/plugin.json is missing a valid "version" field');
  }
  return ver;
}

export function extractTemplateIds(html) {
  const ids = new Set();
  for (const m of html.matchAll(/\bid="([^"]+)"/g)) {
    ids.add(m[1]);
  }
  return ids;
}

export function validateDomIds(templateHtml, scriptEntries) {
  const templateIds = extractTemplateIds(templateHtml);
  const missing = [];
  for (const { relPath, code } of scriptEntries) {
    for (const m of code.matchAll(/document\.getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const id = m[1];
      if (!templateIds.has(id)) {
        missing.push(`${relPath}: missing DOM id "#${id}" in index.html`);
      }
    }
  }
  if (missing.length > 0) {
    throw new Error(`DOM ID contract violation:\n- ${missing.join('\n- ')}`);
  }
}

export function validateAppToolCalls(scriptEntries, tools = TOOLS) {
  const callable = new Set(
    tools
      .filter((t) => !t?._meta?.ui?.visibility || t._meta.ui.visibility.includes('app'))
      .map((t) => t.name)
  );
  for (const { relPath, code } of scriptEntries) {
    for (const m of code.matchAll(/\bcallServerTool\s*\(\s*(['"`])([^'"`]+)\1/g)) {
      if (!callable.has(m[2])) {
        throw new Error(`${relPath}: tool "${m[2]}" is unknown or not visible to app`);
      }
    }
  }
}

function escapeInlineStyle(css) {
  return css.replace(/<\/style/gi, '<\\/style');
}

function escapeInlineScript(js) {
  return js.replace(/<\/script/gi, '<\\/script');
}

function validateInlineScripts(html, label) {
  const matches = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  if (matches.length === 0) {
    throw new Error(`${label}: expected at least one inline <script> block`);
  }
  matches.forEach((m, idx) => {
    new vm.Script(m[1], { filename: `${label}#script-${idx + 1}.js` });
  });
}

export function buildSingleFileHtml() {
  const version = getPluginVersion();
  const indexHtml = readText('index.html');
  const stylesCss = readText('styles.css').trim();
  const mockDataJs = readText('mock-data.js').trim();
  const diagClientJs = readText(path.join('diag', 'diag-client.js')).trim();
  const uiBridgeJs = readText(path.join('mcp', 'ui-bridge.js')).trim();
  const appJs = readText('app.js').trim();

  const scriptEntries = [
    { relPath: 'mock-data.js', code: mockDataJs },
    { relPath: 'diag/diag-client.js', code: diagClientJs },
    { relPath: 'mcp/ui-bridge.js', code: uiBridgeJs },
    { relPath: 'app.js', code: appJs },
  ];

  validateDomIds(indexHtml, scriptEntries);
  validateAppToolCalls(scriptEntries, TOOLS);

  let html = indexHtml;
  if (/^<!DOCTYPE html>/i.test(html)) {
    html = html.replace(/^<!DOCTYPE html>\n?/i, (m) => `${m.trimEnd()}\n${GENERATED_BANNER}\n`);
  } else {
    html = `${GENERATED_BANNER}\n${html}`;
  }

  const cssLinkRe = /<link\s+rel="stylesheet"\s+href="\.\/styles\.css"\s*\/?>/i;
  if (!cssLinkRe.test(html)) {
    throw new Error('Missing <link rel="stylesheet" href="./styles.css"> in index.html');
  }
  html = html.replace(cssLinkRe, () => `<style>\n${escapeInlineStyle(stylesCss)}\n  </style>`);

  const mockScriptRe = /<script\s+src="\.\/mock-data\.js"\s*><\/script>/i;
  const diagScriptRe = /<script\s+src="\.\/diag-client\.js"\s*><\/script>/i;
  const appScriptRe = /<script\s+src="\.\/app\.js"\s*><\/script>/i;
  if (!mockScriptRe.test(html) || !diagScriptRe.test(html) || !appScriptRe.test(html)) {
    throw new Error('Missing ./mock-data.js, ./diag-client.js or ./app.js <script> tag in index.html');
  }

  const bootBanner = [
    `window.__AGY_TIMELINE_MCP_APP__ = true;`,
    `window.__AGY_TIMELINE_VERSION__ = ${JSON.stringify(version)};`,
  ].join('\n');

  const combinedScripts = [
    `// --- mcp-boot ---\n${bootBanner}`,
    `// --- mock-data.js ---\n${escapeInlineScript(mockDataJs)}`,
    `// --- diag/diag-client.js ---\n${escapeInlineScript(diagClientJs)}`,
    `// --- mcp/ui-bridge.js ---\n${escapeInlineScript(uiBridgeJs)}`,
    `// --- app.js ---\n${escapeInlineScript(appJs)}`,
  ].join('\n\n');

  html = html.replace(mockScriptRe, () => `<script>\n${combinedScripts}\n  </script>`);
  html = html.replace(diagScriptRe, () => '');
  html = html.replace(appScriptRe, () => '');

  const relativeExternalRef = html.match(/<(?:script|link)\b[^>]*(?:src|href)=["']\.\/[^"']+["'][^>]*>/i);
  if (relativeExternalRef) {
    throw new Error(`Found uninlined local asset reference: ${relativeExternalRef[0]}`);
  }

  validateInlineScripts(html, 'dist/app.html');

  const finalHtml = `${html.trimEnd()}\n`;
  const bytes = Buffer.byteLength(finalHtml, 'utf8');
  if (bytes <= 0 || bytes >= MAX_APP_HTML_BYTES) {
    throw new Error(`Built dist/app.html size out of bounds: ${bytes} bytes`);
  }

  return { html: finalHtml, bytes, version };
}

export function buildInlineCardHtml() {
  const version = getPluginVersion();
  const inlineHtml = readText(path.join('mcp', 'inline-card.html'));
  const uiBridgeJs = readText(path.join('mcp', 'ui-bridge.js')).trim();
  const inlineCardJs = readText(path.join('mcp', 'inline-card.js')).trim();

  const scriptEntries = [
    { relPath: 'mcp/ui-bridge.js', code: uiBridgeJs },
    { relPath: 'mcp/inline-card.js', code: inlineCardJs },
  ];

  validateDomIds(inlineHtml, scriptEntries);
  validateAppToolCalls(scriptEntries, TOOLS);

  let html = inlineHtml;
  if (/^<!DOCTYPE html>/i.test(html)) {
    html = html.replace(/^<!DOCTYPE html>\n?/i, (m) => `${m.trimEnd()}\n${GENERATED_BANNER}\n`);
  } else {
    html = `${GENERATED_BANNER}\n${html}`;
  }

  const inlineScriptRe = /<script\s+src="\.\/inline-card\.js"\s*><\/script>/i;
  if (!inlineScriptRe.test(html)) {
    throw new Error('Missing ./inline-card.js <script> tag in mcp/inline-card.html');
  }

  const bootBanner = [
    `window.__AGY_TIMELINE_INLINE_APP__ = true;`,
    `window.__AGY_TIMELINE_VERSION__ = ${JSON.stringify(version)};`,
  ].join('\n');

  const combinedScripts = [
    `// --- mcp-inline-boot ---\n${bootBanner}`,
    `// --- mcp/ui-bridge.js ---\n${escapeInlineScript(uiBridgeJs)}`,
    `// --- mcp/inline-card.js ---\n${escapeInlineScript(inlineCardJs)}`,
  ].join('\n\n');

  html = html.replace(inlineScriptRe, () => `<script>\n${combinedScripts}\n  </script>`);

  const relativeExternalRef = html.match(/<(?:script|link)\b[^>]*(?:src|href)=["']\.\/[^"']+["'][^>]*>/i);
  if (relativeExternalRef) {
    throw new Error(`Found uninlined local asset reference in inline.html: ${relativeExternalRef[0]}`);
  }

  validateInlineScripts(html, 'dist/inline.html');

  const finalHtml = `${html.trimEnd()}\n`;
  const bytes = Buffer.byteLength(finalHtml, 'utf8');
  if (bytes <= 0 || bytes >= MAX_APP_HTML_BYTES) {
    throw new Error(`Built dist/inline.html size out of bounds: ${bytes} bytes`);
  }

  return { html: finalHtml, bytes, version };
}

function writeOrVerifyArtifact(outRel, html, checkOnly) {
  const outPath = path.join(ROOT, outRel);
  if (checkOnly) {
    if (!fs.existsSync(outPath)) {
      throw new Error(`Missing built artifact: ${outRel}`);
    }
    const existing = fs.readFileSync(outPath, 'utf8').replace(/\r\n/g, '\n');
    if (existing !== html) {
      throw new Error(`Out-of-date artifact: ${outRel} (run "node scripts/build-mcp-ui.mjs")`);
    }
  } else {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, html, 'utf8');
  }
}

export function buildMcpUi({ checkOnly = false } = {}) {
  const appBuilt = buildSingleFileHtml();
  const inlineBuilt = buildInlineCardHtml();

  const appRel = path.join('dist', 'app.html');
  const inlineRel = path.join('dist', 'inline.html');

  writeOrVerifyArtifact(appRel, appBuilt.html, checkOnly);
  writeOrVerifyArtifact(inlineRel, inlineBuilt.html, checkOnly);

  return {
    outPath: appRel,
    bytes: appBuilt.bytes,
    version: appBuilt.version,
    artifacts: [
      { outPath: appRel, bytes: appBuilt.bytes },
      { outPath: inlineRel, bytes: inlineBuilt.bytes },
    ],
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const checkOnly = process.argv.includes('--check');
  const res = buildMcpUi({ checkOnly });
  const verb = checkOnly ? 'Verified' : 'Built';
  for (const art of res.artifacts) {
    process.stdout.write(`[OK] ${verb} ${art.outPath} (${art.bytes} bytes, v${res.version})\n`);
  }
}
