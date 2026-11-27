import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
const builder = 'scripts/build-landing-corte-30-dias.mjs';
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const reproduce = (cwd, output) => spawnSync(process.execPath,
  [join(cwd, builder), git(cwd, 'rev-parse', 'HEAD'), output, '--reproduzir-1.1'], { encoding: 'utf8' });

function withOutput(check) {
  const dir = mkdtempSync(join(tmpdir(), 'lavic-landing-build-'));
  try {
    check(join(dir, 'landing.html'), dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('reproduces the approved 1.1 bytes from the current integrated commit', () => withOutput(output => {
  const run = reproduce(root, output);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(createHash('sha256').update(readFileSync(output)).digest('hex'),
    'f73a4b0adcf8f860ccda130c8454af93da026f0562ea886a8a8b908447c9be26');
}));

test('refuses to write when committed inputs produce different bytes', () => withOutput((output, dir) => {
  const clone = join(dir, 'clone');
  git(root, 'clone', '--quiet', '--shared', '--no-tags', '--single-branch', root, clone);
  const css = 'src/landing/corte/landing.css';
  appendFileSync(join(clone, css), '\n/* altered input */\n');
  git(clone, 'add', '--', css);
  git(clone, '-c', 'user.name=Landing Test', '-c', 'user.email=landing@example.invalid',
    '-c', 'commit.gpgSign=false', 'commit', '--quiet', '-m', 'Alter landing input');
  const run = reproduce(clone, output);
  assert.equal(run.status, 1, run.stderr);
  assert.match(run.stderr, /source does not reproduce the approved 1\.1 artifact/);
  assert.equal(existsSync(output), false);
}));

test('refuses to overwrite an existing output even with approved inputs', () => withOutput(output => {
  writeFileSync(output, 'keep me');
  const run = reproduce(root, output);
  assert.equal(run.status, 1, run.stderr);
  assert.match(run.stderr, /EEXIST/);
  assert.equal(readFileSync(output, 'utf8'), 'keep me');
}));
