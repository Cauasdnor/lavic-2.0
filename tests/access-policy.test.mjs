import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as policy from '../src/access-policy.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/access-policy.json', import.meta.url)));
const { memberships, grant: { context, command, expectedMembership, expectedEvent } } = fixture;
const fresh = () => policy.createAccessState(memberships);

test('grant creates a scoped versioned membership and its minimal audit event atomically', () => {
  const before = fresh();
  const result = policy.transitionAccess(before, context, { ...command, rawFinance: { cents: 100 } });
  assert.equal(result.status, 'changed');
  assert.deepEqual(result.state.memberships, [...memberships, expectedMembership]);
  assert.deepEqual(result.state.audit, [expectedEvent]);
  assert.deepEqual(before, { memberships, audit: [] });
  assert.deepEqual(policy.transitionAccess(before, context, command), result);
});

const operator = { ...context, userId: 'sint-operador', version: 2 };
const change = (action, fields = {}) => ({
  action, companyId: operator.companyId, userId: operator.userId, expectedVersion: operator.version,
  eventId: `sint-${action}`, at: command.at, ...fields,
});
const member = (state, identity = operator) => state.memberships.find(row =>
  row.companyId === identity.companyId && row.userId === identity.userId);

function refused(state, actor, request, reason) {
  const result = policy.transitionAccess(state, actor, request);
  assert.equal(result.status, 'refused');
  assert.equal(result.reason, reason);
  assert.equal(result.state, state);
}

test('replace versions a capability set; an equal set is a no-op regardless of order', () => {
  const before = fresh();
  const request = change('replace', { capabilities: ['consultar', 'importar'] });
  const { status, state } = policy.transitionAccess(before, context, request);
  assert.equal(status, 'changed');
  assert.deepEqual(member(state), { ...member(before), version: 3, capabilities: ['importar', 'consultar'] });
  assert.deepEqual(state.audit, [{ ...expectedEvent, id: 'sint-replace', action: 'replace', targetUserId: operator.userId, version: 3 }]);
  assert.deepEqual(member(state, { ...operator, companyId: 'sint-empresa-b' }), memberships[3]);
  refused(state, context, request, 'stale-target');
  const noop = policy.transitionAccess(state, context, { ...request, expectedVersion: 3, capabilities: ['importar', 'consultar'] });
  assert.equal(noop.status, 'unchanged');
  assert.equal(noop.state, state);
});

test('revocation leaves a tombstone; only explicit regrant restores access at a new version', () => {
  const before = fresh();
  assert.equal(policy.hasCapability(before, operator, 'consultar'), true);
  const { status, state } = policy.transitionAccess(before, context, change('revoke'));
  assert.equal(status, 'changed');
  assert.deepEqual(member(state), { ...member(before), version: 3, capabilities: [], revokedAt: command.at });
  assert.equal(policy.hasCapability(state, { ...operator, version: 3 }, 'consultar'), false);
  refused(state, context, { ...command, userId: operator.userId }, 'wrong-status');
  refused(state, context, change('replace', { expectedVersion: 3, capabilities: ['importar'] }), 'wrong-status');
  refused(state, context, change('revoke', { expectedVersion: 3 }), 'wrong-status');
  const restored = policy.transitionAccess(state, context, change('regrant', { expectedVersion: 3, capabilities: ['importar'] }));
  assert.equal(restored.status, 'changed');
  assert.deepEqual(member(restored.state), { ...member(before), version: 4, capabilities: ['importar'] });
  assert.equal(policy.hasCapability(restored.state, operator, 'importar'), false);
  assert.equal(policy.hasCapability(restored.state, { ...operator, version: 4 }, 'importar'), true);
  assert.equal(policy.hasCapability(restored.state, { ...operator, version: 4 }, 'consultar'), false);
  assert.deepEqual(restored.state.audit.map(event => [event.action, event.version]), [['revoke', 3], ['regrant', 4]]);
});

