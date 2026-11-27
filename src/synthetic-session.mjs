import { randomBytes } from 'node:crypto';

// The local host is the only issuer. HTTP callers can only present a token.
export function createSyntheticSessionStore({ now = () => performance.now(), ttlMs = 15 * 60_000 } = {}) {
  if (!Number.isSafeInteger(ttlMs) || ttlMs <= 0) throw new RangeError('Invalid session lifetime');
  const sessions = new Map();

  function issue({ companyId, actorId, membershipVersion }) {
    if (![companyId, actorId, membershipVersion].every(value =>
      typeof value === 'string' && value.length > 0 && !value.includes('\0')) ||
      !/^[1-9][0-9]*(?![\s\S])/.test(membershipVersion)) {
      throw new TypeError('Invalid synthetic session scope');
    }
    const time = now();
    if (!Number.isFinite(time)) throw new RangeError('Invalid session clock reading');
    const expiresAt = time + ttlMs;
    if (!Number.isFinite(expiresAt) || expiresAt <= time) throw new RangeError('Invalid session deadline');
    for (const [token, session] of sessions) {
      if (session.expiresAt <= time) sessions.delete(token);
    }
    const token = randomBytes(32).toString('base64url');
    sessions.set(token, {
      scope: Object.freeze({ companyId, actorId, membershipVersion }),
      expiresAt,
    });
    return token;
  }

  function resolveSession(req) {
    const header = req.headers.authorization;
    // Node can discard repeated Authorization values from req.headers.
    if (typeof header !== 'string' || header.length !== 50 ||
        req.headersDistinct?.authorization?.length > 1) return undefined;
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(header)?.[1];
    const session = sessions.get(token);
    if (!session) return undefined;
    const time = now();
    if (!Number.isFinite(time)) return undefined;
    if (time >= session.expiresAt) {
      sessions.delete(token);
      return undefined;
    }
    return session.scope;
  }

  return { issue, resolveSession, revoke: token => sessions.delete(token) };
}
