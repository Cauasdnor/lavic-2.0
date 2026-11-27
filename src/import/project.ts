import { project, type Projection, type ProjectionInput } from '../engine.ts';
import { activateBatch, type ActivationApproval, type ActivationBatch, type Snapshot } from './activate.ts';
import { evaluateCoverage, type CoverageCheck, type CoverageReading, type CoverageVersion } from './coverage.ts';
import { previewCsv } from './csv.ts';

type AccountKey = readonly [source: string, id: string];
type TitleKey = readonly [source: string, direction: 'P' | 'R', id: string, installment: string];
export type ActivatedReviewInput = Readonly<{
  current: Snapshot;
  incoming: ActivationBatch;
  approval: ActivationApproval;
  companyId: string;
  snapshotVersion: string;
  baseDate: string;
  evaluationDate: string;
  coverageVersion: string | null;
  coverage?: CoverageVersion;
  evidence: Readonly<{
    companyId: string;
    snapshotVersion: string;
    baseDate: string;
    reconciledAccounts: readonly AccountKey[];
    titles?: readonly Readonly<{ title: TitleKey; state: 'reflected-in-opening' | 'reschedule-confirmed'; date: string }>[];
  }>;
  premise: ProjectionInput['premise'] & Pick<ProjectionInput, 'reserveCents' | 'includeRescheduledReceivables'>;
  scenario: Pick<ProjectionInput, 'purchasePrincipalCents' | 'conditions'>;
}>;

type RefusalReason = 'activation_refused' | 'snapshot_mismatch' | 'cutoff_mismatch' | 'coverage_mismatch' |
  'invalid_evidence' | 'no_reconciled_balance' | 'unreconciled_commitment' | 'ambiguous_position' | 'invalid_projection';
type Refusal = { status: 'refused'; reason: RefusalReason; message: string };
type Result = Refusal | { status: 'projected'; projection: Projection; coverage: CoverageReading };
const refuse = (reason: RefusalReason, message: string): Refusal => ({ status: 'refused', reason, message });
const id = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
const accountKey = (source: string, account: string) => JSON.stringify([source, account]);
const validKey = (key: unknown, size: number) => Array.isArray(key) && key.length === size && [...key].every(id);
function civilDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

