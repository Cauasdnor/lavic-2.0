import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { project } from '../src/engine.ts';

const categories = ['balances', 'arrears', 'payroll', 'taxes', 'unbilledOrders'];
const options = ['none', 'cash', 'term', 'staged'];

function input() {
  return {
    baseDate: '2026-11-18',
    evaluationDate: '2026-11-19',
    snapshotVersion: 'snapshot-7',
    premise: { id: 'restock', version: 'premise-2' },
    coverage: {
      version: 'coverage-3',
      confirmations: Object.fromEntries(categories.map(key => [key, {
        snapshotVersion: 'snapshot-7', state: 'confirmed',
        confirmedOn: '2026-11-18', validThrough: '2026-11-19',
      }])),
    },
    positions: [{ accountId: 'main', balanceCents: 5_900_000, reconciled: true }],
    movements: [],
    reserveCents: 2_000_000,
    includeRescheduledReceivables: true,
    purchasePrincipalCents: 4_000_000,
    conditions: {
      cash: terms(4_000_000, [['2026-11-20', 4_000_000]]),
      term: terms(4_000_000, [['2027-01-17', 2_000_000], ['2027-02-16', 2_000_000]]),
      staged: terms(4_000_000, [['2026-11-20', 2_000_000], ['2026-12-20', 2_000_000]]),
    },
  };
}

function terms(priceCents, rows, feesCents = 0) {
  return { state: 'confirmed', priceCents, feesCents, payments: rows.map(([date, amountCents]) => ({ date, amountCents })) };
}

function movement(id, kind, amountCents, date, extra = {}) {
  return { id, kind, amountCents, dueDate: date, expectedDate: date, ...extra };
}

test('matches the independent Python oracle on each daily point and scenario summary', () => {
  const oracle = JSON.parse(execFileSync('python3', [fileURLToPath(new URL('./oracle.py', import.meta.url))], { encoding: 'utf8' }));
  const data = input();
  data.movements = [
    movement('1', 'payable', 100_000, '2026-11-20'),
    movement('2', 'payable', 600_000, '2026-11-21'),
    movement('3', 'payable', 1_000_000, '2026-11-27'),
    movement('4', 'payable', 1_080_000, '2026-11-28'),
    movement('5', 'receivable', 220_000, '2026-11-29'),
    movement('6', 'receivable', 1_300_000, '2026-12-01'),
  ];
  const result = project(data);
  assert.ok(result.scenarios, 'projects all four options');
  const actual = Object.fromEntries(options.map(option => {
    const { daily, worst, headroomCents, after } = result.scenarios[option];
    return [option, {
      daily: daily.map(({ date, balanceCents }) => [date, balanceCents]),
      worst: [worst.date, worst.balanceCents], headroom: headroomCents,
      after: after.map(({ date, amountCents }) => [date, amountCents]),
    }];
  }));
  assert.deepEqual(actual, oracle);
  assert.deepEqual(options.map(option => result.scenarios[option].classification), [
    'above-reserve', 'negative-balance', 'above-reserve', 'below-reserve',
  ]);
});

test('gate: a payable still open at cutoff stays pending without debiting day zero', () => {
  const data = input();
  data.positions[0].balanceCents = 100;
  data.reserveCents = 20;
  data.conditions = {};
  const payable = movement('cutoff-open', 'payable', 90, data.baseDate);
  data.movements = [payable];
  const open = project(data);
  assert.equal(open.scenarios.none.classification, 'inconclusive');
  assert.deepEqual(open.pending, [{ reason: 'unconfirmed-date', movement: payable, blocking: true }]);
  assert.ok(open.scenarios.none.daily.every(day => day.balanceCents === 100));

  const normalized = project({ ...data, movements: [] });
  assert.equal(normalized.scenarios.none.classification, 'above-reserve');
  assert.deepEqual(normalized.pending, []);
  const reflected = project({ ...data, movements: [{ ...payable, reflectedInOpening: true }] });
  assert.deepEqual(reflected.scenarios, normalized.scenarios);
  assert.deepEqual(reflected.pending, []);
});

