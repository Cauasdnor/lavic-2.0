import { createHash } from 'node:crypto';

const checks = ['balances', 'arrears', 'payroll', 'taxes', 'unbilledOrders'] as const;
const purchaseOptions = ['cash', 'term', 'staged'] as const;
type Check = typeof checks[number];
type PurchaseOption = typeof purchaseOptions[number];
type Option = 'none' | PurchaseOption;
type CivilDate = string;
type Premise = Readonly<{ id: string; version: string }>;

type Confirmation = Readonly<{
  snapshotVersion: string;
} & ({ state: 'confirmed' | 'confirmed-absent'; confirmedOn: CivilDate; validThrough: CivilDate }
  | { state: 'estimated' | 'pending'; confirmedOn?: CivilDate; validThrough?: CivilDate })>;
type Position = Readonly<{ accountId: string; balanceCents: number; reconciled: boolean }>;
type Movement = Readonly<{
  id: string;
  amountCents: number;
  dueDate: CivilDate;
  expectedDate: CivilDate | null;
  accountId?: string | null;
  rescheduleConfirmed?: boolean;
  reflectedInOpening?: boolean;
} & ({ kind: 'receivable' | 'payable' } | { kind: 'residual'; residualReconciled: boolean })>;
type Payment = Readonly<{ date: CivilDate; amountCents: number }>;
type Terms = Readonly<{ state: 'confirmed'; priceCents: number; feesCents: number; payments: readonly Payment[] }
  | { state: 'pending' }>;

export type ProjectionInput = Readonly<{
  baseDate: CivilDate;
  evaluationDate: CivilDate;
  snapshotVersion: string;
  premise: Premise;
  coverage: Readonly<{ version: string; confirmations: Readonly<Partial<Record<Check, Confirmation>>> }>;
  positions: readonly Position[];
  movements: readonly Movement[];
  reserveCents: number;
  includeRescheduledReceivables: boolean;
  purchasePrincipalCents: number;
  conditions: Readonly<Partial<Record<PurchaseOption, Terms>>>;
}>;

type Classification = 'inconclusive' | 'negative-balance' | 'below-reserve' | 'at-reserve' | 'above-reserve';
type Day = { date: CivilDate; balanceCents: number; accounts: { accountId: string; balanceCents: number }[] };
type Scenario = { classification: 'missing-conditions' } | {
  classification: Classification;
  daily: Day[];
  worst: { date: CivilDate; balanceCents: number };
  headroomCents: number;
  within: Payment[];
  after: Payment[];
};
type Pending = { blocking: boolean } & (
  | { reason: 'coverage'; check: Check }
  | { reason: 'coverage-conflict'; check: 'unbilledOrders' }
  | { reason: 'no-positions' }
  | { reason: 'unreconciled-balance'; position: Position }
  | { reason: 'unknown-account' | 'unreconciled-residual' | 'unconfirmed-date' | 'rescheduled-receivable-excluded'; movement: Movement }
);
export type Projection = {
  baseDate: CivilDate;
  evaluationDate: CivilDate;
  reserveCents: number;
  premise: Premise;
  versions: { snapshot: string; coverage: string; premise: string; rules: string };
  inputHash: string;
  pending: Pending[];
  scenarios: Record<Option, Scenario>;
};

const rules = '1.1';
export { rules as projectionRulesVersion };
const dayMilliseconds = 86_400_000;
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.entries(item).sort(([a], [b]) => compare(a, b)));
  });
}

function requireId(value: string, label: string): void {
  if (typeof value !== 'string' || !value.trim()) throw new RangeError(`Missing ${label}`);
}

function dayNumber(date: CivilDate): number {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000')) {
    throw new RangeError(`Invalid civil date: ${date}`);
  }
  const time = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date) {
    throw new RangeError(`Invalid civil date: ${date}`);
  }
  return time / dayMilliseconds;
}

function cents(value: number, min = -Number.MAX_SAFE_INTEGER): bigint {
  if (!Number.isSafeInteger(value) || value < min) throw new RangeError('Invalid whole cents');
  return BigInt(value);
}

function outputCents(value: bigint): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new RangeError('Cent amount exceeds safe integer range');
  return result;
}

