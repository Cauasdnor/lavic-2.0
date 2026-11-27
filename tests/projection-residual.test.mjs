import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { residualExercise } from '../src/import/residual-exercise.ts';
import { recordCoverage } from '../src/import/coverage.ts';
import { projectActivatedReview } from '../src/import/project.ts';

const frozen = JSON.parse(readFileSync(new URL('./fixtures/projection-residual.json', import.meta.url)));
const { source } = frozen;
const titleKey = id => [source, 'P', id, '01'];
const accountKey = JSON.stringify([source, 'A']);
const archive = (name, edit) => residualExercise(frozen, name, edit);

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
      originalCents: reuse === 'title' ? 3201 : 977, cancelledCents: reuse === 'title' ? 0 : frozen.cancelled,
      schedule: [{ date: '2024-03-04', amountCents: 200 }] } }));
    const first = input.evidence.orders[0];
    input.evidence.orders.push({ ...first, scope: { ...first.scope, orderId: 'PED-2' },
      links: reuse === 'title' ? [first.links[0]] : [], cancellations: reuse === 'title' ? [] : first.cancellations });
    refuses(input, 'unreconciled_commitment', reuse === 'title' ? /title inventory/ : /Duplicate cancellation/);
  }
});

test('the snapshot must schedule exactly the positive residual after cutoff and no later than day 30', () => {
  for (const schedule of [[], [{ date: frozen.baseDate, amountCents: 6565 }], [{ date: '2024-03-03', amountCents: 12345 }],
    [{ date: '2024-04-02', amountCents: 6565 }]]) {
    const { input } = archive('partial', rows => rows[0].value.schedule = schedule);
    refuses(input);
  }
  const { input } = archive('zero', rows => rows[0].value.schedule = [{ date: '2024-03-03', amountCents: 0 }]);
  refuses(input);
});

test('confirmed absence contradicts a positive residual without removing known cents', () => {
  const { input, snapshot, items, absent } = archive('partial');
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
