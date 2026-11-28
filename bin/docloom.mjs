#!/usr/bin/env node
// Cross-platform Node.js CLI for DocLoom (`npx docloom serve` & `npx docloom build`).
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { markdownToHTML, escapeHTML } from '../src/js/content/markdown.js';
import { detectTextDir } from '../src/js/content/bidi.js';
import { DOC_THEMES, FONT_STACK, themeColors, themePaper, ruleCSS } from '../src/js/export/theme.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const BLOCKS_CSS = fs.readFileSync(path.join(ROOT, 'src/styles/blocks.css'), 'utf8');

const CALLOUT_LABELS_EN = {
  'callout-note': 'Note',
  'callout-tip': 'Tip',
  'callout-important': 'Important',
  'callout-warning': 'Warning',
  'callout-caution': 'Caution',
};

function helpText() {
  const themes = DOC_THEMES.map((t) => `${t.id} (${t.labelEn})`).join(', ');
  return [
    `DocLoom v${pkg.version} — Offline-first Markdown & bidirectional document compiler`,
    '',
    'Usage:',
    '  docloom serve [--port 7123] [--data <dir>]     Start local studio & companion server',
    '  docloom build <input.md> [-o <output.html>]    Compile Markdown to standalone print-ready HTML',
    '                [--theme <id>] [--title <text>]',
    '  docloom --version | -v                         Print version',
    '  docloom --help | -h                            Show this help message',
    '',
    `Available themes: ${themes}`,
  ].join('\n');
}

/** Stamp per-block dir="ltr"|"rtl" on rendered HTML blocks without requiring a browser DOM. */
export function stampHtmlBidi(html, fallbackDir = 'ltr') {
  const stripCode = (s) =>
    s
      .replace(/<(pre|code)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<span class="callout-title">[\s\S]*?<\/span>/gi, ' ')
      .replace(/<[^>]+>/g, ' ');

  let firstDocDir = null;
  const stamped = html.replace(
    /<(h[1-6]|p|li|blockquote|table|aside)(\s[^>]*)?>([\s\S]*?)<\/\1>/gi,
    (full, tag, attrs = '', inner) => {
      const dir = detectTextDir(stripCode(inner)) || fallbackDir;
      if (!firstDocDir) firstDocDir = dir;
      let nextInner = inner;
      if (tag.toLowerCase() === 'aside' && dir === 'ltr') {
        for (const [cls, enLabel] of Object.entries(CALLOUT_LABELS_EN)) {
          if (attrs.includes(cls)) {
            nextInner = nextInner.replace(
              /<span class="callout-title">[^<]*<\/span>/,
              `<span class="callout-title">${enLabel}</span>`,
            );
          }
        }
      }
      const cleanAttrs = attrs.replace(/\s+dir="[^"]*"/gi, '');
      return `<${tag}${cleanAttrs} dir="${dir}">${nextInner}</${tag}>`;
    },
  );
  return { html: stamped, docDir: firstDocDir || fallbackDir };
}

