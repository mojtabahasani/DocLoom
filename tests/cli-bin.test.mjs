import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';
import { applyBidi } from '../src/js/content/bidi.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'bin/docloom.mjs');

test('docloom CLI --version and --help work cross-platform', () => {
  const v = spawnSync(process.execPath, [BIN, '--version'], { encoding: 'utf8' });
  assert.equal(v.status, 0);
  assert.match(v.stdout, /^docloom v\d+\.\d+\.\d+/);

  const h = spawnSync(process.execPath, [BIN, '--help'], { encoding: 'utf8' });
  assert.equal(h.status, 0);
  assert.match(h.stdout, /docloom serve/);
  assert.match(h.stdout, /docloom build/);
});

test('docloom build compiles mixed English/Persian Markdown to standalone bidi HTML', () => {
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'docloom-cli-'));
  const inFile = path.join(tmp, 'sample.md');
  const outFile = path.join(tmp, 'out.html');

  fs.writeFileSync(
    inFile,
    [
      '## Architecture Overview',
      '',
      '> [!TIP]',
      '> Zero-dependency bidirectional output.',
      '',
      'این پاراگراف فارسی با `inlineCode()` راست‌به‌چپ می‌ماند.',
    ].join('\n'),
    'utf8',
  );

  const r = spawnSync(process.execPath, [BIN, 'build', inFile, '-o', outFile, '--theme', 'green', '--title', 'Q4 Report'], {
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  const html = fs.readFileSync(outFile, 'utf8');
  assert.match(html, /<title>Q4 Report<\/title>/);
  assert.match(html, /<h2 dir="ltr">Architecture Overview<\/h2>/);
  assert.match(html, /<span class="callout-title">Tip<\/span>/);
  assert.match(html, /<p dir="rtl">این پاراگراف فارسی/);
});

test('applyBidi adapts default callout badge labels to LTR English and RTL Persian', () => {
  const { document } = parseHTML(
    '<main><aside class="callout callout-tip"><span class="callout-title">راهنما</span><p>English tip body</p></aside>' +
      '<aside class="callout callout-important"><span class="callout-title">Important</span><p>متن فارسی مهم</p></aside></main>',
  );
  const main = document.querySelector('main');
  applyBidi(main, 'ltr');
  const titles = [...main.querySelectorAll('.callout-title')].map((n) => n.textContent);
  assert.deepEqual(titles, ['Tip', 'مهم']);
});
