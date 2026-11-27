import { createHash } from 'node:crypto';
import { previewCsv } from './csv.ts';
import { reconcileBatch, type Position } from './reconcile.ts';

type Company = { synthetic: true; companyId: string };
export type Snapshot = Company & {
  version: string; coverageVersion: string | null; positions: readonly Position[];
};
export type ActivationBatch = Company & {
  batchId: string; bytes: Uint8Array; encoding?: 'utf-8' | 'windows-1252';
};
export type ActivationApproval = { approved: true; reviewId: string };

type Difference = NonNullable<ReturnType<typeof reconcileBatch>['differences']>[number];
type Refusal = { status: 'refused'; reason: 'invalid_context' | 'blocked_batch' | 'unresolved_row' |
  'unresolved_difference' | 'empty_batch' | 'settlement_requires_review' | 'link_requires_review' |
  'approval_required' | 'stale_approval' };

export function reviewActivation(current: Snapshot, incoming: ActivationBatch): Refusal |
  { status: 'reviewable'; reviewId: string; differences: Difference[] } {
  if (current.synthetic !== true || incoming.synthetic !== true || typeof current.companyId !== 'string' ||
      !current.companyId.trim() || current.companyId !== incoming.companyId ||
      typeof current.version !== 'string' || !current.version.trim() ||
      typeof incoming.batchId !== 'string' || !incoming.batchId.trim() ||
      !(incoming.bytes instanceof Uint8Array) ||
      (incoming.encoding !== undefined && incoming.encoding !== 'utf-8' && incoming.encoding !== 'windows-1252')) {
    return { status: 'refused', reason: 'invalid_context' };
  }
  const bytes = new Uint8Array(incoming.bytes);
  const preview = previewCsv(bytes, { encoding: incoming.encoding, includeRejectedIdentity: true });
  const comparison = reconcileBatch(current, { ...incoming, preview });
  if (comparison.status === 'blocked') return { status: 'refused', reason: 'blocked_batch' };
  if (preview.rows.some(row => row.state !== 'aceito')) return { status: 'refused', reason: 'unresolved_row' };
  const { differences } = comparison;
  if (differences.some(({ status }) => status === 'pendente' || status === 'baixado?')) {
    return { status: 'refused', reason: 'unresolved_difference' };
  }
  if (preview.rows.length === 1) return { status: 'refused', reason: 'empty_batch' };

  const referencedOrders = new Set(current.positions.flatMap(position =>
    position.kind === 'TITULO' && position.value.orderId !== null
      ? [JSON.stringify([position.origin.source, position.value.orderId])] : []));
  for (const { status, before: [prior], after } of differences) {
    if ((status !== 'novo' && status !== 'alterado') || !after) continue;
    if (after.kind === 'TITULO') {
      if (after.value.orderId !== null || (prior?.kind === 'TITULO' && prior.value.orderId !== null)) {
        return { status: 'refused', reason: 'link_requires_review' };
      }
      if (prior?.kind === 'TITULO' ? after.value.openCents < prior.value.openCents : after.value.openCents === 0) {
        return { status: 'refused', reason: 'settlement_requires_review' };
      }
    } else if (after.kind === 'COMPROMISSO' &&
        referencedOrders.has(JSON.stringify([after.origin.source, after.value.id]))) {
      return { status: 'refused', reason: 'link_requires_review' };
    }
  }
  const digest = createHash('sha256').update(bytes).digest('hex');
  const reviewId = createHash('sha256').update(JSON.stringify([
    'lavic-activation-v0', current, incoming.batchId, incoming.encoding ?? 'utf-8', digest, differences,
  ])).digest('hex');
  return { status: 'reviewable', reviewId, differences };
}

export function activateBatch(current: Snapshot, incoming: ActivationBatch, approval?: ActivationApproval) {
  const review = reviewActivation(current, incoming);
  if (review.status === 'refused') return review;
  if (approval?.approved !== true || typeof approval.reviewId !== 'string' || !approval.reviewId) {
    return { status: 'refused', reason: 'approval_required' } as const;
  }
  if (approval.reviewId !== review.reviewId) return { status: 'refused', reason: 'stale_approval' } as const;
  return {
    status: 'activated' as const,
    snapshot: {
      synthetic: true as const, companyId: current.companyId, version: `activation-v0:${review.reviewId}`,
      previousVersion: current.version, coverageVersion: null, coverageStatus: 'unconfirmed' as const,
      positions: review.differences.flatMap(({ status, before, after }) =>
        (status === 'novo' || status === 'alterado') && after ? [after] : before),
    },
  };
}
