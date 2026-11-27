import { createHash } from 'node:crypto';
import type { Snapshot } from './activate.ts';

const checks = ['balances', 'arrears', 'payroll', 'taxes', 'unbilledOrders'] as const;
const format = 'coverage-v0';
export type CoverageCheck = typeof checks[number];
export type CoverageContext = Readonly<Pick<Snapshot, 'synthetic' | 'companyId' | 'version'>>;
type Confirmation = { confirmedBy: string; confirmedOn: string; validThrough: string };
export type CoverageItem = Readonly<{ note?: string } & (
  | ({ state: 'confirmed'; amountCents: number } & Confirmation)
  | ({ state: 'confirmed-absent' } & Confirmation)
  | { state: 'estimated'; amountCents: number }
  | { state: 'not-informed' }
)>;
type Items = Readonly<Record<CoverageCheck, CoverageItem>>;
export type CoverageVersion = Readonly<{
  companyId: string;
  snapshotVersion: string;
  version: string;
  previousVersion: string | null;
  items: Items;
}>;
export type CoverageReading = {
  status: 'complete' | 'partial';
  missing: CoverageCheck[];
  expired: CoverageCheck[];
  pending: CoverageCheck[];
  estimated: CoverageCheck[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function validateContext(context: CoverageContext): void {
  if (context?.synthetic !== true || !isId(context.companyId) || !isId(context.version)) {
    throw new RangeError('Invalid synthetic coverage context');
  }
}

function civilDate(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) {
    throw new RangeError('Invalid coverage civil date');
  }
  const time = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) {
    throw new RangeError('Invalid coverage civil date');
  }
}

function normalizeItem(item: unknown): CoverageItem {
  if (!isRecord(item)) throw new RangeError('Invalid coverage item');
  const { state, note, amountCents, confirmedBy, confirmedOn, validThrough } = item;
  const confirmed = state === 'confirmed' || state === 'confirmed-absent';
  const hasAmount = state === 'confirmed' || state === 'estimated';
  const fields = ['state', 'note', ...(hasAmount ? ['amountCents'] : []),
    ...(confirmed ? ['confirmedBy', 'confirmedOn', 'validThrough'] : [])];
  if ((!confirmed && state !== 'estimated' && state !== 'not-informed') ||
      (note !== undefined && typeof note !== 'string') || Object.keys(item).some(key => !fields.includes(key))) {
    throw new RangeError('Invalid coverage item fields');
  }
  const annotation = note === undefined ? {} : { note };
  let amount = 0;
  if (hasAmount) {
    if (typeof amountCents !== 'number' || !Number.isSafeInteger(amountCents)) {
      throw new RangeError('Invalid whole cents in coverage');
    }
    amount = amountCents === 0 ? 0 : amountCents;
  }
  if (confirmed) {
    if (!isId(confirmedBy)) throw new RangeError('Missing synthetic confirmer');
    civilDate(confirmedOn);
    civilDate(validThrough);
    if (validThrough < confirmedOn) throw new RangeError('Coverage validity precedes confirmation');
    const provenance = { confirmedBy, confirmedOn, validThrough };
    return state === 'confirmed'
      ? Object.freeze({ state, amountCents: amount, ...provenance, ...annotation })
      : Object.freeze({ state, ...provenance, ...annotation });
  }
  return state === 'estimated'
    ? Object.freeze({ state, amountCents: amount, ...annotation })
    : Object.freeze({ state, ...annotation });
}

function normalizeItems(items: unknown, allowOmitted: boolean): Items {
  if (!isRecord(items) || Object.keys(items).some(key => !checks.some(check => check === key))) {
    throw new RangeError('Invalid coverage checklist');
  }
  const ordered = checks.map(check => [check, normalizeItem(
    allowOmitted && !Object.hasOwn(items, check) ? { state: 'not-informed' } : items[check],
  )] as const);
  return Object.freeze(Object.fromEntries(ordered) as Record<CoverageCheck, CoverageItem>);
}

function versionId(context: CoverageContext, previousVersion: string | null, items: Items): string {
  const envelope = [format, context.companyId, context.version, previousVersion, items];
  return `${format}:${createHash('sha256').update(JSON.stringify(envelope)).digest('hex')}`;
}

function checkedVersion(context: CoverageContext, coverage: CoverageVersion): Pick<CoverageVersion, 'version' | 'items'> {
  if (!coverage || coverage.companyId !== context.companyId || coverage.snapshotVersion !== context.version) {
    throw new RangeError('Coverage belongs to a different company or snapshot');
  }
  const { version, previousVersion } = coverage;
  if (previousVersion !== null && (typeof previousVersion !== 'string' ||
      !/^coverage-v0:[a-f0-9]{64}$/.test(previousVersion))) {
    throw new RangeError('Invalid predecessor coverage version');
  }
  const items = normalizeItems(coverage.items, false);
  if (version !== versionId(context, previousVersion, items)) throw new RangeError('Invalid coverage version');
  return { version, items };
}

export function recordCoverage(context: CoverageContext, items: Partial<Items>,
  previous?: CoverageVersion): CoverageVersion {
  validateContext(context);
  const previousVersion = previous === undefined ? null : checkedVersion(context, previous).version;
  const normalized = normalizeItems(items, true);
  return Object.freeze({
    companyId: context.companyId, snapshotVersion: context.version,
    version: versionId(context, previousVersion, normalized), previousVersion, items: normalized,
  });
}

export function evaluateCoverage(context: CoverageContext, evaluationDate: string,
  coverage?: CoverageVersion): CoverageReading {
  validateContext(context);
  civilDate(evaluationDate);
  const items = coverage === undefined ? undefined : checkedVersion(context, coverage).items;
  const reading: CoverageReading = { status: 'complete', missing: [], expired: [], pending: [], estimated: [] };
  for (const check of checks) {
    const item = items?.[check];
    if (!item || item.state === 'not-informed') reading.missing.push(check);
    else if (item.state === 'estimated') reading.estimated.push(check);
    else if (item.confirmedOn > evaluationDate) reading.pending.push(check);
    else if (item.validThrough < evaluationDate) reading.expired.push(check);
    else continue;
    reading.status = 'partial';
  }
  return reading;
}
