import assert from 'node:assert/strict';
import test from 'node:test';
import { activateBatch, reviewActivation } from '../src/import/activate.ts';

const company = { synthetic: true, companyId: 'empresa-sintetica' };
const current = { ...company, version: 'retrato-01', coverageVersion: 'cobertura-01', positions: [] };
const header = 'LOTE;v0;ERP-sintetico;2024-03-02;QA;CONTA,TITULO,COMPROMISSO;A';
const account = 'CONTA;A;Caixa A;25;2024-03-02';
const title = (id, open = '10', order = '') => `TITULO;P;${id};01;2024-03-10;10;${open};A;;${order};`;
const batch = (...rows) => ({ ...company, batchId: 'lote-02', bytes: Buffer.from([header, ...rows].join('\n')) });
const reviewed = batch(account, title('novo'));

function approval(snapshot = current, incoming = reviewed) {
  const review = reviewActivation(snapshot, incoming);
  assert.equal(review.status, 'reviewable');
  return { approved: true, reviewId: review.reviewId };
}

test('an approved review creates a versioned snapshot without inheriting confirmed coverage', () => {
  const result = activateBatch(current, reviewed, approval());
  assert.equal(result.status, 'activated');
  assert.notEqual(result.snapshot.version, current.version);
  assert.equal(result.snapshot.previousVersion, current.version);
  assert.equal(result.snapshot.coverageVersion, null);
  assert.equal(result.snapshot.coverageStatus, 'unconfirmed');
  assert.deepEqual(result.snapshot.positions.map(({ kind, value, origin }) => [kind, value.id, origin]), [
    ['CONTA', 'A', { source: 'ERP-sintetico', batchId: 'lote-02', baseDate: '2024-03-02', line: 2 }],
    ['TITULO', 'novo', { source: 'ERP-sintetico', batchId: 'lote-02', baseDate: '2024-03-02', line: 3 }],
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
  assert.deepEqual(activateBatch(current, reviewed, approval()), result);
});

const refused = reason => ({ status: 'refused', reason });

test('a reviewed batch needs a separate explicit affirmative decision', () => {
  const { reviewId } = approval();
  for (const decision of [undefined, {}, { reviewId }, { approved: false, reviewId }, { approved: true }]) {
    assert.deepEqual(activateBatch(current, reviewed, decision), refused('approval_required'));
  }
});

test('approval binds exact bytes, decoding, batch ID, company, and the actual snapshot', () => {
  const decision = JSON.parse(JSON.stringify(approval()));
  const changed = [
    [{ ...current, version: 'retrato-02' }, reviewed],
    [{ ...current, coverageVersion: 'cobertura-02' }, reviewed],
    [{ ...current, positions: activateBatch(current, reviewed, decision).snapshot.positions }, reviewed],
    [current, batch(account, title('outra-identidade'))],
    [current, batch(account.replace(';25;', ';26;'), title('novo'))],
    [current, { ...reviewed, bytes: Buffer.concat([reviewed.bytes, Buffer.from('\n')]) }],
    [current, { ...reviewed, encoding: 'windows-1252' }],
    [current, { ...reviewed, batchId: 'lote-alternativo' }],
    [{ ...current, companyId: 'outra-sintetica' }, { ...reviewed, companyId: 'outra-sintetica' }],
  ];
  for (const [snapshot, incoming] of changed) {
    assert.deepEqual(activateBatch(snapshot, incoming, decision), refused('stale_approval'));
  }
});

const seeded = (...rows) => {
  const incoming = batch(...rows);
  return activateBatch(current, incoming, approval(current, incoming)).snapshot;
};

function assertRefused(snapshot, incoming, reason) {
  assert.deepEqual(reviewActivation(snapshot, incoming), refused(reason));
  assert.deepEqual(activateBatch(snapshot, incoming, approval()), refused(reason));
}

test('non-synthetic context or a mismatched company exposes no review or snapshot', () => {
  assertRefused(current, { ...reviewed, companyId: 'outra-sintetica' }, 'invalid_context');
  assertRefused({ ...current, synthetic: false }, reviewed, 'invalid_context');
  assertRefused(current, { ...reviewed, synthetic: undefined }, 'invalid_context');
});

test('blocked but partly readable CSV does not yield an activation review', () => {
  assertRefused(current, batch(account, 'TITULO;incompleto'), 'blocked_batch');
});

test('every rejected or pending row blocks activation, including rows with no identity', () => {
  for (const incoming of [batch(account, title('1E10')), batch(account, title('valor', 'inválido')),
    batch(title('conta-desconhecida')), batch(account, account), batch(account, 'TOTAL;25')]) {
    assertRefused(current, incoming, 'unresolved_row');
  }
  assertRefused(current, batch(), 'empty_batch');
});

test('duplicate prior identity and possible in-scope title disappearance block activation', () => {
  const prior = seeded(account, title('em-aberto'));
  assertRefused(prior, batch(account), 'unresolved_difference');
  assertRefused({ ...prior, positions: [...prior.positions, prior.positions[0]] },
    batch(account, title('em-aberto')), 'unresolved_difference');
});

test('a reduced or newly closed open balance cannot be activated as an ordinary change', () => {
  const prior = seeded(account, title('em-aberto'));
  assertRefused(prior, batch(account, title('em-aberto', '9')), 'settlement_requires_review');
  assertRefused(prior, batch(account, title('em-aberto', '0')), 'settlement_requires_review');
  assertRefused(current, batch(account, title('fechado', '0')), 'settlement_requires_review');
});

test('new linkage, removal of linkage and changes affecting a carried linked title are refused', () => {
  const order = 'COMPROMISSO;PED;10;;2024-03-10:10';
  assertRefused(current, batch(account, title('novo', '10', 'PED'), order), 'link_requires_review');
  const original = seeded(account, title('vinculado'), order);
  const prior = { ...original, positions: original.positions.map(position => position.kind === 'TITULO'
    ? { ...position, value: { ...position.value, orderId: 'PED' } } : position) };
  assertRefused(prior, batch(account, title('vinculado'), order), 'link_requires_review');
  const orderOnly = { ...reviewed, bytes: Buffer.from([
    'LOTE;v0;ERP-sintetico;2024-03-02;QA;COMPROMISSO;-', order.replace('03-10:10', '03-11:10'),
  ].join('\n')) };
  assertRefused(prior, orderOnly, 'link_requires_review');
});

test('activation updates only reviewed changes and retains original positions and provenance', () => {
  const original = seeded(account, title('prazo'), 'COMPROMISSO;PED;10;;2024-03-10:10');
  const [oldAccount, oldTitle, oldOrder] = original.positions;
  const outside = { ...oldTitle, origin: { ...oldTitle.origin, source: 'outro-ERP-sintetico' } };
  const absentBalance = { ...oldAccount, value: { ...oldAccount.value, id: 'B' } };
  const freeze = value => {
    if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
    return value;
  };
  const snapshot = freeze({ ...original, positions: [...original.positions, outside, absentBalance] });
  const incoming = { ...batch(account, title('prazo').replace('03-10', '03-12'), title('novo')),
    batchId: 'lote-03' };
  incoming.bytes = Buffer.from(incoming.bytes.toString().replace(';A\n', ';A,B\n'));
  const before = structuredClone(snapshot);
  const bytes = Buffer.from(incoming.bytes);
  const decision = approval(snapshot, incoming);
  const activated = activateBatch(snapshot, incoming, decision);
  assert.equal(activated.status, 'activated');
  const [keptAccount, changedTitle, keptOrder, keptOutside, keptBalance, addedTitle] = activated.snapshot.positions;
  assert.deepEqual([keptAccount, keptOrder, keptOutside, keptBalance], [oldAccount, oldOrder, outside, absentBalance]);
  assert.deepEqual(changedTitle, { ...oldTitle, value: { ...oldTitle.value, dueDate: '2024-03-12' },
    origin: { source: 'ERP-sintetico', batchId: 'lote-03', baseDate: '2024-03-02', line: 3 } });
  assert.equal(addedTitle.value.id, 'novo');
  assert.equal(addedTitle.origin.line, 4);
  keptAccount.value.balanceCents = 0;
  assert.deepEqual(snapshot, before);
  assert.deepEqual(incoming.bytes, bytes);
  assert.deepEqual(activateBatch(activated.snapshot, incoming, decision), refused('stale_approval'));
});
