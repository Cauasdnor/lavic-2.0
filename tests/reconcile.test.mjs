import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { previewCsv } from '../src/import/csv.ts';
import { reconcileBatch } from '../src/import/reconcile.ts';

const fixture = name => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const parse = text => previewCsv(Buffer.from(text), { includeRejectedIdentity: true });
const company = { companyId: 'empresa-sintetica', synthetic: true };
const original = parse(fixture('reconcile-before.csv'));
const priorPositions = original.rows.filter(row => row.state === 'aceito' && row.value).map(row => ({
  kind: row.kind, value: row.value,
  origin: { source: original.batch.source, baseDate: original.batch.baseDate, batchId: 'lote-01', line: row.line },
}));
priorPositions.push({ kind: 'TITULO', value: { ...priorPositions[6].value, id: 'novo', accountId: 'A' },
  origin: { source: 'outro-ERP-sintetico', baseDate: '2024-02-01', batchId: 'outro-lote', line: 8 } });
const previous = { ...company, positions: priorPositions };
const incoming = preview => ({ ...company, batchId: 'lote-02', preview });
const current = parse(fixture('reconcile-incoming.csv'));
const compare = (preview = current, positions = previous) => reconcileBatch(positions, incoming(preview));

test('synthetic comparison matches the frozen statuses, identities and source lines', () => {
  const result = compare();
  assert.equal(result.status, 'reviewable');
  assert.deepEqual(result.differences.map(({ identity, status, before, after, lines }) => [
    identity.slice(1), status, before.map(position => position.origin.line), after?.origin.line ?? null, lines,
  ]), JSON.parse(fixture('reconcile.expected.json')));
  const change = result.differences.find(entry => entry.identity.includes('alterado'));
  assert.deepEqual([change.before[0].value.dueDate, change.before[0].value.openCents], ['2024-03-01', 500]);
  assert.deepEqual([change.after.value.dueDate, change.after.value.openCents], ['2024-03-04', 300]);
  assert.deepEqual(change.after.origin, { source: 'ERP-sintetico', baseDate: '2024-03-02', batchId: 'lote-02', line: 4 });
  for (const entry of result.differences) {
    assert.equal(entry.identity[0], company.companyId);
    for (const position of entry.before) assert.deepEqual(position, priorPositions.find(old =>
      old.origin.source === position.origin.source && old.origin.line === position.origin.line));
  }
});

const header = 'LOTE;v0;ERP-sintetico;2024-03-02;QA';
const onlyTitles = `${header};TITULO;A`;
const accountA = 'CONTA;A;Caixa A;25;2024-03-02';
const title = (id, direction = 'P', installment = '01', account = '') =>
  `TITULO;${direction};${id};${installment};2024-03-01;10;5;${account};;;`;
const previewOf = (...rows) => parse(rows.join('\n'));
const diffFor = (result, id, source = 'ERP-sintetico') => result.differences.find(entry =>
  entry.identity[1] === source && (entry.identity[2] === 'TITULO' ? entry.identity[4] : entry.identity[3]) === id);

test('an unidentifiable rejected title suppresses absence only in the declared title scope', () => {
  const result = compare(previewOf(onlyTitles, title('1E10'), title('novo')));
  assert.deepEqual(result.diagnostics.rows[1], { line: 2, kind: 'TITULO', state: 'rejeitado', reason: 'id_invalido' });
  assert.equal(diffFor(result, 'sumiu').reason, 'titulo_sem_identidade');
  assert.equal(diffFor(result, 'sumiu').after, null);
  assert.equal(diffFor(result, 'sumiu').before[0].value.openCents, 500);
  assert.equal(diffFor(result, 'outra-conta').reason, 'fora_escopo');
  assert.equal(diffFor(result, 'novo', 'outro-ERP-sintetico').reason, 'fora_escopo');
  assert.equal(diffFor(result, 'novo').status, 'novo');
});

test('legacy inventory without rejection identities fails conservatively on title absence', () => {
  const result = compare(previewCsv(fixture('reconcile-incoming.csv')));
  assert.equal(diffFor(result, 'sumiu').status, 'preservado');
  assert.equal(diffFor(result, 'rejeitado').after, null);
});

