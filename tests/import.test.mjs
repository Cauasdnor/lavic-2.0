import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { previewCsv } from '../src/import/csv.ts';

const fixture = readFileSync(new URL('./fixtures/import-synthetic.csv', import.meta.url));
const expected = JSON.parse(readFileSync(new URL('./fixtures/import-synthetic.expected.json', import.meta.url), 'utf8'));
const lines = fixture.toString().split('\n');
const [header] = lines;
const input = (...records) => Buffer.from([header, ...records].join('\n'));
const account = (id = 'C001', balance = '1,23', date = '2024-02-29') => `CONTA;${id};Conta sintética;${balance};${date}`;
const title = (id, accountId = '') => `TITULO;P;${id};01;2024-03-01;12,34;1,23;${accountId};;;`;
const diagnoses = (result) => result.rows.map(({line, kind, state, reason}) => [line, kind, state, reason]);

test('synthetic inventory matches the frozen oracle and repeats without modifying bytes', () => {
  const bytes = Buffer.from(fixture);
  assert.deepEqual(previewCsv(bytes), expected);
  assert.deepEqual(previewCsv(bytes), expected);
  assert.deepEqual(bytes, fixture);
});

test('CRLF, blank records and unterminated final physical line preserve source locations', () => {
  const bytes = Buffer.from([header, '', 'CONTA;C001;"uma\r\nduas";1,20;2024-02-29', title('T1')].join('\r\n'));
  const result = previewCsv(bytes);
  assert.equal(result.status, 'ready');
  assert.deepEqual(result.rows.map(row => row.line), [1, 3, 5]);
  assert.equal(result.rows[1].value.name, 'uma\r\nduas');
});

test('blank account stays null, unknown account remains pending, forward account resolves', () => {
  const result = previewCsv(input(title('T1'), title('T2', 'C999'), title('T3', 'C001'), account()));
  assert.deepEqual(diagnoses(result), [[1,'LOTE','aceito','ok'], [2,'TITULO','aceito','ok'],
    [3,'TITULO','pendente','conta_desconhecida'], [4,'TITULO','aceito','ok'], [5,'CONTA','aceito','ok']]);
  assert.deepEqual(result.rows.slice(1, 4).map(row => row.value.accountId), [null, 'C999', 'C001']);
});

test('duplicate normalized identities are all pending, not merged or used as account evidence', () => {
  const result = previewCsv(input(account(), account(' C001 ', '2'), title('T1', 'C001'), title('T2'), title('T2'), title('T3')));
  assert.deepEqual(diagnoses(result).slice(1).map(row => row.slice(2)), [
    ['pendente','identidade_ambigua'], ['pendente','identidade_ambigua'], ['pendente','conta_desconhecida'],
    ['pendente','identidade_ambigua'], ['pendente','identidade_ambigua'], ['aceito','ok']]);
  assert.deepEqual(result.rows.slice(1, 3).map(row => row.value.balanceCents), [123, 200]);
});

test('an invalid account with the same identity does not make its peer unique', () => {
  const result = previewCsv(input(account(), account('C001', 'x'), title('T1', 'C001')));
  assert.deepEqual(result.rows.slice(1).map(row => row.reason), ['identidade_ambigua', 'saldo_invalido', 'conta_desconhecida']);
});

test('out-of-scope records block the batch without erasing independent diagnostics', () => {
  const result = previewCsv(Buffer.from([header.replace('CONTA,TITULO,COMPROMISSO', 'CONTA'),
    account(), account('C002'), title('T1')].join('\n')));
  assert.equal(result.status, 'blocked');
  assert.deepEqual(result.issues, [{line:3, reason:'conta_fora_escopo'}, {line:4, reason:'tipo_fora_escopo'}]);
  assert.deepEqual(result.rows.slice(1).map(row => row.state), ['aceito','rejeitado','rejeitado']);
});

