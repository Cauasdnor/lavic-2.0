import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const builder = fileURLToPath(new URL('../scripts/build-landing-corte-30-dias.mjs', import.meta.url));
const equivalent = '107e35e3ddcc1669be0b7dd20e95c336453d2ce5';

test('reproduces the approved 1.1 bytes from the equivalent integrated source', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lavic-landing-build-'));
  try {
    const output = join(dir, 'landing.html');
    const run = spawnSync(process.execPath, [builder, equivalent, output, '--reproduzir-1.1'], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(createHash('sha256').update(readFileSync(output)).digest('hex'),
      'f73a4b0adcf8f860ccda130c8454af93da026f0562ea886a8a8b908447c9be26');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
