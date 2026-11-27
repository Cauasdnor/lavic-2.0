import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { createSnapshotHandler } from '../../src/snapshot-http.mjs';
import { createSyntheticSessionStore } from '../../src/synthetic-session.mjs';

const db = {
  host: '127.0.0.1', port: Number(process.env.LAVIC_GATE_PORT), database: 'postgres',
  ssl: false, connectionTimeoutMillis: 5000, statement_timeout: 1000,
};
const readerPassword = process.env.LAVIC_GATE_READER_PASSWORD;
const bootstrapPassword = process.env.LAVIC_GATE_BOOTSTRAP_PASSWORD;
assert.ok(db.port > 0 && readerPassword && bootstrapPassword, 'Use scripts/test-postgres-read.py --http');

let time = 0;
const ttlMs = 100;
const lifecycle = createSyntheticSessionStore({ now: () => time, ttlMs });
const bearer = token => ({ authorization: ['Bearer', token].join(' ') });
function session(companyId, actorId, membershipVersion = '2') {
  return bearer(lifecycle.issue({ companyId, actorId, membershipVersion }));
}

const a = session('a', 'alice');
const b = session('b', 'bob');
const empty = session('c', 'carol');
const stale = session('a', 'alice', '1');
const revoked = session('a', 'revoked');
const importer = session('a', 'importer');
const foreignScope = session('b', 'alice');
const rowA = { snapshot_id: '01', label: 'only A' };
const rowB = { snapshot_id: '01', label: 'only B' };
const rowB2 = { snapshot_id: '02', label: 'B exclusive' };

async function waitUntil(check, failure) {
  const deadline = performance.now() + 1500;
  do {
    if (await check()) return;
    await delay(10);
  } while (performance.now() < deadline);
  assert.fail(failure);
}

