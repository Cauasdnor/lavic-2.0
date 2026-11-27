import test from 'node:test';
import assert from 'node:assert/strict';
import { money, words } from '../src/money.ts';

test('formats whole cents without losing the last cent at the safe-integer limit', () => {
  assert.equal(money(9_007_199_254_740_991), 'R$ 90.071.992.547.409,91');
  assert.equal(money(-880_001), '-R$ 8.800,01');
});

test('writes Brazilian currency with singulars and grouped amounts', () => {
  assert.equal(words(4_000_000), 'Quarenta mil reais');
  assert.equal(words(100_000_001), 'Um milhão de reais e um centavo');
  assert.equal(words(101), 'Um real e um centavo');
  assert.equal(words(1), 'Um centavo');
  assert.equal(words(0), 'Zero reais');
});
