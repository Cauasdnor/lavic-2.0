const CAPABILITIES = ['administrar', 'importar', 'consultar'] as const;
export type Capability = typeof CAPABILITIES[number];

type Identity = Readonly<{ companyId: string; userId: string }>;
export type AccessContext = Identity & Readonly<{ synthetic: true; version: number }>;
export type Membership = Identity & Readonly<{
  version: number;
  capabilities: readonly Capability[];
  revokedAt: string | null;
}>;
export type AccessCommand = Identity & Readonly<{ eventId: string; at: string }> & (
  | Readonly<{ action: 'grant'; expectedVersion: null; capabilities: readonly Capability[] }>
  | Readonly<{ action: 'replace' | 'regrant'; expectedVersion: number; capabilities: readonly Capability[] }>
  | Readonly<{ action: 'revoke'; expectedVersion: number }>
);
export type AccessEvent = Readonly<{
  id: string;
  companyId: string;
  actorUserId: string;
  targetUserId: string;
  action: AccessCommand['action'];
  at: string;
  version: number;
}>;
export type AccessState = Readonly<{ memberships: readonly Membership[]; audit: readonly AccessEvent[] }>;

type Refusal = 'invalid-input' | 'unauthorized' | 'not-found' | 'stale-target' |
  'wrong-status' | 'last-admin' | 'duplicate-event' | 'version-limit';
export type AccessResult =
  | Readonly<{ status: 'changed' | 'unchanged'; state: AccessState }>
  | Readonly<{ status: 'refused'; reason: Refusal; state: AccessState }>;

function id(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.trim() === value;
}

function version(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function instant(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const time = new Date(value);
  return Number.isFinite(time.getTime()) && time.toISOString() === value;
}

function capabilities(values: unknown): readonly Capability[] | undefined {
  if (!Array.isArray(values) || values.length < 1 || values.length > CAPABILITIES.length) return;
  const distinct = new Set(values);
  const ordered = CAPABILITIES.filter(value => distinct.has(value));
  if (ordered.length !== values.length) return;
  return Object.freeze(ordered);
}

function sameIdentity(a: Identity, b: Identity): boolean {
  return a.companyId === b.companyId && a.userId === b.userId;
}

function snapshot(memberships: Membership[], audit: AccessEvent[]): AccessState {
  return Object.freeze({ memberships: Object.freeze(memberships), audit: Object.freeze(audit) });
}

export function createAccessState(seeds: readonly Membership[]): AccessState {
  const memberships: Membership[] = [];
  for (const seed of seeds) {
    const { companyId, userId, version: revision, revokedAt } = seed;
    const permissions = revokedAt === null ? capabilities(seed.capabilities) :
      instant(revokedAt) && Array.isArray(seed.capabilities) && seed.capabilities.length === 0 ? Object.freeze([]) : undefined;
    if (!id(companyId) || !id(userId) || !version(revision) || !permissions ||
        memberships.some(member => sameIdentity(member, seed))) throw new TypeError('Invalid synthetic membership seed');
    memberships.push(Object.freeze({ companyId, userId, version: revision, capabilities: permissions, revokedAt }));
  }
  for (const { companyId } of memberships) {
    if (!memberships.some(member => member.companyId === companyId && member.revokedAt === null &&
      member.capabilities.includes('administrar'))) throw new TypeError('Synthetic company requires an active administrator');
  }
  return snapshot(memberships, []);
}

export function hasCapability(state: AccessState, context: AccessContext | null | undefined, capability: Capability): boolean {
  return !!context && context.synthetic === true && id(context.companyId) && id(context.userId) && version(context.version) &&
    state.memberships.some(member => sameIdentity(member, context) && member.version === context.version &&
      member.revokedAt === null && member.capabilities.includes(capability));
}

export function transitionAccess(state: AccessState, context: AccessContext | null | undefined, command: AccessCommand): AccessResult {
  const refuse = (reason: Refusal): AccessResult => Object.freeze({ status: 'refused', reason, state });
  if (!hasCapability(state, context, 'administrar') || !context) return refuse('unauthorized');
  if (!command) return refuse('invalid-input');
  const { action, expectedVersion, eventId, at, companyId, userId } = command;
  if (!id(companyId) || !id(userId)) return refuse('invalid-input');
  if (companyId !== context.companyId) return refuse('not-found');
  if (!id(eventId) || !instant(at) ||
      (action !== 'grant' && action !== 'replace' && action !== 'revoke' && action !== 'regrant') ||
      (action === 'grant' ? expectedVersion !== null : !version(expectedVersion))) return refuse('invalid-input');
  const permissions = action === 'revoke' ? Object.freeze<Capability[]>([]) : capabilities(command.capabilities);
  if (!permissions) return refuse('invalid-input');

  const target = state.memberships.find(member => member.companyId === companyId && member.userId === userId);
  if (action === 'grant') {
    if (target) return refuse('wrong-status');
  } else {
    if (!target) return refuse('not-found');
    if (target.version !== expectedVersion) return refuse('stale-target');
    if ((action === 'regrant') !== (target.revokedAt !== null)) return refuse('wrong-status');
    if (action === 'replace' && target.capabilities.length === permissions.length &&
        target.capabilities.every((capability, index) => capability === permissions[index])) {
      return Object.freeze({ status: 'unchanged', state });
    }
    if (target.capabilities.includes('administrar') && !permissions.includes('administrar') &&
        !state.memberships.some(member => member !== target && member.companyId === companyId &&
          member.revokedAt === null && member.capabilities.includes('administrar'))) return refuse('last-admin');
  }

  const revision = (target?.version ?? 0) + 1;
  if (!version(revision)) return refuse('version-limit');
  if (state.audit.some(event => event.companyId === companyId && event.id === eventId)) return refuse('duplicate-event');
  const membership = Object.freeze({ companyId, userId, version: revision, capabilities: permissions,
    revokedAt: action === 'revoke' ? at : null });
  const event = Object.freeze({ id: eventId, companyId, actorUserId: context.userId, targetUserId: userId, action, at, version: revision });
  const memberships = target ? state.memberships.map(member => member === target ? membership : member) : [...state.memberships, membership];
  return Object.freeze({ status: 'changed', state: snapshot(memberships, [...state.audit, event]) });
}
