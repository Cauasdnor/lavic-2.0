import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { build } from 'esbuild';

import * as history from '../src/import/result-archive.ts';
import { projectionExercise, projectionInput } from '../src/import/projection-exercise.ts';
import { residualExercise } from '../src/import/residual-exercise.ts';

const fixture = name => readFileSync(new URL(`./fixtures/projection-review.${name}`, import.meta.url));
const expected = JSON.parse(fixture('expected.json'));
const company = { synthetic: true, companyId: 'empresa-projecao-sintetica' };
const { ResultArchive } = history;

function inputs(bytes = fixture('csv')) {
  const exercise = projectionExercise(bytes);
  return { complete: { ...projectionInput(exercise, 'complete'), evaluationDate: exercise.input.baseDate },
    newer: { ...projectionInput(exercise, 'estimated'), evaluationDate: exercise.input.baseDate } };
}

function record(archive, input) {
  const outcome = archive.record(company, input);
  assert.equal(outcome.status, 'recorded', outcome.message);
  return outcome.entry;
}

function assertLedger(projection) {
  const source = 'ERP-sintetico';
  for (const option of ['none', 'cash']) {
    const daily = expected.segments.flatMap(segment => Array(segment.days).fill({ balanceCents: segment[option],
      accounts: expected.accounts.map((id, index) => ({ accountId: JSON.stringify([source, id]),
        balanceCents: segment.accounts[index] })) }));
    assert.deepEqual(projection.scenarios[option].daily, expected.dates.map((date, i) => ({ date, ...daily[i] })));
    assert.deepEqual(projection.scenarios[option].worst, expected.worst[option]);
    assert.equal(projection.scenarios[option].headroomCents, expected.headroom[option]);
  }
}

test('old coverage replays the frozen ledger after a newer coverage is recorded', () => {
  const archive = new ResultArchive();
  const { complete, newer } = inputs();
  const old = record(archive, complete);
  const next = record(archive, newer);
  assert.notEqual(next.id, old.id);
  assert.equal(next.input.snapshotVersion, old.input.snapshotVersion);
  assert.equal(next.input.coverage.previousVersion, old.input.coverageVersion);
  assert.notEqual(next.result.projection.inputHash, old.result.projection.inputHash);
  assert.deepEqual(archive.list(company, { snapshotVersion: complete.snapshotVersion }).map(entry => entry.id), [old.id, next.id]);
  assert.deepEqual(archive.list(company, { snapshotVersion: complete.snapshotVersion,
    coverageVersion: complete.coverageVersion }).map(entry => entry.id), [old.id]);
  const replay = archive.replay(company, old.id);
  assert.deepEqual(replay, { status: 'replayed', result: old.result });
  assert.equal(replay.result.projection.inputHash, '155df34ca996cb252f72f1edebfffe9eda8893ca77e6bca247b4fd5c42c3a996');
  assertLedger(replay.result.projection);
  assert.equal(replay.result.projection.scenarios.none.classification, 'negative-balance');
  assert.equal(next.result.coverage.status, 'partial');
  assert.equal(next.result.projection.scenarios.none.classification, 'inconclusive');
  assert.deepEqual(next.result.projection.scenarios.none.daily, replay.result.projection.scenarios.none.daily);
});

test('JSON round-trip retains the exact approved CSV bytes and detached inputs and results', () => {
  const exact = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from(fixture('csv').toString().replace(/\r?\n/g, '\r\n'))]);
  const backing = Buffer.concat([Buffer.from('prefix'), exact, Buffer.from('suffix')]);
  const { complete } = inputs(backing.subarray(6, -6));
  const archive = new ResultArchive();
  const entry = record(archive, complete);
  const json = JSON.stringify(entry);
  assert.deepEqual(Buffer.from(entry.input.incoming.bytesBase64, 'base64'), exact);
  assert.equal(record(archive, complete).id, entry.id);
  assert.equal(archive.list(company).length, 1);
  backing.fill(0);
  complete.approval.reviewId = 'changed';
  complete.scenario.conditions.cash.payments[0].amountCents = 999;
  entry.input.premise.version = 'changed';
  entry.result.projection.scenarios.cash.daily[0].balanceCents = 999;
  archive.list(company)[0].input.incoming.bytesBase64 = '';
  archive.read(company, entry.id).result.coverage.missing.push('taxes');
  assert.equal(JSON.stringify(archive.read(company, entry.id)), json);
  assert.deepEqual(history.replayArchivedResult(company, json), archive.replay(company, entry.id));
  assertLedger(archive.replay(company, entry.id).result.projection);
});

