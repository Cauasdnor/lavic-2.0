import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as sessions from '../src/synthetic-session.mjs';

const scope = { companyId: 'a', actorId: 'alice', membershipVersion: '2' };
const request = token => ({ headers: { authorization: `Bearer ${token}` } });

test('issues independent opaque tokens bound to a server-owned copy of scope', () => {
  const store = sessions.createSyntheticSessionStore();
  const input = { ...scope, extra: 'ignored' };
  const first = store.issue(input);
  const second = store.issue(scope);
  assert.match(first, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first, second);
  input.companyId = 'b';
  const bound = store.resolveSession(request(first));
  assert.deepEqual(bound, scope);
  assert.ok(Object.isFrozen(bound));
});

test('rejects missing, malformed, ambiguous and unknown bearer credentials', () => {
  const store = sessions.createSyntheticSessionStore();
  const token = store.issue(scope);
  const bearer = `Bearer ${token}`;
  assert.deepEqual(store.resolveSession({ headers: { authorization: `bEaReR ${token}` } }), scope);
  for (const authorization of [undefined, token, `Basicxx${token}`, `Bearer  ${token}`, `${bearer}\n`,
    `${bearer}, ${bearer}`, [bearer], 'Bearer ' + 'x'.repeat(43)]) {
    assert.equal(store.resolveSession({ headers: { authorization } }), undefined);
  }
  assert.equal(store.resolveSession({ headers: { authorization: bearer },
    headersDistinct: { authorization: [bearer, bearer] } }), undefined);
});

test('expires at the deadline without extending the lifetime on reads', () => {
  let time = 10;
  const store = sessions.createSyntheticSessionStore({ now: () => time, ttlMs: 5 });
  const token = store.issue(scope);
  time = 14;
  assert.deepEqual(store.resolveSession(request(token)), scope);
  time = 15;
  assert.equal(store.resolveSession(request(token)), undefined);
});

const invalidClockReadings = [NaN, Infinity, -Infinity, '10', null, undefined, 10n, new Number(10)];

test('rejects issuance when the clock does not return a finite number', () => {
  let time = 10;
  const store = sessions.createSyntheticSessionStore({ now: () => time, ttlMs: 5 });
  const existing = store.issue(scope);
  for (const reading of invalidClockReadings) {
    time = reading;
    assert.throws(() => store.issue(scope), RangeError);
  }
  time = 10;
  assert.deepEqual(store.resolveSession(request(existing)), scope);
});

test('rejects issuance when the deadline cannot advance beyond the clock reading', () => {
  const store = sessions.createSyntheticSessionStore({ now: () => Number.MAX_VALUE, ttlMs: 5 });
  assert.throws(() => store.issue(scope), RangeError);
});

test('does not resolve a session when the clock does not return a finite number', () => {
  let time = 10;
  const store = sessions.createSyntheticSessionStore({ now: () => time, ttlMs: 5 });
  const token = store.issue(scope);
  for (const reading of invalidClockReadings) {
    time = reading;
    assert.equal(store.resolveSession(request(token)), undefined);
    time = 14;
    assert.deepEqual(store.resolveSession(request(token)), scope);
  }
  time = 15;
  assert.equal(store.resolveSession(request(token)), undefined);
});

test('explicit logout invalidates only the chosen session', () => {
  const store = sessions.createSyntheticSessionStore();
  const token = store.issue(scope);
  const other = store.issue(scope);
  assert.equal(store.revoke(token), true);
  assert.equal(store.revoke(token), false);
  assert.equal(store.resolveSession(request(token)), undefined);
  assert.deepEqual(store.resolveSession(request(other)), scope);
});

test('rejects malformed scope and invalid lifetime at the trusted issuance boundary', () => {
  const store = sessions.createSyntheticSessionStore();
  for (const bad of [{ actorId: '' }, { companyId: 'a\0' }, { membershipVersion: 2 },
    { membershipVersion: '02' }, { membershipVersion: '2\n' }]) {
    assert.throws(() => store.issue({ ...scope, ...bad }), TypeError);
  }
  for (const ttlMs of [0, -1, 0.5, Infinity]) {
    assert.throws(() => sessions.createSyntheticSessionStore({ ttlMs }), RangeError);
  }
});