// Replay the archived approval: successor rows alone cannot prove the batch cutoff or its review digest.
export function projectActivatedReview(input: ActivatedReviewInput): Result {
  const { current, incoming, approval, companyId, snapshotVersion, baseDate, evaluationDate, evidence, premise, scenario } = input;
  const activated = activateBatch(current, incoming, approval);
  if (activated.status === 'refused') return refuse('activation_refused', `Activation refused: ${activated.reason}`);
  const { snapshot } = activated;
  if (snapshot.companyId !== companyId || snapshot.version !== snapshotVersion) {
    return refuse('snapshot_mismatch', 'The reviewed activation does not match the pinned company and snapshot.');
  }
  const batch = previewCsv(incoming.bytes, { encoding: incoming.encoding }).batch;
  if (!batch || batch.baseDate !== baseDate) return refuse('cutoff_mismatch', 'The cutoff does not match the approved batch header.');
  if (!civilDate(evaluationDate) || evaluationDate < baseDate) {
    return refuse('invalid_projection', 'An explicit evaluation date at or after the cutoff is required.');
  }
  if ((input.coverage === undefined ? null : input.coverage?.version) !== input.coverageVersion) {
    return refuse('coverage_mismatch', 'The archived checklist does not match the pinned coverage version.');
  }
  let coverage: CoverageReading;
  try {
    // Validate the archive even when none of its confirmations is currently effective.
    coverage = evaluateCoverage(snapshot, evaluationDate, input.coverage);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return refuse('coverage_mismatch', error.message);
  }
  const confirmations: Record<string, ProjectionInput['coverage']['confirmations'][CoverageCheck]> = {};
  if (input.coverage) {
    for (const [check, item] of Object.entries(input.coverage.items)) {
      if (item.state === 'confirmed' || item.state === 'confirmed-absent') {
        confirmations[check] = { state: item.state, snapshotVersion,
          confirmedOn: item.confirmedOn, validThrough: item.validThrough };
      }
    }
  }

  if (evidence?.companyId !== companyId || evidence.snapshotVersion !== snapshotVersion || evidence.baseDate !== baseDate ||
      !Array.isArray(evidence.reconciledAccounts) || (evidence.titles !== undefined && !Array.isArray(evidence.titles))) {
    return refuse('invalid_evidence', 'Attestations must be explicit and pinned to this company, snapshot and cutoff.');
  }
  const positions: ProjectionInput['positions'][number][] = [];
  const movements: ProjectionInput['movements'][number][] = [];
  const accounts = new Set<string>();
  const opening = new Set<string>();
  const titles = new Set<string>();
  const reconciled = new Set<string>();
  const titleEvidence = new Map<string, NonNullable<ActivatedReviewInput['evidence']['titles']>[number]>();
  for (const key of evidence.reconciledAccounts) {
    if (!validKey(key, 2)) return refuse('invalid_evidence', 'Invalid balance attestation.');
    const encoded = accountKey(key[0], key[1]);
    if (reconciled.has(encoded)) {
      return refuse('invalid_evidence', 'Duplicate or invalid balance attestation.');
    }
    reconciled.add(encoded);
  }
  for (const proof of evidence.titles ?? []) {
    if (!proof || !validKey(proof.title, 4) || !['P', 'R'].includes(proof.title[1]) ||
        (proof.state !== 'reflected-in-opening' && proof.state !== 'reschedule-confirmed')) {
      return refuse('invalid_evidence', 'Invalid title attestation.');
    }
    const encoded = JSON.stringify([...proof.title]);
    if (titleEvidence.has(encoded)) {
      return refuse('invalid_evidence', 'Duplicate or invalid title attestation.');
    }
    titleEvidence.set(encoded, proof);
  }

  for (const row of snapshot.positions) {
    if (!civilDate(row.origin.baseDate) || row.origin.baseDate > baseDate || !id(row.origin.source) || !id(row.value.id)) {
      return refuse('ambiguous_position', 'A position has invalid identity or originates after the cutoff.');
    }
    if (row.kind === 'COMPROMISSO' || (row.kind === 'TITULO' && row.value.orderId !== null)) {
      return refuse('unreconciled_commitment', 'Commitments and linked titles require residual reconciliation.');
    }
    if (row.kind !== 'CONTA') continue;
    const accountId = accountKey(row.origin.source, row.value.id);
    if (accounts.has(accountId)) return refuse('ambiguous_position', 'Duplicate account identity.');
    accounts.add(accountId);
    const attested = reconciled.delete(accountId);
    const isOpening = attested && row.value.balanceDate === baseDate;
    if (isOpening) opening.add(accountId);
    positions.push({ accountId, balanceCents: row.value.balanceCents, reconciled: isOpening });
  }
  if (reconciled.size) return refuse('invalid_evidence', 'A balance attestation names an account outside the snapshot.');
  if (!opening.size) {
    return refuse('no_reconciled_balance', 'No attested account balance is dated at the cutoff.');
  }
  for (const row of snapshot.positions) {
    if (row.kind !== 'TITULO') continue;
    const { direction, id: titleId, installment, dueDate, expectedDate, accountId, openCents } = row.value;
    const key = JSON.stringify([row.origin.source, direction, titleId, installment]);
    if ((direction !== 'R' && direction !== 'P') || !id(installment) || titles.has(key)) {
      return refuse('ambiguous_position', 'Duplicate or invalid title identity.');
    }
    titles.add(key);
    const proof = titleEvidence.get(key);
    if (openCents === 0) continue;
    const account = accountId === null ? null : accountKey(row.origin.source, accountId);
    if (account !== null && !accounts.has(account)) {
      return refuse('ambiguous_position', 'An open title refers to an account missing in its source.');
    }
    const forecast = expectedDate ?? (dueDate >= baseDate ? dueDate : null);
    if (proof) {
      titleEvidence.delete(key);
      const valid = proof.state === 'reflected-in-opening'
        ? proof.date === baseDate && forecast === baseDate && account !== null && opening.has(account)
        : dueDate < baseDate && expectedDate !== null && proof.date === expectedDate && expectedDate > baseDate;
      if (!valid) return refuse('invalid_evidence', 'Title attestation does not match its date, account or cutoff.');
    }
    movements.push({ id: key, kind: direction === 'R' ? 'receivable' : 'payable', amountCents: openCents,
      dueDate, expectedDate: forecast, accountId: account, reflectedInOpening: proof?.state === 'reflected-in-opening',
      rescheduleConfirmed: proof?.state === 'reschedule-confirmed' });
  }
  if (titleEvidence.size) return refuse('invalid_evidence', 'A title attestation does not name an open title in the snapshot.');
  if (typeof premise?.includeRescheduledReceivables !== 'boolean' || !scenario?.conditions) {
    return refuse('invalid_projection', 'An explicit versioned premise and scenario conditions are required.');
  }
  try {
    const projection = project({ baseDate, evaluationDate, snapshotVersion, positions, movements,
      premise: { id: premise.id, version: premise.version }, reserveCents: premise.reserveCents,
      includeRescheduledReceivables: premise.includeRescheduledReceivables,
      coverage: { version: input.coverageVersion ?? 'unconfirmed', confirmations },
      purchasePrincipalCents: scenario.purchasePrincipalCents, conditions: scenario.conditions });
    return { status: 'projected', projection, coverage };
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return refuse('invalid_projection', error.message);
  }
}