test('serialized replay retains the carried order schedule and its attested title links', () => {
  const frozen = JSON.parse(readFileSync(new URL('./fixtures/projection-residual.json', import.meta.url)));
  const { input, order, orderEvidence } = residualExercise(frozen, 'reflected');
  const context = { synthetic: true, companyId: input.companyId };
  const outcome = new ResultArchive().record(context, input);
  assert.equal(outcome.status, 'recorded', outcome.message);
  const { entry } = outcome;
  assert.deepEqual(entry.input.current.positions[0].value.schedule, order.schedule);
  assert.deepEqual(entry.input.evidence.orders, [orderEvidence]);
  const replay = history.replayArchivedResult(context, JSON.stringify(entry));
  assert.deepEqual(replay, { status: 'replayed', result: entry.result });
  const accountId = JSON.stringify([frozen.source, 'A']);
  const ledger = frozen.cases.reflected.segments.flatMap(([days, none, , account]) =>
    Array(days).fill({ balanceCents: none, accounts: [{ accountId, balanceCents: account }] }));
  assert.deepEqual(replay.result.projection.scenarios.none.daily, frozen.dates.map((date, i) => ({ date, ...ledger[i] })));
});

test('offline archive bundle round-trips the exact BOM/CRLF CSV subview without Node Buffer', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const {outputFiles:[bundle]} = await build({absWorkingDir:root, stdin:{resolveDir:root, contents:
    'export {ResultArchive} from "./src/import/result-archive.ts"; export {projectionExercise,projectionInput} from "./src/import/projection-exercise.ts";'},
    bundle:true, write:false, platform:'browser', format:'iife', globalName:'Archive',
    alias:{'node:crypto':fileURLToPath(new URL('../src/sha256-browser.ts', import.meta.url))}});
  const offline = runInNewContext(`${bundle.text}\nArchive`, {atob,btoa,structuredClone,TextEncoder,TextDecoder,Uint8Array});
  const exact = Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from(fixture('csv').toString().replace(/\r?\n/g,'\r\n'))]);
  const bytes = Buffer.concat([Buffer.from([0xff]),exact,Buffer.from([0xff])]).subarray(1,-1);
  const native = record(new ResultArchive(), projectionInput(projectionExercise(bytes), 'complete'));
  const archive = new offline.ResultArchive();
  const entry = record(archive, offline.projectionInput(offline.projectionExercise(bytes), 'complete'));
  assert.equal(entry.input.incoming.bytesBase64,exact.toString('base64'));
  assert.equal(entry.id,native.id);
  assert.deepEqual(JSON.parse(JSON.stringify(entry)),native);
  assert.equal(JSON.stringify(archive.replay(company, entry.id)),JSON.stringify({status:'replayed',result:native.result}));
});

test('refusals are not archived; a null coverage filter selects only unconfirmed results', () => {
  const archive = new ResultArchive();
  const { complete } = inputs();
  const refused = archive.record(company, { ...complete, evidence: { ...complete.evidence, reconciledAccounts: [] } });
  assert.equal(refused.status, 'refused');
  assert.equal(refused.reason, 'no_reconciled_balance');
  assert.ok(!Object.hasOwn(refused, 'projection'));
  assert.deepEqual(archive.list(company), []);
  record(archive, complete);
  const missing = record(archive, { ...complete, coverage: undefined, coverageVersion: null });
  assert.deepEqual(archive.list(company, { coverageVersion: null }), [missing]);
  assert.deepEqual(archive.list(company, { snapshotVersion: 'wrong' }), []);
  assert.equal(archive.replay(company, missing.id).result.projection.scenarios.none.classification, 'inconclusive');
});