test('missing, late, unsupported, ill-formed and duplicate batch headers block the preview', () => {
  for (const [records, reason] of [
    [[account()], 'lote_ausente'], [[account(), header], 'lote_fora_posicao'],
    [[header.replace(';v0;', ';v1;'), account()], 'versao_invalida'],
    [[header.replace('C001', '-'), account()], 'escopo_invalido'],
    [[header, account(), header], 'lote_duplicado'],
  ]) {
    const result = previewCsv(Buffer.from(records.join('\n')));
    assert.equal(result.status, 'blocked');
    assert(result.issues.some(issue => issue.reason === reason));
    assert.equal(result.rows.length, records.length);
  }
});

test('bad fields are localized and amount limits are exact', () => {
  const result = previewCsv(input(account('C001', '90071992547409,91'), account('C001', '90071992547409,92'),
    account('C001', '1,234'), account('C001', '1', '2023-02-29'),
    title('1E+12'), title('T1').replace('1,23', '13'), title('T2').replace('1,23', '-1'),
    title('T3').replace('2024-03-01', '45352'), title('T4').replace('2024-03-01', '0000-01-01'),
    'COMPROMISSO;X;10;11;2024-03-01:1', 'COMPROMISSO;Y;10;;2024-02-30:1'));
  assert.deepEqual(result.rows.slice(1).map(row => row.reason), ['identidade_ambigua','saldo_invalido',
    'saldo_invalido','data_saldo_invalida','id_invalido','aberto_maior_original','aberto_invalido',
    'vencimento_invalido','vencimento_invalido','cancelado_maior_original','cronograma_invalido']);
  assert.equal(result.rows[1].value.balanceCents, 9007199254740991);
  assert(result.rows.slice(2).every(row => !('value' in row)));
});

test('decodable malformed rows keep trustworthy following boundaries', () => {
  const result = previewCsv(input('CONTA;C001', 'OUTRO;texto', title('T1')));
  assert.equal(result.status, 'blocked');
  assert.deepEqual(result.issues, [{line:2, reason:'colunas_invalidas'}, {line:3, reason:'tipo_invalido'}]);
  assert.equal(result.rows[3].value.id, 'T1');
});

test('a localized control character is rejected without returning raw fields', () => {
  const result = previewCsv(input(title('T1').replace('T1', 'segredo\u0001'), title('T2')));
  assert.deepEqual(result.rows[1], {line:2, kind:'TITULO', state:'rejeitado', reason:'caractere_controle'});
  assert.equal(result.rows[2].value.id, 'T2');
  assert(!JSON.stringify(result).includes('segredo'));
});

test('a corrupt type tag blocks the batch rather than becoming an ordinary field error', () => {
  const result = previewCsv(input('TIT\u0001ULO;oculto', `\t${title('T1')}`, title('T2')));
  assert.equal(result.status, 'blocked');
  assert.deepEqual(result.issues, [{line:2, reason:'caractere_controle'}, {line:3, reason:'caractere_controle'}]);
  assert.equal(result.rows[3].value.id, 'T2');
});

test('a partial scope needs no account rows, and explicit totals are not positions', () => {
  const partial = header.replace('CONTA,TITULO,COMPROMISSO;C001', 'TITULO;-');
  const result = previewCsv(Buffer.from([partial, title('T1'), 'TOTAL;1,23', 'Subtotal;0,00'].join('\n')));
  assert.equal(result.status, 'ready');
  assert.deepEqual(result.batch.scope, {types:['TITULO'], accounts:[]});
  assert.deepEqual(result.rows.slice(2), [
    {line:3, kind:null, state:'pendente', reason:'total_ou_subtotal'},
    {line:4, kind:null, state:'pendente', reason:'total_ou_subtotal'},
  ]);
});

