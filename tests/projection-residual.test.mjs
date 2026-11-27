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