function classify(balance: number, headroom: number): Classification {
  return balance < 0 ? 'negative-balance' : headroom < 0 ? 'below-reserve'
    : headroom === 0 ? 'at-reserve' : 'above-reserve';
}

function prepareTerms(terms: Terms | undefined): Terms | undefined {
  if (terms?.state !== 'confirmed') return terms;
  cents(terms.priceCents, 1);
  cents(terms.feesCents, 0);
  const payments = terms.payments.map(payment => {
    dayNumber(payment.date);
    cents(payment.amountCents, 1);
    return { ...payment };
  }).sort((a, b) => compare(a.date, b.date) || a.amountCents - b.amountCents);
  return { ...terms, payments };
}

type Deltas = { consolidated: bigint; accounts: Map<string, bigint> };

function scenario(dates: CivilDate[], opening: Map<string, bigint>, deltas: Map<CivilDate, Deltas>,
  payments: readonly Payment[], reserveCents: number, blocked: boolean): Scenario {
  const end = dates[dates.length - 1];
  const within = payments.filter(payment => payment.date <= end);
  const after = payments.filter(payment => payment.date > end);
  const spend = new Map<CivilDate, bigint>();
  for (const { date, amountCents } of within) spend.set(date, (spend.get(date) ?? 0n) + cents(amountCents, 1));
  const accounts = new Map(opening);
  let balance = [...accounts.values()].reduce((total, item) => total + item, 0n);
  const daily = dates.map(date => {
    const delta = deltas.get(date);
    balance += (delta?.consolidated ?? 0n) - (spend.get(date) ?? 0n);
    for (const [id, amount] of delta?.accounts ?? []) accounts.set(id, accounts.get(id)! + amount);
    return {
      date,
      balanceCents: outputCents(balance),
      accounts: [...accounts].map(([accountId, amount]) => ({ accountId, balanceCents: outputCents(amount) })),
    };
  });
  const { date, balanceCents } = daily.reduce((min, row) => row.balanceCents < min.balanceCents ? row : min);
  const headroomCents = outputCents(cents(balanceCents) - cents(reserveCents, 0));
  return { classification: blocked ? 'inconclusive' : classify(balanceCents, headroomCents),
    daily, worst: { date, balanceCents }, headroomCents, within, after };
}