test('neither replace nor revoke can remove the last admin of the active company', () => {
  const state = fresh();
  const target = { userId: context.userId, expectedVersion: context.version };
  refused(state, context, change('replace', { ...target, capabilities: ['consultar'] }), 'last-admin');
  refused(state, context, change('revoke', target), 'last-admin');
});

test('a non-admin, missing, stale, or revoked actor cannot change access', () => {
  const before = fresh();
  for (const actor of [null, operator, { ...context, synthetic: false }, { ...context, userId: 'sint-ausente' }]) {
    refused(before, actor, command, 'unauthorized');
  }
  const promoted = policy.transitionAccess(before, context, change('replace', { capabilities: ['administrar'] }));
  assert.equal(promoted.status, 'changed');
  const backup = { ...operator, version: 3 };
  const modified = policy.transitionAccess(promoted.state, backup, change('replace', {
    userId: context.userId, expectedVersion: 1, eventId: 'sint-modify-admin', capabilities: ['administrar', 'consultar'],
  }));
  assert.equal(modified.status, 'changed');
  refused(modified.state, context, command, 'unauthorized');
  const revoked = policy.transitionAccess(modified.state, backup, change('revoke', { userId: context.userId, expectedVersion: 2 }));
  assert.equal(revoked.status, 'changed');
  refused(revoked.state, { ...context, version: 3 }, command, 'unauthorized');
  assert.equal(policy.hasCapability(revoked.state, { ...context, companyId: 'sint-empresa-b' }, 'administrar'), true);
});

test('foreign targets always return not-found regardless of whether they exist', () => {
  const before = fresh();
  for (const userId of [operator.userId, 'sint-ausente']) {
    refused(before, context, change('replace', {
      companyId: 'sint-empresa-b', userId, expectedVersion: 4, capabilities: ['administrar'],
    }), 'not-found');
  }
  refused(before, context, { ...command, companyId: 'sint-empresa-b' }, 'not-found');
});

test('replays and duplicate event IDs cannot append audit entries in the same company', () => {
  const { state } = policy.transitionAccess(fresh(), context, command);
  refused(state, context, command, 'wrong-status');
  refused(state, context, { ...command, userId: 'sint-outro' }, 'duplicate-event');
  const companyId = 'sint-empresa-b';
  const foreign = policy.transitionAccess(state, { ...context, companyId }, { ...command, companyId });
  assert.equal(foreign.status, 'changed');
  assert.deepEqual(foreign.state.audit, [expectedEvent, { ...expectedEvent, companyId }]);
});

test('policy snapshots and audit records do not retain mutable input references', () => {
  const seeds = structuredClone(memberships);
  const before = policy.createAccessState(seeds);
  const request = structuredClone(command);
  const result = policy.transitionAccess(before, { ...context }, request);
  seeds[0].capabilities.push('consultar');
  request.capabilities.reverse().pop();
  request.eventId = 'sint-mutado';
  assert.deepEqual(before.memberships, memberships);
  assert.deepEqual(result.state.memberships, [...memberships, expectedMembership]);
  assert.deepEqual(result.state.audit, [expectedEvent]);
  for (const value of [result, result.state, result.state.memberships, ...result.state.memberships,
    ...result.state.memberships.map(row => row.capabilities), result.state.audit, ...result.state.audit]) {
    assert.equal(Object.isFrozen(value), true);
  }
});

test('invalid command fields and unsafe revisions are refused without side effects', () => {
  const before = fresh();
  for (const fields of [{ action: 'unknown' }, { userId: '' }, { eventId: ' ' }, { at: '2026-02-30T00:00:00.000Z' },
    { capabilities: ['owner'] }, { capabilities: ['consultar', 'consultar'] }, { capabilities: [] }, { expectedVersion: 1 }]) {
    refused(before, context, { ...command, ...fields }, 'invalid-input');
  }
  const max = policy.createAccessState(memberships.map(row => row === memberships[1] ? { ...row, version: Number.MAX_SAFE_INTEGER } : row));
  refused(max, context, change('revoke', { expectedVersion: Number.MAX_SAFE_INTEGER }), 'version-limit');
});
