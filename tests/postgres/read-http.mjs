import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import { createSnapshotHandler } from '../../src/snapshot-http.mjs';

const db = {
  host: '127.0.0.1', port: Number(process.env.LAVIC_GATE_PORT), database: 'postgres',
  ssl: false, connectionTimeoutMillis: 5000, statement_timeout: 1000,
};
const readerPassword = process.env.LAVIC_GATE_READER_PASSWORD;
const bootstrapPassword = process.env.LAVIC_GATE_BOOTSTRAP_PASSWORD;
assert.ok(db.port > 0 && readerPassword && bootstrapPassword, 'Use scripts/test-postgres-read.py --http');

const sessions = new Map();
function session(companyId, actorId, membershipVersion = '2') {
  const token = randomUUID();
  sessions.set(`Bearer ${token}`, Object.freeze({ companyId, actorId, membershipVersion }));
  return { authorization: `Bearer ${token}` };
}

const a = session('a', 'alice');
const b = session('b', 'bob');
const stale = session('a', 'alice', '1');
const revoked = session('a', 'revoked');
const importer = session('a', 'importer');
const foreignScope = session('b', 'alice');
const rowA = { snapshot_id: '01', label: 'only A' };
const rowB = { snapshot_id: '01', label: 'only B' };
const rowB2 = { snapshot_id: '02', label: 'B exclusive' };

await test('snapshot HTTP against the disposable PostgreSQL cluster', async t => {
  const pool = new pg.Pool({ ...db, user: 'gate_reader', password: readerPassword, max: 1 });
  const { rows: [{ pid }] } = await pool.query('SELECT pg_backend_pid() AS pid');
  const server = createServer(createSnapshotHandler({
    pool, resolveSession: req => sessions.get(req.headers.authorization),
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
          resolve([res.statusCode, JSON.parse(Buffer.concat(chunks))]);
        } catch (error) { reject(error); }
      });
    });
    req.setTimeout(5000, () => req.destroy(new Error('HTTP gate timed out')));
    req.on('error', reject);
    req.end(body);
  });
  async function assertUnscoped() {
    const { rows } = await pool.query(`SELECT pg_backend_pid() AS pid,
      (SELECT count(*)::int FROM lavic.snapshot) AS count,
      nullif(current_setting('lavic.company_id', true), '') IS NULL
        AND nullif(current_setting('lavic.actor_id', true), '') IS NULL
        AND nullif(current_setting('lavic.membership_version', true), '') IS NULL AS clear`);
    assert.deepEqual(rows, [{ pid, count: 0, clear: true }]);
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

    await t.test('requires an opaque session and ignores request-supplied scope', async () => {
      const path = '/snapshots?companyId=b&actorId=bob&membershipVersion=2';
      const fields = { 'x-company-id': 'b', 'x-actor-id': 'bob', 'x-membership-version': '2',
        'Content-Type': 'application/json' };
      const body = JSON.stringify({ companyId: 'b', actorId: 'bob', membershipVersion: '2' });
      assert.deepEqual(await call(path, fields, 'GET', body), [401, { error: 'unauthenticated' }]);
      assert.deepEqual(await call('/snapshots/01', { authorization: 'Bearer unknown' }),
        [401, { error: 'unauthenticated' }]);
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
      await t.test('revalidates a previously successful session after committed revocation', async () => {
        assert.deepEqual(await call('/snapshots/01', a), [200, rowA]);
        const result = await admin.query(`UPDATE lavic.membership SET revoked_at = now(), version = version + 1
          WHERE company_id = $1 AND actor_id = $2`, ['a', 'alice']);
        assert.equal(result.rowCount, 1);
        assert.deepEqual(await call('/snapshots/01', a), [403, { error: 'forbidden' }]);
        assert.deepEqual(await call('/snapshots/01', b), [200, rowB]);
      });
    } finally {
      await admin.end();
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
    await pool.end();
  }
});
