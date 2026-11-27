import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const [source, output, mode, ...extra] = process.argv.slice(2);
assert.match(source ?? '', /^[a-f0-9]{40}$/, 'usage: node scripts/build-landing-corte-30-dias.mjs FULL_SOURCE_SHA OUTPUT.html [--reproduzir-1.1]');
assert.ok(output && !extra.length && (mode === undefined || mode === '--reproduzir-1.1'), 'specify one output path and only a supported mode');
const reproduce = mode === '--reproduzir-1.1';
const root = fileURLToPath(new URL('../', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd:root, maxBuffer:4 * 1024 * 1024 });
const pinned = path => git('show', `${source}:${path}`);
const text = path => pinned(path).toString('utf8');
const digest = (bytes, encoding = 'hex') => createHash('sha256').update(bytes).digest(encoding);
const authorize = script => `'sha256-${digest(script, 'base64')}'`;

const demo = pinned('dist/lavic-demo-10.1.html');
assert.equal(digest(demo), 'e9403510455c2a20813789afea7d081dea80ac4881fdb947eea8f9278da330fc', 'Demo 10.1 bytes changed');
const appScript = /<script>([\s\S]+)<\/script>/.exec(demo.toString('utf8'))?.[1];
assert.ok(appScript && demo.includes(`script-src ${authorize(appScript)}`), 'missing original demo CSP authorization');
const scripts = [
  [text('src/landing/demo.js'), ''],
  [text('src/landing/corte/highlight.js'), ' data-enhancement="highlight"'],
];
// The srcdoc inherits the parent CSP as well as enforcing its own original CSP.
const csp = `default-src 'none'; script-src ${[...scripts.map(([body]) => authorize(body)), authorize(appScript)].join(' ')}; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-src about:; connect-src 'none'; base-uri 'none'`;
const values = {
  CSP: csp,
  DATE: reproduce ? '2026-11-27' : git('show', '-s', '--format=%cs', source).toString().trim(),
  DEMO: JSON.stringify(demo.toString('base64')),
  FONT: pinned('assets/Manrope.ttf').toString('base64'),
  FONT_LICENSE: text('assets/Manrope-OFL.txt'),
  MARK: text('assets/lavic-mark.svg').trim().replace('<svg ', '<svg aria-hidden="true" '),
  LANDING_CSS: text('src/landing/corte/landing.css'),
  SOURCE: reproduce ? 'fcee93b1c89aea6d5cbf804584d061757d788613' : source,
  SCRIPTS: scripts.map(([body, attr]) => {
    assert.doesNotMatch(body, /<\/script/i, 'script must be safe to inline');
    return `<script${attr}>${body}</script>`;
  }).join('\n'),
};
const html = text('src/landing/corte/template.html').replace(/@@([A-Z_]+)@@/g, (_, key) => {
  assert.ok(Object.hasOwn(values, key), `unexpected template marker: ${key}`);
  return values[key];
});
const sha = digest(html);
// Preserve historical provenance only when the entire approved artifact is reproduced.
if (reproduce) assert.equal(sha, 'f73a4b0adcf8f860ccda130c8454af93da026f0562ea886a8a8b908447c9be26', 'source does not reproduce the approved 1.1 artifact');
writeFileSync(output, html, { flag:'wx' });
console.log(`${output}\nSHA-256 ${sha}`);
