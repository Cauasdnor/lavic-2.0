import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { activateBatch, reviewActivation } from '../src/import/activate.ts';
import { recordCoverage } from '../src/import/coverage.ts';
import { projectActivatedReview } from '../src/import/project.ts';

const frozen = JSON.parse(readFileSync(new URL('./fixtures/projection-residual.json', import.meta.url)));
const { companyId, baseDate, source, converted, cancelled } = frozen;
const orderId = 'PED';
const titleKey = id => [source, 'P', id, '01'];
const accountKey = JSON.stringify([source, 'A']);
const company = { synthetic: true, companyId };
const origin = { source, batchId: 'carteira-arquivada', baseDate, line: 2 };
const proof = { confirmedBy: 'QA-sintetico', confirmedOn: baseDate, validThrough: '2024-03-09' };
const absent = { state: 'confirmed-absent', ...proof };
const items = { balances: { state: 'confirmed', amountCents: 20000, ...proof }, arrears: absent,
  payroll: absent, taxes: absent, unbilledOrders: { state: 'confirmed', amountCents: 6565, ...proof } };

function archive(name, edit = () => {}) {
  const { assumed, open, reflected, schedule } = structuredClone(frozen.cases[name]);
  const title = (index, openCents) => ({ kind: 'TITULO', origin: { ...origin, line: index + 3 }, value: {
    direction: 'P', id: `FAT-${index}`, installment: '01', dueDate: reflected ? baseDate : '2024-03-03',
    originalCents: converted[index], openCents, accountId: 'A', expectedDate: null, orderId, category: null,
  } });
  const current = { ...company, version: 'carteira-original', coverageVersion: null, positions: [
    { kind: 'COMPROMISSO', origin, value: { id: orderId, originalCents: assumed, cancelledCents: cancelled, schedule } },
    title(0, open), title(1, 0),
  ] };
  edit(current.positions);
  const incoming = { ...company, batchId: 'lote-sintetico-a', bytes: new TextEncoder().encode(frozen.batchCsv) };
  const review = reviewActivation(current, incoming);
  assert.equal(review.status, 'reviewable', review.reason);
  const approval = { approved: true, reviewId: review.reviewId };
  const activated = activateBatch(current, incoming, approval);
  assert.equal(activated.status, 'activated', activated.reason);
  const { snapshot } = activated;
  const snapshotVersion = snapshot.version;
  const scope = { companyId, snapshotVersion, baseDate };
  const coverage = recordCoverage(snapshot, name === 'zero' ? { ...items, unbilledOrders: absent } : items);
  const input = { current, incoming, approval, ...scope, evaluationDate: baseDate, coverage, coverageVersion: coverage.version,
    evidence: { ...scope, reconciledAccounts: [[source, 'A']], ...(reflected && { titles: [
      { title: titleKey('FAT-0'), state: 'reflected-in-opening', date: baseDate },
    ] }), orders: [{ source, scope: { ...scope, orderId }, state: 'complete', links: [
      { title: titleKey('FAT-0'), state: 'confirmed', convertedCents: converted[0], openCents: open },
      { title: titleKey('FAT-1'), state: 'confirmed', convertedCents: converted[1], openCents: 0 },
    ], cancellations: [{ id: 'CANCEL-1', state: 'confirmed', amountCents: cancelled,
      confirmedOn: baseDate, confirmedBy: proof.confirmedBy }] }] },
    premise: { id: 'reserva-sintetica', version: 'v1', reserveCents: 2000, includeRescheduledReceivables: false },
    scenario: { purchasePrincipalCents: 1000, conditions: { cash: { state: 'confirmed', priceCents: 1000,
      feesCents: 0, payments: [{ date: '2024-03-05', amountCents: 1000 }] } } },
  };
  return { input, snapshot };
}

function projected(input) {
  const result = projectActivatedReview(input);
  assert.equal(result.status, 'projected', result.message);
  return result;
}

function checkSeries(projection, name) {
  for (const [index, option] of ['none', 'cash'].entries()) {
    const ledger = frozen.cases[name].segments.flatMap(([days, none, cash, account]) =>
      Array.from({ length: days }, () => ({ balanceCents: index === 0 ? none : cash,
        accounts: [{ accountId: accountKey, balanceCents: account }] })));
    assert.equal(ledger.length, 30);
    assert.deepEqual(projection.scenarios[option].daily, frozen.dates.map((date, i) => ({ date, ...ledger[i] })));
  }
}

for (const name of Object.keys(frozen.cases)) {
  test(`archived ${name} case agrees with the independent daily ledger`, () => {
    const { input } = archive(name);
    const expectedInput = structuredClone(input);
    const result = projected(input);
    assert.deepEqual(result.projection.pending, []);
    assert.equal(result.projection.scenarios.none.classification, 'above-reserve');
    checkSeries(result.projection, name);
    assert.deepEqual(input, expectedInput);
    assert.deepEqual(projected(structuredClone(input)), result);
  });
}