export function project(input: ProjectionInput): Projection {
  const { baseDate, evaluationDate, reserveCents } = input;
  const base = dayNumber(baseDate);
  if (dayNumber(evaluationDate) < base) throw new RangeError('Evaluation date precedes base date');
  requireId(input.snapshotVersion, 'snapshot version');
  requireId(input.coverage.version, 'coverage version');
  const premise = { ...input.premise };
  requireId(premise.id, 'premise ID');
  requireId(premise.version, 'premise version');
  cents(reserveCents, 0);
  const principal = cents(input.purchasePrincipalCents, 1);
  const dates = Array.from({ length: 30 }, (_, i) => new Date((base + i + 1) * dayMilliseconds).toISOString().split('T')[0]);
  dayNumber(dates[dates.length - 1]);
  const pending: Pending[] = [];
  for (const check of checks) {
    const confirmation = input.coverage.confirmations[check];
    if (confirmation?.state === 'confirmed' || confirmation?.state === 'confirmed-absent') {
      dayNumber(confirmation.confirmedOn);
      dayNumber(confirmation.validThrough);
    }
    if (!confirmation || confirmation.snapshotVersion !== input.snapshotVersion ||
        (confirmation.state !== 'confirmed' && confirmation.state !== 'confirmed-absent') ||
        confirmation.confirmedOn > evaluationDate || confirmation.validThrough < evaluationDate) {
      pending.push({ reason: 'coverage', check, blocking: true });
    } else if (check === 'unbilledOrders' && confirmation.state === 'confirmed-absent' &&
        input.movements.some(movement => movement.kind === 'residual')) {
      pending.push({ reason: 'coverage-conflict', check, blocking: true });
    }
  }
  const opening = new Map<string, bigint>();
  const known = new Set<string>();
  const positions = [...input.positions].sort((a, b) => compare(a.accountId, b.accountId));
  if (!positions.length) pending.push({ reason: 'no-positions', blocking: true });
  for (const position of positions) {
    requireId(position.accountId, 'account ID');
    if (known.has(position.accountId)) throw new RangeError('Duplicate account ID');
    known.add(position.accountId);
    const balance = cents(position.balanceCents);
    if (position.reconciled === true) opening.set(position.accountId, balance);
    else pending.push({ reason: 'unreconciled-balance', position: { ...position }, blocking: true });
  }
  const deltas = new Map<CivilDate, Deltas>();
  const movements = [...input.movements].sort((a, b) => compare(a.id, b.id));
  const seen = new Set<string>();
  for (const row of movements) {
    const movement = { ...row };
    requireId(movement.id, 'movement ID');
    if (seen.has(movement.id)) throw new RangeError('Duplicate movement ID');
    seen.add(movement.id);
    const { accountId, dueDate, expectedDate, kind, rescheduleConfirmed } = movement;
    if (kind !== 'receivable' && kind !== 'payable' && kind !== 'residual') throw new RangeError('Invalid movement kind');
    const amount = cents(movement.amountCents, 1) * (kind === 'receivable' ? 1n : -1n);
    dayNumber(dueDate);
    if (expectedDate !== null) dayNumber(expectedDate);
    const overdue = dueDate < baseDate;
    if (accountId && !known.has(accountId)) {
      pending.push({ reason: 'unknown-account', movement, blocking: true });
      continue;
    }
    if (kind === 'residual' && movement.residualReconciled !== true) {
      pending.push({ reason: 'unreconciled-residual', movement, blocking: true });
      continue;
    }
    if (expectedDate === baseDate && movement.reflectedInOpening === true) continue;
    if (expectedDate === null || expectedDate <= baseDate || (overdue && rescheduleConfirmed !== true)) {
      pending.push({ reason: 'unconfirmed-date', movement, blocking: kind !== 'receivable' });
      continue;
    }
    if (kind === 'receivable' && overdue && input.includeRescheduledReceivables !== true) {
      pending.push({ reason: 'rescheduled-receivable-excluded', movement, blocking: false });
      continue;
    }
    if (expectedDate > dates[dates.length - 1] || (accountId && !opening.has(accountId))) continue;
    const delta = deltas.get(expectedDate) ?? { consolidated: 0n, accounts: new Map<string, bigint>() };
    delta.consolidated += amount;
    if (accountId) delta.accounts.set(accountId, (delta.accounts.get(accountId) ?? 0n) + amount);
    deltas.set(expectedDate, delta);
  }
  const blocked = pending.some(item => item.blocking);
  const conditions = { ...input.conditions };
  for (const option of purchaseOptions) {
    const terms = prepareTerms(conditions[option]);
    if (terms) conditions[option] = terms;
  }
  function purchase(option: PurchaseOption): Scenario {
    const terms = conditions[option];
    if (terms?.state !== 'confirmed' || !terms.payments.length ||
        BigInt(terms.priceCents) !== principal || (option !== 'term' && terms.feesCents !== 0) ||
        (option === 'cash' && terms.payments.length !== 1) ||
        terms.payments.some(({ date }) => date <= baseDate || date < evaluationDate) ||
        terms.payments.reduce((sum, payment) => sum + BigInt(payment.amountCents), 0n) !==
          principal + BigInt(terms.feesCents)) {
      return { classification: 'missing-conditions' };
    }
    return scenario(dates, opening, deltas, terms.payments, reserveCents, blocked);
  }
  const scenarios = { none: scenario(dates, opening, deltas, [], reserveCents, blocked),
    cash: purchase('cash'), term: purchase('term'), staged: purchase('staged') };
  const canonical = canonicalJson({ rulesVersion: rules, input: { ...input, positions, movements, conditions } });
  return {
    baseDate, evaluationDate, reserveCents, premise,
    versions: { snapshot: input.snapshotVersion, coverage: input.coverage.version, premise: premise.version, rules },
    inputHash: createHash('sha256').update(canonical).digest('hex'),
    pending, scenarios,
  };
}
