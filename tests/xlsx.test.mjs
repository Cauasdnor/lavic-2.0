import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { previewCsv } from '../src/import/csv.ts';

const file = name => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const script = fileURLToPath(new URL('../scripts/preview-xlsx.mjs', import.meta.url));
let controls;
before(() => {
  controls = mkdtempSync(join(tmpdir(), 'lavic-xlsx-'));
  const run = spawnSync(process.env.LAVIC_PYTHON || 'python3', [file('make-xlsx.py'), controls], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
});
after(() => { if (controls) rmSync(controls, { recursive: true, force: true }); });
function preview(name, control = false) {
  const proc = spawnSync(process.execPath, [script, control ? join(controls, name) : file(name)], { encoding: 'utf8' });
  assert.equal(proc.signal, null);
  assert.equal(proc.stderr, '');
  const result = JSON.parse(proc.stdout);
  assert.equal(proc.status, result.status === 'ready' ? 0 : 1);
  return result;
}

const withoutOrigin = ({ line, origin, ...row }) => row;
test('the frozen XLSX and CSV agree on normalized records and diagnostics', () => {
  const csv = previewCsv(readFileSync(file('import-synthetic.csv')));
  const xlsx = preview('import-synthetic.xlsx');
  assert.equal(xlsx.format, 'xlsx');
  assert.equal(xlsx.status, csv.status);
  assert.deepEqual(xlsx.batch, csv.batch);
  assert.deepEqual(xlsx.issues, csv.issues);
  assert.deepEqual(xlsx.rows.map(withoutOrigin), csv.rows.map(withoutOrigin));
  assert.deepEqual(xlsx.rows.map(({ origin }) => origin), [
    { sheet: 'LOTE', row: 1 }, { sheet: 'CONTA', row: 2 }, { sheet: 'TITULO', row: 1 },
    { sheet: 'TITULO', row: 2 }, { sheet: 'COMPROMISSO', row: 1 },
  ]);
  assert(xlsx.rows.every(row => !Object.hasOwn(row, 'line')));
  assert.equal(xlsx.rows[2].value.installment, '01');
  assert.equal(xlsx.rows[2].value.originalCents, 12050);
});

test('recoverable business diagnostics agree with CSV even in a blocked batch', () => {
  const name = 'import-xlsx-diagnostics';
  const csv = previewCsv(readFileSync(file(`${name}.csv`)));
  const xlsx = preview(`${name}.xlsx`);
  assert.equal(xlsx.status, 'blocked');
  assert.deepEqual(xlsx.batch, csv.batch);
  assert.deepEqual(xlsx.rows.map(withoutOrigin), csv.rows.map(withoutOrigin));
  assert.deepEqual(xlsx.rows.map(row => row.reason), ['ok', 'ok', 'conta_desconhecida', 'aberto_maior_original', 'tipo_fora_escopo']);
  assert.deepEqual(xlsx.issues, [{ origin: { sheet: 'COMPROMISSO', row: 1 }, reason: 'tipo_fora_escopo' }]);
  assert(!JSON.stringify(xlsx).includes('MARCADOR-REJEITADO'));
});

test('unsupported layouts, types and packages fail closed with no partial records', () => {
  for (const [name, reason] of [
    ['hidden', 'xlsx_abas_invalidas'], ['extra-sheet', 'xlsx_abas_invalidas'],
    ['hidden-row', 'xlsx_layout_nao_suportado'],
    ['expanded-limit', 'xlsx_limite_pacote'], ['byte-limit', 'xlsx_limite_bytes'],
    ['merged', 'xlsx_layout_nao_suportado'], ['macro', 'xlsx_macro'],
    ['external', 'xlsx_vinculo_externo'], ['oversized-row', 'xlsx_limite_linhas'],
    ['numeric-id', 'xlsx_celula_nao_suportada'], ['date-serial-60', 'xlsx_data_nao_suportada'],
  ]) {
    const xlsx = preview(`import-${name}.xlsx`, true);
    assert.equal(xlsx.status, 'blocked', name);
    assert.equal(xlsx.batch, null, name);
    assert.deepEqual(xlsx.rows, [], name);
    assert.equal(xlsx.issues[0].reason, reason, name);
  }
});

test('a 1904-epoch workbook preserves the same civil date', () => {
  const xlsx = preview('import-date-1904.xlsx', true);
  assert.equal(xlsx.status, 'ready');
  assert.equal(xlsx.batch.baseDate, '2024-02-29');
});

test('numeric money with excess precision is rejected instead of rounded', () => {
  const xlsx = preview('import-excess-precision.xlsx', true);
  assert.equal(xlsx.status, 'ready');
  assert.deepEqual(xlsx.rows[2], { origin: { sheet: 'TITULO', row: 1 }, kind: 'TITULO', state: 'rejeitado', reason: 'original_invalido' });
});

test('a formula refuses the entire workbook with a safe location and no preview data', () => {
  assert.deepEqual(preview('import-formula.xlsx'), {
    format: 'xlsx', status: 'blocked', batch: null, rows: [],
    issues: [{ origin: { sheet: 'TITULO', row: 2, column: 'F' }, reason: 'xlsx_formula' }],
  });
});

test('a non-workbook cannot be interpreted as XLSX', () => {
  assert.deepEqual(preview('import-synthetic.csv'), {
    format: 'xlsx', status: 'blocked', batch: null, rows: [],
    issues: [{ origin: null, reason: 'xlsx_invalido' }],
  });
});