test('UTF-8 BOM locks decoding and keeps exact neighboring rows around a corrupt quoted record', () => {
  const bom = Buffer.from([0xef, 0xbb, 0xbf]);
  const corrupt = Buffer.concat([bom, fixture.subarray(0, fixture.indexOf('\nTITULO;R')), Buffer.from('\nCONTA;C001;"não reter;\n'),
    Buffer.from([0xff]), Buffer.from('";1;2024-02-29'), fixture.subarray(fixture.indexOf('\nTITULO;R'))]);
  const result = previewCsv(corrupt, { encoding: 'windows-1252' });
  assert.equal(result.encoding, 'utf-8');
  assert.equal(result.status, 'blocked');
  assert.deepEqual(result.issues, [{line:5, reason:'codificacao_invalida'}]);
  assert.deepEqual(result.batch, expected.batch);
  assert.deepEqual(result.rows.slice(0, 3), expected.rows.slice(0, 3));
  assert.deepEqual(result.rows[3], {line:5, kind:'CONTA', state:'rejeitado', reason:'codificacao_invalida'});
  assert.deepEqual(result.rows.slice(4), expected.rows.slice(3).map(row => ({...row, line:row.line + 2})));
  assert(!JSON.stringify(result).includes('não reter'));
});

test('Windows-1252 requires explicit choice; a UTF-8 BOM still wins', () => {
  const legacy = Buffer.from(`${header}\nCONTA;C001;Caixa €;1;2024-02-29`.replace('€', '\u0080'), 'latin1');
  const automatic = previewCsv(legacy);
  assert.equal(automatic.status, 'blocked');
  assert.equal(automatic.encoding, 'utf-8');
  const explicit = previewCsv(legacy, { encoding: 'windows-1252' });
  assert.equal(explicit.status, 'ready');
  assert.equal(explicit.encoding, 'windows-1252');
  assert.equal(explicit.rows[1].value.name, 'Caixa €');
  assert.deepEqual(previewCsv(Buffer.concat([Buffer.from([0xef,0xbb,0xbf]), fixture]), { encoding:'windows-1252' }), expected);
});

test('an uncertain quote boundary halts scanning, never inventing tail rows', () => {
  for (const [bad, reason] of [['"nunca fecha', 'aspas_abertas'], ['"fecha"texto', 'aspas_invalidas'], ['abre"tarde', 'aspas_invalidas']]) {
    const result = previewCsv(input(account(), `TITULO;${bad}`, title('T1')));
    assert.equal(result.status, 'blocked');
    assert.deepEqual(result.issues, [{line:3, reason}]);
    assert.deepEqual(result.rows.slice(1), [
      {line:2, kind:'CONTA', state:'aceito', reason:'ok', value:{id:'C001',name:'Conta sintética',balanceCents:123,balanceDate:'2024-02-29'}},
      {line:3, kind:'TITULO', state:'rejeitado', reason},
    ]);
  }
});

test('unreadable and empty input cannot become a reviewable batch', () => {
  const result = previewCsv(Uint8Array.of(0xff, 0xfe, 0xff));
  assert.equal(result.status, 'blocked');
  assert.equal(result.batch, null);
  assert.deepEqual(result.rows, [{line:1, kind:null, state:'rejeitado', reason:'codificacao_invalida'}]);
  const empty = previewCsv(new Uint8Array());
  assert.equal(empty.status, 'blocked');
  assert.deepEqual(empty.rows, []);
});

test('byte and logical record caps fail closed at the exact boundary', () => {
  const accepted = previewCsv(input(...Array.from({length:9999}, (_, i) => title(`T${i}`))));
  assert.equal(accepted.status, 'ready');
  assert.equal(accepted.rows.length, 10000);
  const overflow = previewCsv(input(...Array.from({length:10000}, (_, i) => title(`T${i}`))));
  assert.equal(overflow.status, 'blocked');
  assert.equal(overflow.rows.length, 10000);
  assert.deepEqual(overflow.issues, [{line:10001, reason:'limite_registros'}]);
  const limit = 2 * 1024 * 1024;
  const bytes = Buffer.concat([fixture, Buffer.from('CONTA;C001;"'), Buffer.alloc(limit - fixture.length - 12, 0x61)]);
  assert.equal(bytes.length, limit);
  assert.deepEqual(previewCsv(bytes).issues, [{line:7, reason:'aspas_abertas'}]);
  const oversized = previewCsv(Buffer.concat([bytes, Buffer.of(0x61)]));
  assert.deepEqual(oversized.issues, [{line:null, reason:'limite_bytes'}]);
  assert.deepEqual(oversized.rows, []);
});