test('missing accounts, commitments, unassigned titles and zero-open titles do not infer settlement', () => {
  const zero = previous.positions.find(position => position.value.id === 'sumiu');
  const prior = { ...previous, positions: [...previous.positions,
    { ...zero, value: { ...zero.value, id: 'zerado', openCents: 0 } }] };
  const result = compare(previewOf(`${header};CONTA,TITULO,COMPROMISSO;A`, 'COMPROMISSO;;9;;2024-03-10:9'), prior);
  for (const id of ['A', 'PED', 'sem-conta', 'zerado']) {
    assert.equal(diffFor(result, id).reason, 'ausencia_nao_conclusiva');
    assert.equal(diffFor(result, id).after, null);
  }
  assert.equal(diffFor(result, 'sumiu').status, 'baixado?');
  for (const scope of ['TITULO;-', 'COMPROMISSO;A']) {
    assert.equal(diffFor(compare(previewOf(`${header};${scope}`)), 'sumiu').reason, 'fora_escopo');
  }
});

test('an accepted collision cannot move a title from an account outside the declared scope', () => {
  const result = compare(previewOf(`${header};CONTA,TITULO;A`, accountA, title('outra-conta', 'P', '01', 'A')));
  const entry = diffFor(result, 'outra-conta');
  assert.equal(entry.status, 'pendente');
  assert.equal(entry.reason, 'posicao_anterior_fora_escopo');
  assert.equal(entry.before[0].value.accountId, 'B');
  assert.equal(entry.after, null);
  assert.deepEqual(entry.lines, [3]);
});

test('direction and exact installment distinguish titles with identical dates and cents', () => {
  const result = compare(previewOf(`${header};CONTA,TITULO;A`, accountA,
    title('igual', 'P', '01', 'A'), title('igual', 'R', '01', 'A'), title('igual', 'P', '1', 'A')));
  assert.deepEqual(result.differences.filter(entry => entry.identity[4] === 'igual').map(entry =>
    [entry.identity.slice(3), entry.status]), [[['P', 'igual', '01'], 'inalterado'],
    [['R', 'igual', '01'], 'novo'], [['P', 'igual', '1'], 'novo']]);
});

test('ambiguous prior identity keeps both originals, even with a single accepted new row', () => {
  const old = previous.positions.find(position => position.value.id === 'igual');
  const duplicate = { ...old, origin: { ...old.origin, line: 99 } };
  const result = compare(current, { ...previous, positions: [...previous.positions, duplicate] });
  const entry = diffFor(result, 'igual');
  assert.deepEqual(entry.before, [old, duplicate]);
  assert.equal(entry.status, 'pendente');
  assert.equal(entry.after, null);
});

test('structurally blocked batch exposes safe diagnostics but never differences', () => {
  const preview = previewOf(onlyTitles, title('novo'), 'TITULO;incompleto');
  assert.deepEqual(compare(preview), { status: 'blocked', differences: null, diagnostics: {
    issues: [{ line: 3, reason: 'colunas_invalidas' }],
    rows: [{ line: 1, kind: 'LOTE', state: 'aceito', reason: 'ok' },
      { line: 2, kind: 'TITULO', state: 'aceito', reason: 'ok' },
      { line: 3, kind: 'TITULO', state: 'rejeitado', reason: 'colunas_invalidas' }],
  } });
});

test('missing synthetic affirmation and mismatched company refuse comparison without exposing positions', () => {
  for (const [prior, next] of [
    [{ ...previous, synthetic: undefined }, incoming(current)],
    [previous, { ...incoming(current), synthetic: false }],
    [previous, { ...incoming(current), companyId: 'outra-empresa-sintetica' }],
    [previous, { ...incoming(current), batchId: ' ' }],
  ]) {
    assert.deepEqual(reconcileBatch(prior, next), { status: 'blocked', differences: null, diagnostics: {
      issues: [{ line: null, reason: 'contexto_sintetico_invalido' }], rows: [],
    } });
  }
});

test('comparison is JSON-serializable, repeatable and leaves frozen inputs untouched', () => {
  const freeze = value => {
    if (value && typeof value === 'object') {
      for (const child of Object.values(value)) freeze(child);
      Object.freeze(value);
    }
    return value;
  };
  const before = freeze(structuredClone(previous));
  const after = freeze(structuredClone(incoming(current)));
  const result = reconcileBatch(before, after);
  const json = JSON.stringify(result);
  assert.deepEqual(JSON.parse(json), result);
  assert.equal(JSON.stringify(reconcileBatch(before, after)), json);
  diffFor(result, 'igual').before[0].value.openCents = 0;
  assert.deepEqual(before, previous);
  assert.deepEqual(after, incoming(current));
  assert.equal(JSON.stringify(reconcileBatch(before, after)), json);
});