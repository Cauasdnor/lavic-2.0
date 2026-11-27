import assert from 'node:assert/strict';
import test from 'node:test';
import { recordCoverage, evaluateCoverage } from '../src/import/coverage.ts';

const snapshot = Object.freeze({ synthetic: true, companyId: 'empresa-sintetica', version: 'retrato-1' });
const dates = Object.freeze({ confirmedBy: 'financeiro-sintetico', confirmedOn: '2028-02-29', validThrough: '2028-03-01' });
const zero = Object.freeze({ state: 'confirmed', amountCents: 0, ...dates, note: 'Zero conciliado' });
const absent = Object.freeze({ state: 'confirmed-absent', ...dates });
const estimate = Object.freeze({ state: 'estimated', amountCents: 500 });
const missing = Object.freeze({ state: 'not-informed' });
const complete = Object.freeze({ balances: zero, arrears: absent, payroll: absent, taxes: absent, unbilledOrders: absent });
const mixed = Object.freeze({ balances: zero, arrears: absent, taxes: estimate, unbilledOrders: missing });
const read = (coverage, date) => evaluateCoverage(snapshot, date, coverage);

function reading(status, overrides = {}) {
  return { status, missing: [], expired: [], pending: [], estimated: [], ...overrides };
}

test('records five items explicitly, preserving zero, absence and provenance', () => {
  const version = recordCoverage(snapshot, mixed);
  assert.equal(version.companyId, snapshot.companyId);
  assert.equal(version.snapshotVersion, snapshot.version);
  assert.equal(version.previousVersion, null);
  assert.deepEqual(version.items, { ...mixed, payroll: missing });
  assert.equal(Object.hasOwn(version.items.arrears, 'amountCents'), false);
});

test('the snapshot cannot confirm coverage by activation or position data', () => {
  const activated = { ...snapshot, coverageVersion: 'old', coverageStatus: 'confirmed', positions: [{ balanceCents: 5800 }] };
  const expected = reading('partial', { missing: Object.keys(complete) });
  assert.deepEqual(evaluateCoverage(activated, '2028-03-01'), expected);
  assert.deepEqual(read(recordCoverage(activated, {}), '2028-03-01'), expected);
});

test('reads missing and estimated items separately; an estimate never completes the checklist', () => {
  assert.deepEqual(read(recordCoverage(snapshot, mixed), '2028-03-01'), reading('partial', {
    missing: ['payroll', 'unbilledOrders'], estimated: ['taxes'],
  }));
  assert.deepEqual(read(recordCoverage(snapshot, { ...complete, taxes: estimate }), '2028-03-01'),
    reading('partial', { estimated: ['taxes'] }));
});

test('checks each confirmation using explicit civil dates and inclusive boundaries', () => {
  const version = recordCoverage(snapshot, complete);
  assert.deepEqual(read(version, '2028-02-28'), reading('partial', { pending: Object.keys(complete) }));
  assert.deepEqual(read(version, '2028-02-29'), reading('complete'));
  assert.deepEqual(read(version, '2028-03-01'), reading('complete'));
  assert.deepEqual(read(version, '2028-03-02'), reading('partial', { expired: Object.keys(complete) }));
  const sameDay = recordCoverage(snapshot, { ...complete, taxes: { ...absent, validThrough: '2028-02-29' } });
  assert.deepEqual(read(sameDay, '2028-02-29'), reading('complete'));
  assert.deepEqual(read(sameDay, '2028-03-01'), reading('partial', { expired: ['taxes'] }));
  const later = recordCoverage(snapshot, { ...complete, taxes: { ...absent, validThrough: '2028-04-01' } });
  assert.deepEqual(read(later, '2028-03-20'), reading('partial', { expired: ['balances', 'arrears', 'payroll', 'unbilledOrders'] }));
});

