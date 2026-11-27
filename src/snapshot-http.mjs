const listPath = '/snapshots';
const detailPath = /^\/snapshots\/([^/]+)$/;

function json(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...(status === 405 ? { Allow: 'GET' } : {}),
  });
  res.end(JSON.stringify(body));
}

async function readSnapshots(pool, scope, id) {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query('BEGIN READ ONLY');
    await client.query(`SELECT set_config('lavic.company_id', $1, true),
      set_config('lavic.actor_id', $2, true),
      set_config('lavic.membership_version', $3, true)`, scope);
    // Classify access and read rows against the same database snapshot.
    const { rows: [result] } = await client.query(`SELECT
      EXISTS (SELECT FROM lavic.membership) AS allowed,
      (SELECT coalesce(json_agg(s ORDER BY s.snapshot_id), '[]'::json)
        FROM (SELECT snapshot_id, label FROM lavic.snapshot
              WHERE $1::text IS NULL OR snapshot_id = $1) AS s) AS snapshots`, [id]);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { discard = true; }
    throw error;
  } finally {
    client.release(discard);
  }
}

// The host resolves an opaque credential to trusted scope, or returns no session.
export function createSnapshotHandler({ pool, resolveSession }) {
  return async (req, res) => {
    const path = req.url.split('?', 1)[0];
    const detail = detailPath.exec(path);
    if (path !== listPath && !detail) return json(res, 404, { error: 'not_found' });
    if (req.method !== 'GET') return json(res, 405, { error: 'method_not_allowed' });

    try {
      const session = await resolveSession(req);
      if (!session) return json(res, 401, { error: 'unauthenticated' });
      const scope = [session.companyId, session.actorId, session.membershipVersion];
      if (!scope.every(value => typeof value === 'string' && value && !value.includes('\0'))) {
        return json(res, 403, { error: 'forbidden' });
      }
      let id = null;
      if (detail) {
        try { id = decodeURIComponent(detail[1]); } catch { return json(res, 404, { error: 'not_found' }); }
        if (id.includes('\0')) return json(res, 404, { error: 'not_found' });
      }

      const { allowed, snapshots } = await readSnapshots(pool, scope, id);
      if (!allowed) return json(res, 403, { error: 'forbidden' });
      if (!detail) return json(res, 200, snapshots);
      if (!snapshots.length) return json(res, 404, { error: 'not_found' });
      return json(res, 200, snapshots[0]);
    } catch {
      return json(res, 500, { error: 'internal_error' });
    }
  };
}