test('day zero is excluded; equal reserves are exact and ties use the first day', () => {
  const data = input();
  data.positions[0].balanceCents = data.reserveCents;
  data.movements = [movement('cutoff', 'payable', 100, data.baseDate, { reflectedInOpening: true })];
  const reference = () => project(data).scenarios.none;
  assert.equal(reference().classification, 'at-reserve');
  assert.deepEqual(reference().worst, { date: '2026-11-19', balanceCents: 2_000_000 });
  assert.equal(reference().headroomCents, 0);
  data.movements.push(movement('one-cent', 'payable', 1, '2026-11-20'));
  assert.equal(reference().classification, 'below-reserve');
  assert.equal(reference().headroomCents, -1);
  assert.equal(reference().worst.date, '2026-11-20');
  data.movements[1].kind = 'receivable';
  data.movements[1].dueDate = data.movements[1].expectedDate = '2026-11-19';
  assert.equal(reference().headroomCents, 1);
});

test('all five confirmations must apply to the snapshot and evaluation date', () => {
  const data = input();
  const checks = data.coverage.confirmations;
  checks.balances.state = 'confirmed-absent';
  checks.arrears.snapshotVersion = 'old';
  checks.payroll.validThrough = '2026-11-18';
  checks.taxes.state = 'estimated';
  checks.unbilledOrders.confirmedOn = '2026-11-20';
  const result = project(data);
  assert.deepEqual(result.pending.map(({ check }) => check), categories.slice(1));
  assert.equal(result.scenarios.cash.classification, 'inconclusive');
  assert.equal(result.scenarios.term.classification, 'inconclusive');
  delete checks.balances;
  assert.deepEqual(project(data).pending.map(({ check }) => check), categories);
});

test('missing terms take priority over blocking gaps and expose no metrics', () => {
  const data = input();
  delete data.conditions.cash;
  data.positions = [];
  const result = project(data);
  assert.deepEqual(result.scenarios.cash, { classification: 'missing-conditions' });
  assert.equal(result.scenarios.none.classification, 'inconclusive');
  assert.deepEqual(result.pending, [{ reason: 'no-positions', blocking: true }]);
});

test('unassigned amounts hit only consolidation, and reconciled account transfers net to zero', () => {
  const data = input();
  data.positions = [
    { accountId: 'b', balanceCents: 200, reconciled: true },
    { accountId: 'a', balanceCents: 500, reconciled: true },
    { accountId: 'c', balanceCents: 9_000, reconciled: false },
  ];
  const date = '2026-11-19';
  data.movements = [
    movement('transfer-out', 'payable', 100, date, { accountId: 'a' }),
    movement('transfer-in', 'receivable', 100, date, { accountId: 'b' }),
    movement('unassigned', 'payable', 25, date, { accountId: '' }),
    movement('unknown', 'receivable', 700, date, { accountId: 'x' }),
    movement('unreconciled', 'receivable', 800, date, { accountId: 'c' }),
  ];
  const result = project(data);
  assert.equal(result.scenarios.none.classification, 'inconclusive');
  assert.deepEqual(result.scenarios.none.daily[0], {
    date, balanceCents: 675, accounts: [{ accountId: 'a', balanceCents: 400 }, { accountId: 'b', balanceCents: 300 }],
  });
  assert.deepEqual(result.pending.map(({ reason }) => reason), ['unreconciled-balance', 'unknown-account']);
});

test('overdue items retain amounts; only confirmed rescheduling feeds the shared flow', () => {
  const data = input();
  const due = '2026-11-17';
  const expectedDate = '2026-11-20';
  data.movements = [
    movement('confirmed-obligation', 'payable', 30, due, { expectedDate, rescheduleConfirmed: true }),
    movement('confirmed-receipt', 'receivable', 80, due, { expectedDate, rescheduleConfirmed: true }),
    movement('no-receipt-date', 'receivable', 500, due, { expectedDate, rescheduleConfirmed: false }),
    movement('overdue-obligation', 'payable', 10, due, { expectedDate: null }),
    movement('residual-not-reconciled', 'residual', 90, expectedDate, { residualReconciled: false }),
    movement('residual-payable', 'residual', 5, expectedDate, { residualReconciled: true }),
  ];
  const included = project(data);
  assert.equal(included.scenarios.none.classification, 'inconclusive');
  assert.equal(included.scenarios.none.daily[1].balanceCents, 5_900_045);
  assert.deepEqual(included.pending.map(({ reason, blocking, movement }) => [reason, blocking, movement.amountCents]), [
    ['unconfirmed-date', false, 500], ['unconfirmed-date', true, 10], ['unreconciled-residual', true, 90],
  ]);
  data.includeRescheduledReceivables = false;
  const excluded = project(data);
  for (const option of options) {
    assert.equal(included.scenarios[option].daily[1].balanceCents - excluded.scenarios[option].daily[1].balanceCents, 80);
  }
  assert.ok(excluded.pending.some(({ reason }) => reason === 'rescheduled-receivable-excluded'));
});