await test('snapshot HTTP against the disposable PostgreSQL cluster', async t => {
  const pool = new pg.Pool({ ...db, user: 'gate_reader', password: readerPassword, max: 1, statement_timeout: 3000,
    application_name: 'lavic_http_gate_reader' });
  let checkouts = 0;
  pool.on('acquire', () => { checkouts += 1; });
  const readerPid = async () => (await pool.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const pid = await readerPid();
  const server = createServer(createSnapshotHandler({
    pool, resolveSession: lifecycle.resolveSession,
  }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const call = (path, headers = {}, method = 'GET', body = '') => new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: server.address().port, path, method,
      headers: { ...headers, 'Content-Length': Buffer.byteLength(body) }, agent: false }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => {
        try {
          assert.equal(res.headers['cache-control'], 'no-store');
          assert.equal(res.headers['content-type'], 'application/json; charset=utf-8');
          if (res.statusCode === 405) assert.equal(res.headers.allow, 'GET');
          resolve([res.statusCode, JSON.parse(Buffer.concat(chunks))]);
        } catch (error) { reject(error); }
      });
    });
    req.setTimeout(5000, () => req.destroy(new Error('HTTP gate timed out')));
    req.on('error', reject);
    req.end(body);
  });
  async function assertUnauthenticated(...args) {
    const before = checkouts;
    assert.deepEqual(await call(...args), [401, { error: 'unauthenticated' }]);
    assert.equal(checkouts, before, 'unauthenticated requests must not check out a database client');
  }
  async function assertUnscoped(expectedPid = pid) {
    const { rows } = await pool.query(`SELECT pg_backend_pid() AS pid,
      (SELECT count(*)::int FROM lavic.snapshot) AS count,
      nullif(current_setting('lavic.company_id', true), '') IS NULL
        AND nullif(current_setting('lavic.actor_id', true), '') IS NULL
        AND nullif(current_setting('lavic.membership_version', true), '') IS NULL AS clear`);
    assert.deepEqual(rows, [{ pid: expectedPid, count: 0, clear: true }]);
  }

  try {
    await t.test('lists and reads duplicate IDs within the authorized company', async () => {
      assert.deepEqual(await call('/snapshots', a), [200, [rowA]]);
      assert.deepEqual(await call('/snapshots', b), [200, [rowB, rowB2]]);
      assert.deepEqual(await call('/snapshots/01', a), [200, rowA]);
      assert.deepEqual(await call('/snapshots/01', b), [200, rowB]);
      assert.deepEqual(await call('/snapshots/02', b), [200, rowB2]);
      await assertUnscoped();
    });

    await t.test('returns an empty list to an authorized reader with no snapshots', async () => {
      assert.deepEqual(await call('/snapshots', empty), [200, []]);
      assert.deepEqual(await call('/snapshots/01', empty), [404, { error: 'not_found' }]);
    });

    await t.test('requires an opaque session and ignores request-supplied scope', async () => {
      const path = '/snapshots?companyId=b&actorId=bob&membershipVersion=2';
      const fields = { 'x-company-id': 'b', 'x-actor-id': 'bob', 'x-membership-version': '2',
        'Content-Type': 'application/json' };
      const body = JSON.stringify({ companyId: 'b', actorId: 'bob', membershipVersion: '2' });
      await assertUnauthenticated(path, fields, 'GET', body);
      await assertUnauthenticated('/snapshots/01', bearer(randomBytes(32).toString('base64url')));
      assert.deepEqual(await call(path, { ...a, ...fields }, 'GET', body), [200, [rowA]]);
      assert.deepEqual(await call('/companies/b/snapshots/01', a), [404, { error: 'not_found' }]);
    });

    await t.test('denies stale, revoked, incapable and mismatched sessions uniformly', async () => {
      for (const headers of [stale, revoked, importer, foreignScope]) {
        assert.deepEqual(await call('/snapshots', headers), [403, { error: 'forbidden' }]);
        assert.deepEqual(await call('/snapshots/01', headers), [403, { error: 'forbidden' }]);
      }
      await assertUnscoped();
    });

    await t.test('foreign-only and absent records are indistinguishable; other methods do not write', async () => {
      const missing = [404, { error: 'not_found' }];
      assert.deepEqual(await call('/snapshots/99', a), missing);
      assert.deepEqual(await call('/snapshots/02', a), missing);
      assert.deepEqual(await call('/snapshots/%ZZ', a), missing);
      assert.deepEqual(await call('/snapshots/%00', a), missing);
      assert.deepEqual(await call('/snapshots/01', a, 'DELETE'), [405, { error: 'method_not_allowed' }]);
      assert.deepEqual(await call('/snapshots/01', a), [200, rowA]);
    });

    // Only the test opens this separate connection; the HTTP handler receives the reader pool alone.
    const admin = new pg.Client({ ...db, user: 'gate_bootstrap', password: bootstrapPassword });
    await admin.connect();
    async function terminateReader(targetPid) {
      const { rows } = await admin.query(`SELECT pg_terminate_backend(pid, 750) AS stopped
        FROM pg_stat_activity WHERE pid = $1 AND usename = 'gate_reader'
        AND application_name = 'lavic_http_gate_reader' AND datname = current_database()
        AND client_addr = '127.0.0.1'::inet`, [targetPid]);
      assert.deepEqual(rows, [{ stopped: true }]);
    }

    async function assertRecovered(oldPid) {
      assert.deepEqual(await call('/snapshots', b), [200, [rowB, rowB2]]);
      const replacement = await readerPid();
      assert.notEqual(replacement, oldPid);
      await assertUnscoped(replacement);
    }

    try {
      await t.test('rolls back a failed read on the same backend without disclosing database errors', async () => {
        await admin.query('BEGIN');
        try {
          await admin.query('LOCK TABLE lavic.snapshot IN ACCESS EXCLUSIVE MODE');
          assert.deepEqual(await call('/snapshots', a), [500, { error: 'internal_error' }]);
        } finally {
          await admin.query('ROLLBACK');
        }
        await assertUnscoped();
        assert.deepEqual(await call('/snapshots', b), [200, [rowB, rowB2]]);
      });
      await t.test('recovers when PostgreSQL disconnects an idle pooled client', async () => {
        const idlePid = await readerPid();
        assert.equal(pool.idleCount, 1);
        await terminateReader(idlePid);
        await waitUntil(() => pool.totalCount === 0, 'disconnected idle client was not removed');
        await assertRecovered(idlePid);
      });
      await t.test('fails a disconnected in-flight read without exposing database errors and recovers', async () => {
        const activePid = await readerPid();
        await admin.query('BEGIN');
        try {
          await admin.query('LOCK TABLE lavic.snapshot IN ACCESS EXCLUSIVE MODE');
          const interrupted = call('/snapshots', a);
          // Keep a failed HTTP call handled while the admin session polls for the lock.
          void interrupted.catch(() => {});
          await waitUntil(async () => {
            const { rows } = await admin.query(`SELECT EXISTS (SELECT FROM pg_locks
              WHERE pid = $1 AND relation = 'lavic.snapshot'::regclass AND NOT granted) AS blocked`, [activePid]);
            return rows[0].blocked;
          }, 'reader did not block on the synthetic snapshot table');
          await terminateReader(activePid);
          assert.deepEqual(await interrupted, [500, { error: 'internal_error' }]);
          assert.equal(pool.totalCount, 0);
        } finally {
          await admin.query('ROLLBACK');
        }
        await assertRecovered(activePid);
      });
      await t.test('revalidates a previously successful session after committed revocation', async () => {
        assert.deepEqual(await call('/snapshots/01', a), [200, rowA]);
        const result = await admin.query(`UPDATE lavic.membership SET revoked_at = now(), version = version + 1
          WHERE company_id = $1 AND actor_id = $2`, ['a', 'alice']);
        assert.equal(result.rowCount, 1);
        assert.deepEqual(await call('/snapshots/01', a), [403, { error: 'forbidden' }]);
        assert.deepEqual(await call('/snapshots/01', b), [200, rowB]);
      });
      await t.test('denies the same bearer after explicit server-side logout', async () => {
        const token = lifecycle.issue({ companyId: 'b', actorId: 'bob', membershipVersion: '2' });
        assert.deepEqual(await call('/snapshots/01', bearer(token)), [200, rowB]);
        assert.equal(lifecycle.revoke(token), true);
        await assertUnauthenticated('/snapshots/01', bearer(token));
        assert.deepEqual(await call('/snapshots/01', b), [200, rowB]);
      });
      await t.test('expires an accepted bearer at the cutoff; a new session still works', async () => {
        assert.deepEqual(await call('/snapshots', b), [200, [rowB, rowB2]]);
        time = ttlMs;
        await assertUnauthenticated('/snapshots', b);
        const token = lifecycle.issue({ companyId: 'b', actorId: 'bob', membershipVersion: '2' });
        assert.deepEqual(await call('/snapshots', bearer(token)), [200, [rowB, rowB2]]);
      });
    } finally {
      await admin.end();
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
    await pool.end();
  }
});