test('rejects invalid civil dates, omitted provenance and contradictory item shapes', () => {
  for (const date of ['2027-02-29', '2028-02-30', '0000-01-01', '2028-2-29', '2028-02-29T00:00:00Z', undefined]) {
    assert.throws(() => evaluateCoverage(snapshot, date), RangeError);
    assert.throws(() => recordCoverage(snapshot, { balances: { ...zero, confirmedOn: date } }), RangeError);
  }
  for (const invalid of [
    { ...zero, validThrough: undefined }, { ...zero, validThrough: '2028-02-28' },
    { ...zero, confirmedBy: ' ' }, { ...absent, amountCents: 0 },
    { ...estimate, ...dates }, { ...missing, amountCents: 0 }, { ...zero, note: 1 },
    { state: 'pending' }, null,
  ]) assert.throws(() => recordCoverage(snapshot, { balances: invalid }), RangeError);
  assert.throws(() => recordCoverage(snapshot, { tax: estimate }), RangeError);
});

test('rejects malformed cents without rounding; a reconciled balance may be negative', () => {
  for (const amountCents of [undefined, '500', 0.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity]) {
    for (const item of [zero, estimate]) {
      assert.throws(() => recordCoverage(snapshot, { balances: { ...item, amountCents } }), RangeError);
    }
  }
  assert.equal(recordCoverage(snapshot, { balances: { ...zero, amountCents: -1 } }).items.balances.amountCents, -1);
});

test('refuses invalid or mismatched context on both read and update', () => {
  const version = recordCoverage(snapshot, complete);
  for (const context of [null, {}, { ...snapshot, synthetic: false }, { ...snapshot, companyId: ' ' },
    { ...snapshot, version: '' }, { ...snapshot, companyId: 'empresa-2' }, { ...snapshot, version: 'retrato-2' }]) {
    assert.throws(() => evaluateCoverage(context, '2028-03-01', version), RangeError);
    assert.throws(() => recordCoverage(context, complete, version), RangeError);
  }
  assert.notEqual(recordCoverage({ ...snapshot, companyId: 'empresa-2' }, complete).version, version.version);
  assert.notEqual(recordCoverage({ ...snapshot, version: 'retrato-2' }, complete).version, version.version);
  assert.throws(() => recordCoverage({ ...snapshot, synthetic: false }, complete), RangeError);
});

test('the saved version is deterministic, immutable and replayable without a latest lookup', () => {
  const input = { ...mixed, balances: { ...zero } };
  const version = recordCoverage(snapshot, input);
  const archived = JSON.parse(JSON.stringify(version));
  assert.deepEqual(recordCoverage(snapshot, { unbilledOrders: missing, taxes: estimate, arrears: absent,
    balances: { ...dates, note: 'Zero conciliado', amountCents: -0, state: 'confirmed' }, payroll: missing }), version);
  assert.match(version.version, /^coverage-v0:[a-f0-9]{64}$/);
  assert.throws(() => { version.items.balances.amountCents = 1; }, TypeError);
  assert.throws(() => { version.items.balances = absent; }, TypeError);
  assert.throws(() => { version.version = 'edited'; }, TypeError);
  input.balances.amountCents = 1;
  assert.deepEqual(version, archived);
  const successor = recordCoverage(snapshot, complete, archived);
  assert.equal(successor.previousVersion, version.version);
  assert.notEqual(successor.version, version.version);
  assert.notEqual(recordCoverage(snapshot, mixed, archived).version, version.version);
  assert.notEqual(recordCoverage(snapshot, { ...mixed, balances: { ...zero, confirmedBy: 'outro-sintetico' } }).version,
    version.version);
  assert.deepEqual(read(archived, '2028-03-01'), read(version, '2028-03-01'));
  assert.deepEqual(read(successor, '2028-03-01'), reading('complete'));
  const replacement = recordCoverage(snapshot, { balances: zero }, successor);
  assert.deepEqual(read(replacement, '2028-03-01'), reading('partial', {
    missing: ['arrears', 'payroll', 'taxes', 'unbilledOrders'],
  }));
});

test('a changed archive cannot be read or used as a predecessor under its old version', () => {
  const version = recordCoverage(snapshot, mixed);
  const tampered = { ...version, items: { ...version.items, taxes: absent } };
  assert.throws(() => read(tampered, '2028-03-01'), RangeError);
  assert.throws(() => recordCoverage(snapshot, complete, tampered), RangeError);
  const incomplete = { ...version, items: { ...version.items } };
  delete incomplete.items.payroll;
  assert.throws(() => read(incomplete, '2028-03-01'), RangeError);
});