test('gate: confirmed absence of unbilled orders conflicts with a reconciled residual', () => {
  const data = input();
  data.positions[0].balanceCents = 100;
  data.reserveCents = 20;
  data.conditions = {};
  const date = '2026-11-20';
  data.movements = [movement('remaining-order', 'residual', 90, date, { residualReconciled: true })];
  const control = project(data);
  assert.equal(control.scenarios.none.classification, 'below-reserve');
  data.coverage.confirmations.unbilledOrders.state = 'confirmed-absent';
  const result = project(data);
  assert.equal(result.scenarios.none.classification, 'inconclusive');
  assert.deepEqual(result.pending, [{ reason: 'coverage-conflict', check: 'unbilledOrders', blocking: true }]);
  assert.deepEqual(result.scenarios.none.daily, control.scenarios.none.daily);
  assert.deepEqual(result.scenarios.none.worst, { date, balanceCents: 10 });
  assert.deepEqual(project({ ...data, movements: [] }).pending, []);
});

test('incomplete, inconsistent or past supplier schedules produce no metrics', () => {
  const data = input();
  data.evaluationDate = '2026-11-20';
  for (const candidate of [
    { state: 'pending' },
    terms(4_000_000, []),
    terms(4_000_000, [['2026-11-20', 2_000_000], ['2026-11-21', 2_000_000]]),
    terms(4_000_000, [['2026-11-20', 4_000_000]], 1),
    terms(4_000_000, [['2026-11-18', 4_000_000]]),
    terms(4_000_000, [['2026-11-19', 4_000_000]]),
  ]) {
    data.conditions.cash = candidate;
    assert.deepEqual(project(data).scenarios.cash, { classification: 'missing-conditions' });
  }
  data.conditions.cash = terms(4_000_000, [['2026-11-20', 4_000_000]]);
  assert.deepEqual(project(data).scenarios.cash.within, [{ date: '2026-11-20', amountCents: 4_000_000 }]);
});

test('gate: each purchase uses the shared principal and fees belong only to term', () => {
  const data = input();
  const date = '2026-11-20';
  data.conditions.term = terms(4_000_000, [[date, 4_000_003]], 3);
  const baseline = project(data).scenarios;
  assert.ok(baseline.cash.daily && baseline.staged.daily);
  assert.deepEqual(baseline.term.within, [{ date, amountCents: 4_000_003 }]);
  for (const [option, condition] of [
    ['cash', terms(4_000_000, [[date, 4_000_003]], 3)],
    ['staged', terms(4_000_000, [[date, 4_000_003]], 3)],
    ['term', terms(4_000_001, [[date, 4_000_004]], 3)],
    ['staged', terms(4_000_000, [[date, 3_999_999]])],
    ['term', terms(4_000_000, [[date, 4_000_002]], 3)],
  ]) {
    const conditions = { ...data.conditions, [option]: condition };
    assert.deepEqual(project({ ...data, conditions }).scenarios, {
      ...baseline, [option]: { classification: 'missing-conditions' },
    }, option);
  }
  assert.deepEqual(project({ ...data, conditions: {} }).scenarios.none, baseline.none);
});

test('payment on day 30 affects the balance; day 31 is separate', () => {
  const data = input();
  data.purchasePrincipalCents = 100;
  data.conditions.term = terms(100, [['2026-12-19', 52], ['2026-12-18', 51]], 3);
  const { daily, within, after, worst } = project(data).scenarios.term;
  assert.equal(daily[28].balanceCents, 5_900_000);
  assert.deepEqual(worst, { date: '2026-12-18', balanceCents: 5_899_949 });
  assert.deepEqual(within, [{ date: '2026-12-18', amountCents: 51 }]);
  assert.deepEqual(after, [{ date: '2026-12-19', amountCents: 52 }]);
});