function refuses(input, reason = 'unreconciled_commitment', message) {
  const result = projectActivatedReview(input);
  assert.equal(result.status, 'refused');
  assert.equal(result.reason, reason);
  if (message) assert.match(result.message, message);
  assert.deepEqual(Object.keys(result).sort(), ['message', 'reason', 'status']);
}

test('order attestations are complete, unique and pinned to the approved snapshot', () => {
  for (const edit of [
    evidence => delete evidence.orders,
    evidence => evidence.orders.push(structuredClone(evidence.orders[0])),
    evidence => evidence.orders[0].state = 'incomplete',
    evidence => evidence.orders[0].scope.companyId = 'other',
    evidence => evidence.orders[0].scope.snapshotVersion = 'other',
    evidence => evidence.orders[0].scope.baseDate = '2024-03-01',
    evidence => evidence.orders[0].scope.orderId = 'other',
    evidence => evidence.orders[0].source = 'other',
    evidence => evidence.orders.push({ ...evidence.orders[0], scope: { ...evidence.orders[0].scope, orderId: 'other' } }),
  ]) {
    const { input } = archive('partial');
    edit(input.evidence);
    refuses(input);
  }
  const { input } = archive('partial');
  input.approval.reviewId = 'stale';
  refuses(input, 'activation_refused', /stale_approval/);
});

test('attested title and cancellation amounts must match even when residual cents still reconcile', () => {
  for (const edit of [
    order => order.links[0].openCents = 0,
    order => { order.links[0].convertedCents++; order.links[1].convertedCents--; },
    order => order.links[0].title[3] = '02',
    order => order.links[0].title[0] = 'other',
    order => order.links[1].title = order.links[0].title,
    order => order.links.pop(),
    order => order.cancellations[0].state = 'pending',
    order => order.cancellations.push(structuredClone(order.cancellations[0])),
  ]) {
    const { input } = archive('partial');
    edit(input.evidence.orders[0]);
    refuses(input);
  }
  const { input } = archive('partial', rows => rows[0].value.cancelledCents++);
  refuses(input, 'unreconciled_commitment', /Cancelled amount/);
});

test('an already linked title or cancellation cannot be reused by another order', () => {
  for (const reuse of ['title', 'cancellation']) {
    const { input } = archive('partial', rows => rows.push({ ...rows[0], value: { id: 'PED-2',
      originalCents: reuse === 'title' ? 3201 : 977, cancelledCents: reuse === 'title' ? 0 : cancelled,
      schedule: [{ date: '2024-03-04', amountCents: 200 }] } }));
    const first = input.evidence.orders[0];
    input.evidence.orders.push({ ...first, scope: { ...first.scope, orderId: 'PED-2' },
      links: reuse === 'title' ? [first.links[0]] : [], cancellations: reuse === 'title' ? [] : first.cancellations });
    refuses(input, 'unreconciled_commitment', reuse === 'title' ? /title inventory/ : /Duplicate cancellation/);
  }
});

test('the snapshot must schedule exactly the positive residual after cutoff and no later than day 30', () => {
  for (const schedule of [[], [{ date: baseDate, amountCents: 6565 }], [{ date: '2024-03-03', amountCents: 12345 }],
    [{ date: '2024-04-02', amountCents: 6565 }]]) {
    const { input } = archive('partial', rows => rows[0].value.schedule = schedule);
    refuses(input);
  }
  const { input } = archive('zero', rows => rows[0].value.schedule = [{ date: '2024-03-03', amountCents: 0 }]);
  refuses(input);
});

test('confirmed absence contradicts a positive residual without removing known cents', () => {
  const { input, snapshot } = archive('partial');
  const coverage = recordCoverage(snapshot, { ...items, unbilledOrders: absent });
  const { projection } = projected({ ...input, coverage, coverageVersion: coverage.version });
  assert.deepEqual(projection.pending, [{ reason: 'coverage-conflict', check: 'unbilledOrders', blocking: true }]);
  for (const option of ['none', 'cash']) assert.equal(projection.scenarios[option].classification, 'inconclusive');
  checkSeries(projection, 'partial');
});

test('a linked cutoff payable without opening proof still blocks a conclusion', () => {
  const { input } = archive('reflected');
  delete input.evidence.titles;
  const { projection } = projected(input);
  assert.equal(projection.scenarios.none.classification, 'inconclusive');
  assert.equal(projection.pending.length, 1);
  assert.equal(projection.pending[0].reason, 'unconfirmed-date');
  assert.equal(projection.pending[0].movement.id, JSON.stringify(titleKey('FAT-0')));
  checkSeries(projection, 'reflected');
});
