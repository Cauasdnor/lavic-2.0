import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateResidual } from '../src/import/residual.ts';

const scope = { companyId: 'synthetic-company', snapshotVersion: 'synthetic-v1', orderId: 'order-1', baseDate: '2026-11-27' };
const links = [
  { title: ['synthetic-erp', 'P', 'invoice-1', '1'], state: 'confirmed', convertedCents: 3001, openCents: 870 },
  { title: ['synthetic-erp', 'P', 'invoice-1', '2'], state: 'confirmed', convertedCents: 2002, openCents: 0 },
];
const cancellations = [
  { id: 'cancel-1', state: 'confirmed', amountCents: 777, confirmedOn: '2026-11-27', confirmedBy: 'synthetic-reviewer' },
];
// Ledger: 12,345 - 3,001 - 2,002 - 777 = 6,565; 2,789 + 3,776 = 6,565.
const schedule = [{ date: '2026-11-28', amountCents: 2789 }, { date: '2026-12-28', amountCents: 3776 }];
const input = { synthetic: true, scope, assumedCents: 12345, evidence: { scope: { ...scope }, state: 'complete', links, cancellations }, schedule };
function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
freeze(input);
const withEvidence = (change) => ({ ...input, evidence: { ...input.evidence, ...change } });
const pending = (value, reason) => assert.deepEqual(calculateResidual(value), { status: 'pending', reason });

test('confirmed conversion and cancellation match the hand-calculated ledger and preserve evidence', () => {
  const result = calculateResidual(input);
  assert.deepEqual(result, { status: 'reconciled', scope, assumedCents: 12345,
    convertedCents: 5003, cancelledCents: 777, openCents: 870, residualCents: 6565, links, cancellations, schedule });
  assert.deepEqual(calculateResidual(input), result);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
  assert.notStrictEqual(result.links[0].title, links[0].title);
  assert.notStrictEqual(result.cancellations[0], cancellations[0]);
  assert.notStrictEqual(result.schedule[0], schedule[0]);
  assert.notStrictEqual(result.scope, scope);
});

test('settling a converted title does not recreate unbilled remainder', () => {
  const result = calculateResidual(withEvidence({ links: [{ ...links[0], openCents: 0 }, links[1]] }));
  assert.equal(result.status, 'reconciled');
  assert.equal(result.openCents, 0);
  assert.equal(result.convertedCents, 5003);
  assert.equal(result.residualCents, 6565);
});

test('fully converted or cancelled orders have no residual schedule', () => {
  for (const variant of [
    { ...input, assumedCents: 5780, schedule: undefined },
    { ...withEvidence({ links: [], cancellations: [{ ...cancellations[0], amountCents: 12345 }] }), schedule: [] },
  ]) {
    const result = calculateResidual(variant);
    assert.equal(result.status, 'zero');
    assert.equal(result.residualCents, 0);
    assert.equal('schedule' in result, false);
  }
  pending({ ...input, assumedCents: 5780 }, 'schedule-mismatch');
});

test('empty evidence is not absence unless both inventories are explicitly complete', () => {
  for (const evidence of [undefined, { ...input.evidence, state: 'incomplete' },
    { ...input.evidence, links: undefined }, { ...input.evidence, cancellations: undefined }]) {
    pending({ ...input, evidence }, 'missing-evidence');
  }
  const result = calculateResidual({ ...withEvidence({ links: [], cancellations: [] }),
    schedule: [{ date: '2026-11-28', amountCents: 12345 }] });
  assert.equal(result.status, 'reconciled');
  assert.equal(result.residualCents, 12345);
});

test('evidence cannot be borrowed across company, snapshot, order or cutoff', () => {
  for (const [field, value] of Object.entries({ companyId: 'other-company', snapshotVersion: 'v2',
    orderId: 'order-2', baseDate: '2026-11-26' })) {
    pending(withEvidence({ scope: { ...scope, [field]: value } }), 'scope-mismatch');
  }
  pending({ ...input, synthetic: false }, 'invalid-context');
  pending({ ...input, scope: { ...scope, orderId: ' ' } }, 'invalid-context');
});

test('ambiguous, malformed and duplicate evidence cannot create a schedule', () => {
  pending(withEvidence({ links: [{ ...links[0], state: 'ambiguous' }, links[1]] }), 'unconfirmed-evidence');
  pending(withEvidence({ cancellations: [{ ...cancellations[0], state: 'pending' }] }), 'unconfirmed-evidence');
  pending(withEvidence({ links: [links[0], { ...links[0], openCents: 42 }] }), 'duplicate-title');
  pending(withEvidence({ cancellations: [...cancellations, { ...cancellations[0], amountCents: 1 }] }), 'duplicate-cancellation');
  pending(withEvidence({ links: [{ ...links[0], title: ['synthetic-erp', 'R', 'invoice-1', '1'] }] }), 'invalid-title');
  pending(withEvidence({ links: [{ ...links[0], title: ['synthetic-erp', 'P', 'invoice-1', ,] }] }), 'invalid-title');
  pending(withEvidence({ cancellations: [{ ...cancellations[0], confirmedOn: '2026-11-28' }] }), 'invalid-cancellation');
  pending(withEvidence({ cancellations: [{ ...cancellations[0], confirmedBy: '' }] }), 'invalid-cancellation');
});

test('whole-cent and over-deduction checks fail closed at the safe-integer boundary', () => {
  for (const assumedCents of [12.5, -1, NaN, Infinity, 9007199254740992, '12345']) {
    pending({ ...input, assumedCents }, 'invalid-assumed-amount');
  }
  pending(withEvidence({ links: [{ ...links[0], openCents: 3002 }] }), 'invalid-title');
  pending(withEvidence({ links: [{ ...links[0], convertedCents: 0, openCents: 0 }] }), 'invalid-title');
  pending(withEvidence({ cancellations: [{ ...cancellations[0], amountCents: -1 }] }), 'invalid-cancellation');
  pending({ ...input, assumedCents: 5779 }, 'deductions-exceed-order');
  const large = { ...withEvidence({ links: [{ ...links[0], convertedCents: 9007199254740990 }], cancellations: [] }),
    assumedCents: 9007199254740991, schedule: [{ date: '2026-11-28', amountCents: 1 }] };
  assert.equal(calculateResidual(large).residualCents, 1);
  pending({ ...large, evidence: { ...large.evidence, links: [...large.evidence.links, links[1]] } }, 'deductions-exceed-order');
});

test('positive remainder requires a valid explicit schedule matching the last cent', () => {
  for (const absent of [undefined, []]) pending({ ...input, schedule: absent }, 'missing-schedule');
  for (const date of ['2026-11-27', '2026-11-26', '2027-02-29', '2026-12-28T00:00:00Z']) {
    pending({ ...input, schedule: [{ date, amountCents: 6565 }] }, 'invalid-schedule');
  }
  for (const amountCents of [0, -1, 6565.5, 9007199254740992]) {
    pending({ ...input, schedule: [{ date: '2026-11-28', amountCents }] }, 'invalid-schedule');
  }
  pending({ ...input, schedule: [{ date: '2026-11-28', amountCents: 6564 }] }, 'schedule-mismatch');
  pending({ ...input, schedule: [{ date: '2026-11-28', amountCents: 6566 }] }, 'schedule-mismatch');
  pending({ ...input, schedule: [schedule[0], { ...schedule[1], date: schedule[0].date }] }, 'invalid-schedule');
});
