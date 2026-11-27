import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import test from 'node:test';
import {project} from '../src/engine.ts';
import {fixture, initialDraft, readDraft, centsFromText} from '../src/demo.ts';

test('the playable default preserves every independent oracle point and summary', () => {
  const result = project(fixture('complete'));
  const oracle = JSON.parse(execFileSync('python3', ['tests/oracle.py']));
  for (const [option, expected] of Object.entries(oracle)) {
    const actual = result.scenarios[option];
    assert.deepEqual({daily:actual.daily.map(d=>[d.date,d.balanceCents]), worst:[actual.worst.date,actual.worst.balanceCents], headroom:actual.headroomCents, after:actual.after.map(p=>[p.date,p.amountCents])}, expected);
  }
  assert.deepEqual(project(readDraft('complete',initialDraft())), result);
});
test('partial preserves known cash but blocks conclusions; empty has no input', () => {
  const result = project(fixture('partial'));
  assert.equal(result.scenarios.cash.classification,'inconclusive');
  assert.deepEqual(result.scenarios.cash.daily,project(fixture('complete')).scenarios.cash.daily);
  assert.deepEqual(result.pending,[{reason:'coverage',check:'payroll',blocking:true}]);
  assert.equal(fixture('empty'),null);
});
test('only offered conditions are validated and accepted, with exact cents', () => {
  assert.equal(centsFromText('40.000,01'),4_000_001);
  for(const text of ['1.2','-1','0,001','1e3','90071992547410,00','']) assert.throws(()=>centsFromText(text));
  const draft = initialDraft();
  draft.rows.cash.payments[0].date = '2026-02-29';
  assert.throws(()=>readDraft('complete',draft),/data/i);
  draft.rows.cash.offered = false;
  assert.deepEqual(project(readDraft('complete',draft)).scenarios.cash,{classification:'missing-conditions'});
  draft.rows.term.fees = '0,01';
  assert.throws(()=>readDraft('complete',draft),/soma/i);
  draft.rows.term.payments[0].amount = '20.000,01';
  assert.equal(project(readDraft('complete',draft)).scenarios.term.after[0].amountCents,2_000_001);
});