test('another company or a non-synthetic context cannot record, list, read or replay', () => {
  const archive = new ResultArchive();
  const { complete } = inputs();
  const entry = record(archive, complete);
  for (const context of [{ ...company, companyId: 'other' }, { ...company, synthetic: false }, undefined]) {
    assert.equal(archive.record(context, complete).reason, 'invalid_context');
    assert.deepEqual(archive.list(context), []);
    assert.equal(archive.read(context, entry.id), undefined);
    assert.deepEqual(archive.replay(context, entry.id), { status: 'unavailable', reason: 'not_found' });
    assert.deepEqual(history.replayArchivedResult(context, JSON.stringify(entry)),
      { status: 'unavailable', reason: 'not_found' });
  }
  assert.equal(archive.record(company, { ...complete, incoming: { ...complete.incoming, synthetic: false } }).reason,
    'invalid_context');
  assert.deepEqual(archive.list(company), [entry]);
});

test('a premise version alone changes provenance without changing any scenario', () => {
  const archive = new ResultArchive();
  const { complete } = inputs();
  const old = record(archive, complete);
  const amended = record(archive, { ...complete, premise: { ...complete.premise, version: 'v2' } });
  assert.notEqual(amended.id, old.id);
  assert.notEqual(amended.result.projection.inputHash, old.result.projection.inputHash);
  assert.deepEqual(amended.result.projection.scenarios, old.result.projection.scenarios);
  assert.equal(archive.replay(company, old.id).result.projection.versions.premise, 'v1');
});

test('record rejects inputs whose JSON representation cannot reproduce the original projection', () => {
  const archive = new ResultArchive();
  const { complete } = inputs();
  const evidence = { ...complete.evidence, toJSON: () => ({ ...complete.evidence, reconciledAccounts: [] }) };
  const outcome = archive.record(company, { ...complete, evidence });
  assert.equal(outcome.status, 'refused');
  assert.equal(outcome.reason, 'invalid_archive_input');
  assert.deepEqual(archive.list(company), []);
});

// Re-seal selected test records so they exercise the checks after the envelope digest.
function reseal(entry) {
  const { id, ...body } = entry;
  return JSON.stringify({ id: createHash('sha256').update(JSON.stringify(body)).digest('hex'), ...body });
}

test('corruption, unsupported versions and recomputation divergence leave the original intact', () => {
  const archive = new ResultArchive();
  const entry = record(archive, inputs().complete);
  const json = JSON.stringify(entry);
  function changed(edit, seal = reseal) {
    const copy = JSON.parse(json);
    edit(copy);
    return seal(copy);
  }
  const invalid = [
    ['{', 'invalid_archive'],
    [changed(copy => { copy.format = 'lavic-result-archive-v2'; }), 'unsupported_format'],
    [changed(copy => { copy.input.evaluationDate = '2024-03-03'; }, JSON.stringify), 'integrity_mismatch'],
    [changed(copy => { copy.result.projection.versions.rules = '0.1'; }), 'rules_mismatch'],
    [changed(copy => { copy.input.incoming.bytesBase64 += '\n'; }), 'invalid_archive'],
    [changed(copy => { copy.input.incoming.bytesBase64 = 'YQ=='; }), 'projection_refused'],
    [changed(copy => { copy.input.premise.version = 'v2'; }), 'result_mismatch'],
    [changed(copy => { copy.result.projection.scenarios.none.daily[0].balanceCents++; }), 'result_mismatch'],
  ];
  for (const [payload, reason] of invalid) {
    const replay = history.replayArchivedResult(company, payload);
    assert.equal(replay.status, 'unavailable');
    assert.equal(replay.reason, reason);
    assert.ok(replay.message.trim());
    assert.ok(!Object.hasOwn(replay, 'result'));
  }
  assert.equal(JSON.stringify(archive.read(company, entry.id)), json);
  assert.deepEqual(archive.replay(company, entry.id), { status: 'replayed', result: entry.result });
});
