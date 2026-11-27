type Scope = Readonly<{ companyId: string; snapshotVersion: string; orderId: string; baseDate: string }>;
type TitleKey = readonly [source: string, direction: 'P' | 'R', id: string, installment: string];
type Link = Readonly<{ title: TitleKey; convertedCents: number; openCents: number }>;
type Cancellation = Readonly<{ id: string; amountCents: number; confirmedOn: string; confirmedBy: string }>;
type Payment = Readonly<{ date: string; amountCents: number }>;
type Confirmed = { state: 'confirmed' };

export type ResidualInput = Readonly<{
  synthetic: true;
  scope: Scope;
  assumedCents: number;
  evidence?: Readonly<{
    scope: Scope;
    state: 'complete' | 'incomplete';
    links: readonly (Link & { state: 'confirmed' | 'ambiguous' })[];
    cancellations: readonly (Cancellation & { state: 'confirmed' | 'pending' })[];
  }>;
  schedule?: readonly Payment[];
}>;

type EvidenceTotals = {
  scope: Scope;
  assumedCents: number;
  convertedCents: number;
  cancelledCents: number;
  openCents: number;
  links: readonly (Link & Confirmed)[];
  cancellations: readonly (Cancellation & Confirmed)[];
};
type Reason = 'invalid-context' | 'invalid-assumed-amount' | 'missing-evidence' | 'scope-mismatch' |
  'unconfirmed-evidence' | 'invalid-title' | 'duplicate-title' | 'invalid-cancellation' | 'duplicate-cancellation' |
  'deductions-exceed-order' | 'missing-schedule' | 'invalid-schedule' | 'schedule-mismatch';
export type ResidualResult = { status: 'pending'; reason: Reason } |
  (EvidenceTotals & ({ status: 'zero'; residualCents: 0 } |
    { status: 'reconciled'; residualCents: number; schedule: readonly Payment[] }));

const pending = (reason: Reason): ResidualResult => ({ status: 'pending', reason });
const id = (value: unknown): value is string => typeof value === 'string' && value.length > 0 &&
  value === value.trim() && !/[\u0000-\u001f\u007f-\u009f]/.test(value);
const cents = (value: unknown, minimum: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum;

function civilDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export function calculateResidual(input: ResidualInput): ResidualResult {
  const scope = input?.scope;
  if (input?.synthetic !== true || !id(scope?.companyId) || !id(scope.snapshotVersion) ||
      !id(scope.orderId) || !civilDate(scope.baseDate)) return pending('invalid-context');
  const { assumedCents, evidence, schedule } = input;
  const { companyId, snapshotVersion, orderId, baseDate } = scope;
  if (!cents(assumedCents, 0)) return pending('invalid-assumed-amount');
  if (evidence?.state !== 'complete' || !Array.isArray(evidence.links) || !Array.isArray(evidence.cancellations)) {
    return pending('missing-evidence');
  }
  if (evidence.scope?.companyId !== companyId || evidence.scope.snapshotVersion !== snapshotVersion ||
      evidence.scope.orderId !== orderId || evidence.scope.baseDate !== baseDate) return pending('scope-mismatch');

  const links: (Link & Confirmed)[] = [];
  const cancellations: (Cancellation & Confirmed)[] = [];
  const titleKeys = new Set<string>();
  const cancellationIds = new Set<string>();
  let converted = 0n, open = 0n, cancelled = 0n;
  for (const link of evidence.links) {
    if (link?.state !== 'confirmed') return pending('unconfirmed-evidence');
    const { title, convertedCents, openCents } = link;
    if (!Array.isArray(title) || title.length !== 4 || !id(title[0]) || title[1] !== 'P' ||
        !id(title[2]) || !id(title[3]) || !cents(convertedCents, 1) || !cents(openCents, 0) ||
        openCents > convertedCents) return pending('invalid-title');
    const key: TitleKey = [title[0], title[1], title[2], title[3]];
    const token = JSON.stringify(key);
    if (titleKeys.has(token)) return pending('duplicate-title');
    titleKeys.add(token);
    converted += BigInt(convertedCents);
    open += BigInt(openCents);
    links.push({ title: key, state: 'confirmed', convertedCents, openCents });
  }
  for (const cancellation of evidence.cancellations) {
    if (cancellation?.state !== 'confirmed') return pending('unconfirmed-evidence');
    const { id: cancellationId, amountCents, confirmedOn, confirmedBy } = cancellation;
    if (!id(cancellationId) || !cents(amountCents, 1) || !civilDate(confirmedOn) || confirmedOn > baseDate ||
        !id(confirmedBy)) return pending('invalid-cancellation');
    if (cancellationIds.has(cancellationId)) return pending('duplicate-cancellation');
    cancellationIds.add(cancellationId);
    cancelled += BigInt(amountCents);
    cancellations.push({ id: cancellationId, state: 'confirmed', amountCents, confirmedOn, confirmedBy });
  }
  const residual = BigInt(assumedCents) - converted - cancelled;
  if (residual < 0n) return pending('deductions-exceed-order');
  // Open ≤ converted and all remaining totals are bounded by the validated assumed cents.
  const totals = { scope: { companyId, snapshotVersion, orderId, baseDate }, assumedCents,
    convertedCents: Number(converted), cancelledCents: Number(cancelled), openCents: Number(open), links, cancellations };
  if (schedule !== undefined && !Array.isArray(schedule)) return pending('invalid-schedule');
  if (residual === 0n) return schedule?.length ? pending('schedule-mismatch') :
    { status: 'zero', residualCents: 0, ...totals };
  if (!schedule?.length) return pending('missing-schedule');

  const payments: Payment[] = [];
  const dates = new Set<string>();
  let scheduled = 0n;
  for (const payment of schedule) {
    if (!payment || !civilDate(payment.date) || payment.date <= baseDate || dates.has(payment.date) ||
        !cents(payment.amountCents, 1)) return pending('invalid-schedule');
    dates.add(payment.date);
    scheduled += BigInt(payment.amountCents);
    payments.push({ date: payment.date, amountCents: payment.amountCents });
  }
  if (scheduled !== residual) return pending('schedule-mismatch');
  return { status: 'reconciled', residualCents: Number(residual), ...totals, schedule: payments };
}
