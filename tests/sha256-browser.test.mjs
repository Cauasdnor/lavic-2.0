import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash as native } from 'node:crypto';
import { createHash as browser } from '../src/sha256-browser.ts';

test('offline SHA-256 hashes exact CSV bytes rather than a decoded representation', () => {
  const padded = Uint8Array.of(0x30, 0xef, 0xbb, 0xbf, 0xc3, 0x28, 0xff, 0x0d, 0x0a, 0x31);
  for (const input of ['revisão', padded.subarray(1, -1), new Uint8Array()]) {
    assert.equal(browser('sha256').update(input).digest('hex'), native('sha256').update(input).digest('hex'));
  }
});