test('canonical replays ignore object key order and semantic list order', () => {
  const data = input();
  data.positions.push({ accountId: 'other', balanceCents: 10, reconciled: true });
  data.movements = [
    movement('a', 'payable', 1, '2026-11-20', { expectedDate: null }),
    movement('b', 'receivable', 1, '2026-11-20', { expectedDate: null }),
  ];
  const snapshot = structuredClone(data);
  const first = project(data);
  assert.deepEqual(data, snapshot);
  assert.deepEqual(project(data), first);
  assert.match(first.inputHash, /^[0-9a-f]{64}$/);
  assert.deepEqual(first.versions, { snapshot: 'snapshot-7', coverage: 'coverage-3', premise: 'premise-2', rules: '1.1' });
  function reorder(value) {
    if (Array.isArray(value)) return value.map(reorder).reverse();
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).reverse().map(([key, child]) => [key, reorder(child)]));
    }
    return value;
  }
  assert.deepEqual(project(reorder(data)), first);
  for (const change of [
    row => { row.reserveCents++; },
    row => { row.coverage.version += '-new'; },
    row => { row.evaluationDate = '2026-11-18'; },
    row => { row.conditions.term.payments[0].date = '2027-01-18'; },
    row => { row.includeRescheduledReceivables = false; },
  ]) {
    const changed = structuredClone(data);
    change(changed);
    assert.notEqual(project(changed).inputHash, first.inputHash);
  }
});

test('gate: premise identity and immutable version travel with the calculation and hash', () => {
  const data = input();
  const first = project(data);
  assert.deepEqual(first.premise, { id: 'restock', version: 'premise-2' });
  assert.deepEqual(first.versions, { snapshot: 'snapshot-7', coverage: 'coverage-3', premise: 'premise-2', rules: '1.1' });

  const { inputHash, versions, premise, ...calculation } = first;
  for (const changed of [{ ...premise, version: 'premise-3' }, { ...premise, id: 'other-restock' }]) {
    const replay = project({ ...data, premise: changed });
    assert.notEqual(replay.inputHash, inputHash);
    assert.deepEqual(replay, {
      ...calculation, premise: changed, versions: { ...versions, premise: changed.version }, inputHash: replay.inputHash,
    });
  }
  assert.throws(() => project({ ...data, premise: { ...data.premise, id: '' } }), RangeError);
  assert.throws(() => project({ ...data, premise: { ...data.premise, version: '' } }), RangeError);
});

test('strict civil dates validate chronology and real leap days', () => {
  const data = input();
  for (const baseDate of ['2026-02-29', '2026-2-03', '2026-11-20T00:00:00Z', '9999-12-02']) {
    assert.throws(() => project({ ...data, baseDate }), RangeError);
  }
  assert.throws(() => project({ ...data, evaluationDate: '2026-11-17' }), RangeError);
  data.baseDate = '2028-02-28';
  data.evaluationDate = data.baseDate;
  data.conditions = {};
  assert.deepEqual(project(data).scenarios.none.daily.slice(0, 2).map(day => day.date), ['2028-02-29', '2028-03-01']);
});

test('cent arithmetic rejects unsafe output or malformed inputs without rounding valid sums', () => {
  const data = input();
  data.conditions = {};
  for (const reserveCents of [undefined, 0.01, -1, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => project({ ...data, reserveCents }), RangeError);
  }
  data.positions[0].balanceCents = Number.MAX_SAFE_INTEGER;
  data.movements = [movement('credit', 'receivable', 10, '2026-11-20')];
  assert.throws(() => project(data), RangeError);
  data.movements.push(movement('debit', 'payable', 11, '2026-11-20'));
  assert.equal(project(data).scenarios.none.worst.balanceCents, Number.MAX_SAFE_INTEGER - 1);
  data.conditions.term = terms(1, [['2027-01-01', 0.5]]);
  assert.throws(() => project(data), RangeError);
});

test('duplicate normalized identities are rejected instead of overwritten or counted twice', () => {
  const data = input();
  assert.throws(() => project({ ...data, positions: [...data.positions, ...data.positions] }), RangeError);
  const payable = movement('title-1', 'payable', 1, '2026-11-20');
  assert.throws(() => project({ ...data, movements: [payable, payable] }), RangeError);
  assert.equal(project({ ...data, movements: [payable, { ...payable, id: 'title-2' }] }).scenarios.none.worst.balanceCents, 5_899_998);
});

test('matches the SHA-256 of a canonical envelope independently serialized in Python', () => {
  const result = project({
    baseDate: '2026-11-18', evaluationDate: '2026-11-18', snapshotVersion: 's',
    premise: { id: 'p', version: 'v' }, purchasePrincipalCents: 1,
    coverage: { version: 'c', confirmations: {} }, positions: [], movements: [],
    reserveCents: 0, includeRescheduledReceivables: false, conditions: {},
  });
  assert.equal(result.inputHash, '3e892c6ce9bf7227805b44b22840cd3c64b73233bf71a8a6f90543c038371374');
});
