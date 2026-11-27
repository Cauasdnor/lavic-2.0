import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { activateBatch, reviewActivation } from '../src/import/activate.ts';
import { recordCoverage } from '../src/import/coverage.ts';
import { projectActivatedReview } from '../src/import/project.ts';

const fixture = name => readFileSync(new URL(`./fixtures/projection-review.${name}`, import.meta.url));
const csv = fixture('csv').toString();
const expected = JSON.parse(fixture('expected.json'));
const baseDate = '2024-03-02';
const source = 'ERP-sintetico';
const company = { synthetic: true, companyId: 'empresa-projecao-sintetica' };
const empty = { ...company, version: 'retrato-inicial', coverageVersion: null, positions: [] };
const proof = { confirmedBy: 'QA-sintetico', confirmedOn: baseDate, validThrough: '2024-03-09' };
const absent = { state: 'confirmed-absent', ...proof };
const items = { balances: { state: 'confirmed', amountCents: 12003, ...proof }, arrears: absent,
  payroll: { state: 'confirmed', amountCents: 7564, ...proof }, taxes: absent, unbilledOrders: absent };

function archived(text = csv, current = empty, batchId = 'projecao-01') {
  const incoming = { synthetic: true, companyId: current.companyId, batchId, bytes: new TextEncoder().encode(text) };
  const review = reviewActivation(current, incoming);
  assert.equal(review.status, 'reviewable', review.reason);
  const approval = { approved: true, reviewId: review.reviewId };
  const activated = activateBatch(current, incoming, approval);
  assert.equal(activated.status, 'activated');
  const { snapshot } = activated;
  const coverage = recordCoverage(snapshot, items);
  const input = { current, incoming, approval, companyId: snapshot.companyId, snapshotVersion: snapshot.version,
    baseDate, evaluationDate: baseDate, coverageVersion: coverage.version, coverage,
    evidence: { companyId: snapshot.companyId, snapshotVersion: snapshot.version,
      baseDate, reconciledAccounts: [[source, 'A'], [source, 'B']] },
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

function refused(input, reason) {
  const result = projectActivatedReview(input);
  assert.equal(result.status, 'refused');
  assert.equal(result.reason, reason);
  assert.ok(result.message.trim());
  assert.ok(!Object.hasOwn(result, 'projection'));
}

test('approved synthetic review matches the independent 30-day ledger in whole cents', () => {
  const { input } = archived();
  const { projection, coverage } = projected(input);
  assert.equal(coverage.status, 'complete');
  assert.equal(projection.inputHash, '155df34ca996cb252f72f1edebfffe9eda8893ca77e6bca247b4fd5c42c3a996');
  assert.deepEqual(projection.versions, { snapshot: input.snapshotVersion, coverage: input.coverageVersion,
    premise: 'v1', rules: '1.1' });
  assert.deepEqual(projection.pending, []);
  for (const option of ['none', 'cash']) {
    const scenario = projection.scenarios[option];
    const cents = expected.segments.flatMap(segment => Array(segment.days).fill(segment[option]));
    const accounts = expected.segments.flatMap(segment => Array(segment.days).fill(expected.accounts.map(
      (id, index) => ({ accountId: JSON.stringify([source, id]), balanceCents: segment.accounts[index] }))));
    assert.deepEqual(scenario.daily, expected.dates.map((date, index) => ({ date, balanceCents: cents[index], accounts: accounts[index] })));
    assert.deepEqual(scenario.worst, expected.worst[option]);
    assert.equal(scenario.headroomCents, expected.headroom[option]);
    assert.equal(scenario.classification, 'negative-balance');
  }
});

const withCoverage = (input, coverage) => ({ ...input, coverage, coverageVersion: coverage?.version ?? null });

test('incomplete checklist evidence preserves every known cent without a conclusion', () => {
  const { input, snapshot } = archived();
  const complete = projected(input).projection.scenarios.none.daily;
  const estimated = recordCoverage(snapshot, { ...items, taxes: { state: 'estimated', amountCents: 9999 } });
  const future = recordCoverage(snapshot, { ...items, taxes: { ...absent, confirmedOn: '2024-03-03' } });
  for (const [candidate, check, category] of [
    [withCoverage(input, undefined), 'balances', 'missing'],
    [withCoverage(input, estimated), 'taxes', 'estimated'],
    [withCoverage(input, future), 'taxes', 'pending'],
    [{ ...input, evaluationDate: '2024-03-10' }, 'taxes', 'expired'],
  ]) {
    const { projection, coverage } = projected(candidate);
    assert.equal(coverage.status, 'partial');
    assert.ok(coverage[category].includes(check));
    assert.ok(projection.pending.some(item => item.reason === 'coverage' && item.check === check && item.blocking));
    assert.equal(projection.versions.coverage, candidate.coverageVersion ?? 'unconfirmed');
    assert.equal(projection.scenarios.none.classification, 'inconclusive');
    assert.deepEqual(projection.scenarios.none.daily, complete);
  }
  assert.equal(projected({ ...input, evaluationDate: proof.validThrough }).coverage.status, 'complete');
});

test('wrong company, successor, activation bytes, cutoff and coverage archive refuse', () => {
  const { input } = archived();
  refused({ ...input, companyId: 'outra' }, 'snapshot_mismatch');
  refused({ ...input, snapshotVersion: empty.version }, 'snapshot_mismatch');
  refused({ ...input, baseDate: '2024-03-01' }, 'cutoff_mismatch');
  refused({ ...input, approval: undefined }, 'activation_refused');
  refused({ ...input, evaluationDate: '2024-03-01' }, 'invalid_projection');
  refused({ ...input, evaluationDate: '2024-04-31' }, 'invalid_projection');
  refused({ ...input, incoming: { ...input.incoming, bytes: new TextEncoder().encode(`${csv}\n`) } }, 'activation_refused');
  refused({ ...input, coverage: undefined }, 'coverage_mismatch');
  refused(withCoverage(input, archived(csv, empty, 'outro-lote').input.coverage), 'coverage_mismatch');
  refused(withCoverage(input, archived(csv, { ...empty, companyId: 'outra' }).input.coverage), 'coverage_mismatch');
  refused({ ...input, coverage: { ...input.coverage, items: { ...items, payroll: absent } } }, 'coverage_mismatch');
});

test('unchanged carried balances use their actual dates, not the new batch header', () => {
  const { snapshot } = archived();
  const accountOnly = 'LOTE;v0;ERP-sintetico;2024-03-03;QA;CONTA;A,B\nCONTA;A;Caixa A;100,01;2024-03-02';
  const { input } = archived(accountOnly, snapshot, 'projecao-02');
  refused(input, 'cutoff_mismatch');
  refused({ ...input, baseDate: '2024-03-03', evaluationDate: '2024-03-03',
    evidence: { ...input.evidence, baseDate: '2024-03-03' } }, 'no_reconciled_balance');
});

test('a stale or unattested balance cannot affect opening cash or support a conclusion', () => {
  const stale = archived(csv.replace('20,02;2024-03-02', '20,02;2024-03-01')).input;
  const { input } = archived();
  for (const candidate of [stale, { ...input, evidence: { ...input.evidence, reconciledAccounts: [[source, 'A']] } }]) {
    const { projection } = projected(candidate);
    assert.equal(projection.scenarios.none.classification, 'inconclusive');
    assert.equal(projection.scenarios.none.daily[0].balanceCents, 4996);
    assert.equal(projection.scenarios.none.daily[0].accounts.length, 1);
    assert.ok(projection.pending.some(item => item.reason === 'unreconciled-balance' && item.blocking));
  }
  refused({ ...input, evidence: { ...input.evidence, reconciledAccounts: [] } }, 'no_reconciled_balance');
  refused({ ...input, evidence: { ...input.evidence, reconciledAccounts: [[source, 'A'], ['outra-fonte', 'B']] } }, 'invalid_evidence');
  refused({ ...input, evidence: undefined }, 'invalid_evidence');
});

test('balance attestations are pinned to the company, snapshot and cutoff', () => {
  const { input } = archived();
  for (const change of [{ companyId: 'outra' }, { snapshotVersion: empty.version }, { baseDate: '2024-03-01' }]) {
    refused({ ...input, evidence: { ...input.evidence, ...change } }, 'invalid_evidence');
  }
});

test('a carried title with impossible or future origin cannot enter the projection', () => {
  const prior = archived().snapshot.positions.find(row => row.kind === 'TITULO');
  for (const originDate of ['2024-02-30', '2024-03-03']) {
    const title = { ...prior, value: { ...prior.value, id: 'herdado', accountId: null },
      origin: { ...prior.origin, baseDate: originDate } };
    refused(archived(csv, { ...empty, positions: [title] }).input, 'ambiguous_position');
  }
});

test('an overdue contractual or unconfirmed proposed date does not move an open payable', () => {
  const title = [source, 'P', 'atrasado', '01'];
  for (const date of ['', '2024-03-03']) {
    const { input } = archived(`${csv.trimEnd()}\nTITULO;P;atrasado;01;2024-03-01;10;10;A;${date};;`);
    const { projection } = projected(input);
    assert.equal(projection.scenarios.none.daily[0].balanceCents, 8001);
    assert.equal(projection.scenarios.none.classification, 'inconclusive');
    assert.ok(projection.pending.some(item => item.reason === 'unconfirmed-date' && item.blocking));
    if (!date) continue;
    const confirmed = { ...input, evidence: { ...input.evidence, titles: [{ title, state: 'reschedule-confirmed', date }] } };
    assert.equal(projected(confirmed).projection.scenarios.none.daily[0].balanceCents, 7001);
    confirmed.evidence.titles[0].date = '2024-03-04';
    refused(confirmed, 'invalid_evidence');
  }
});

test('cutoff payable blocks unless proved reflected; a carried zero-open title stays out', () => {
  const initial = archived();
  const oldTitle = initial.snapshot.positions.find(row => row.kind === 'TITULO');
  const closed = { ...oldTitle, value: { ...oldTitle.value, id: 'fechado', openCents: 0 } };
  const { input } = archived(`${csv.trimEnd()}\nTITULO;P;corte;01;2024-03-02;6;6;A;;;`,
    { ...empty, positions: [closed] });
  const open = projected(input).projection;
  assert.equal(open.scenarios.none.classification, 'inconclusive');
  assert.equal(open.pending.length, 1);
  assert.equal(open.pending[0].movement.id, JSON.stringify([source, 'P', 'corte', '01']));
  const titles = [{ title: [source, 'P', 'corte', '01'], state: 'reflected-in-opening', date: baseDate }];
  const reflected = projected({ ...input, evidence: { ...input.evidence, titles } }).projection;
  assert.deepEqual(reflected.pending, []);
  assert.deepEqual(reflected.scenarios.none.daily, open.scenarios.none.daily);
  assert.equal(reflected.scenarios.none.classification, 'negative-balance');
});

test('commitments, carried links and dangling account references are refused', () => {
  const withOrder = csv.replace('CONTA,TITULO;', 'CONTA,TITULO,COMPROMISSO;');
  refused(archived(`${withOrder.trimEnd()}\nCOMPROMISSO;PED;10;;2024-03-04:10`).input, 'unreconciled_commitment');
  const initial = archived();
  const oldTitle = initial.snapshot.positions.find(row => row.kind === 'TITULO');
  const carried = { ...oldTitle, origin: { ...oldTitle.origin, source: 'outro-ERP' }, value: { ...oldTitle.value, orderId: 'PED' } };
  refused(archived(csv, { ...empty, positions: [carried] }).input, 'unreconciled_commitment');
  refused(archived(csv, { ...empty, positions: [{ ...carried, value: { ...carried.value, orderId: null } }] }).input,
    'ambiguous_position');
});

test('archived replay is unchanged by newer coverage; changing only the premise version changes the hash', () => {
  const { input, snapshot } = archived();
  const freeze = value => {
    if (value && typeof value === 'object' && !ArrayBuffer.isView(value)) {
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
  };
  const before = structuredClone(input);
  freeze(input);
  const first = projected(input);
  const replacement = recordCoverage(snapshot, { ...items, taxes: { state: 'not-informed' } }, input.coverage);
  assert.notEqual(projected(withCoverage(input, replacement)).projection.inputHash, first.projection.inputHash);
  assert.deepEqual(projected(structuredClone(input)), first);
  assert.deepEqual(input, before);
  const amended = projected({ ...input, premise: { ...input.premise, version: 'v2' } }).projection;
  assert.notEqual(amended.inputHash, first.projection.inputHash);
  assert.equal(amended.versions.premise, 'v2');
  assert.deepEqual(amended.scenarios, first.projection.scenarios);
});