/** Compile raw Markdown text into a standalone, print-ready HTML document. */
export function compileStandaloneMarkdown(markdown, { title = '', theme = 'navy', margin = 16 } = {}) {
  const rawBody = markdownToHTML(markdown);
  const fallbackDir = detectTextDir(markdown) || 'ltr';
  const { html: bodyHtml, docDir } = stampHtmlBidi(rawBody, fallbackDir);
  const lang = docDir === 'rtl' ? 'fa' : 'en';
  const resolvedTitle =
    title ||
    (markdown.match(/^\s*#\s+(.+?)\s*$/m)?.[1] ?? (docDir === 'rtl' ? 'سند DocLoom' : 'DocLoom Document'));
  const [accent, tint] = themeColors({ theme });
  const { paper, rule } = themePaper({ theme });
  const coverHtml = title
    ? `<header class="cover" dir="${detectTextDir(title) || docDir}"><h1>${escapeHTML(title)}</h1></header>`
    : '';

  const css =
    `:root{--accent:${accent};--tint:${tint};--paper:${paper}}` +
    `body{margin:0;padding:30px 18px;background:#f5f6f4;color:#24383b;font-family:${FONT_STACK};direction:${docDir};line-height:1.85}` +
    `main{max-width:780px;margin:auto;padding:50px 58px;background:var(--paper,#fffefa);${ruleCSS(rule)}}` +
    'h1,h2,h3,h4{color:var(--accent);break-after:avoid}' +
    'blockquote,.card,.cover{background:var(--tint);padding:13px 17px;border-inline-start:4px solid var(--accent);margin:16px 0;break-inside:avoid}' +
    'table{border-collapse:collapse;width:100%;margin:14px 0}td,th{border:1px solid #ddd;padding:8px;text-align:start}th{background:var(--accent);color:#fff}' +
    'pre,code{direction:ltr;text-align:left;background:#f1f2f1}pre{padding:12px;white-space:pre-wrap;border-radius:6px}pre code{background:none;padding:0}' +
    '[dir="ltr"]{direction:ltr;text-align:left}[dir="rtl"]{direction:rtl;text-align:right}' +
    BLOCKS_CSS +
    `@page{size:A4 portrait;margin:${Number(margin) || 16}mm}` +
    '@media print{body{padding:0;background:#fff}main{max-width:none;padding:0}}';

  return (
    `<!doctype html><html lang="${lang}" dir="${docDir}"><head><meta charset="utf-8">` +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    `<title>${escapeHTML(resolvedTitle)}</title>` +
    `<style>${css}</style></head><body><main class="md-export" dir="${docDir}">${coverHtml}${bodyHtml}</main></body></html>`
  );
}

async function runCli(argv = process.argv.slice(2)) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', short: 'v', default: false },
      output: { type: 'string', short: 'o' },
      theme: { type: 'string', default: 'navy' },
      title: { type: 'string', default: '' },
      port: { type: 'string', short: 'p' },
      data: { type: 'string' },
    },
  });

  if (values.version) {
    console.log(`docloom v${pkg.version}`);
    return 0;
  }
  if (values.help || positionals.length === 0) {
    console.log(helpText());
    return 0;
  }

  const cmd = positionals[0];
  if (cmd === 'build') {
    const input = positionals[1];
    if (!input) {
      console.error('Error: missing input file. Usage: docloom build <input.md> [-o output.html]');
      return 2;
    }
    const absIn = path.resolve(input);
    if (!fs.existsSync(absIn)) {
      console.error(`Error: input file not found: ${absIn}`);
      return 2;
    }
    const md = fs.readFileSync(absIn, 'utf8');
    const html = compileStandaloneMarkdown(md, { title: values.title, theme: values.theme });
    const outPath = values.output
      ? path.resolve(values.output)
      : path.join(path.dirname(absIn), path.basename(absIn, path.extname(absIn)) + '.html');
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, html, 'utf8');
    console.log(`Built ${outPath} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
    return 0;
  }

  if (cmd === 'serve') {
    const { createServer, PORT, lanEnabled, listenHost } = await import('../server/index.js');
    const port = values.port !== undefined ? Number(values.port) : Number(process.env.DOCLOOM_PORT) || PORT;
    const opts = { port };
    if (values.data) opts.dataDir = path.resolve(values.data);
    const s = await createServer(opts);
    const host = listenHost(lanEnabled(s.auth));
    await new Promise((resolve, reject) => {
      s.server.once('error', reject);
      s.server.listen(port, host, resolve);
    });
    const actualPort = s.server.address()?.port ?? port;
    console.log(`DocLoom studio listening on http://${host}:${actualPort} (data: ${s.dataDir})`);
    for (const sig of ['SIGTERM', 'SIGINT']) {
      process.on(sig, () => s.server.close(() => process.exit(0)));
    }
    return 0;
  }

  console.error(`Unknown command: ${cmd}\n\n${helpText()}`);
  return 2;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli().then(
    (code) => {
      if (code) process.exitCode = code;
    },
    (err) => {
      console.error(err?.message || err);
      process.exitCode = 1;
    },
  );
}
