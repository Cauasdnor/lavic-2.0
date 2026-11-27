import { activateBatch, reviewActivation, type ActivationApproval, type Snapshot } from './activate.ts';
import { recordCoverage } from './coverage.ts';
import type { ActivatedReviewInput } from './project.ts';

export const projectionChoices = {
  missing: 'Sem cobertura registrada',
  complete: 'Checklist vigente completo',
  estimated: 'Folha de pagamento estimada',
  expired: 'Confirmação de impostos vencida',
  refused: 'Teste de recusa: sem atestação de saldos',
} as const;
export type ProjectionChoice = keyof typeof projectionChoices;

// A closed archive from the independent Demo 06 ledger, not the Demo 04/05 exercise.
export function projectionExercise(bytes: Uint8Array) {
  const companyId = 'empresa-projecao-sintetica';
  const current: Snapshot = {synthetic:true, companyId, version:'retrato-inicial', coverageVersion:null, positions:[]};
  const incoming = {synthetic:true as const, companyId, batchId:'projecao-01', bytes};
  const review = reviewActivation(current, incoming);
  if (review.status !== 'reviewable') throw new Error('The embedded projection batch cannot be reviewed');
  const approval: ActivationApproval = {approved:true, reviewId:review.reviewId};
  const activated = activateBatch(current, incoming, approval);
  if (activated.status !== 'activated') throw new Error('The embedded projection approval cannot be replayed');
  const {snapshot} = activated;
  const baseDate = '2024-03-02';
  const evaluationDate = '2024-03-05';
  const source = 'ERP-sintetico';
  const proof = {confirmedBy:'QA-sintetico', confirmedOn:baseDate, validThrough:'2024-03-09'};
  const absent = {state:'confirmed-absent', ...proof} as const;
  const items = {balances:{state:'confirmed', amountCents:12003, ...proof}, arrears:absent,
    payroll:{state:'confirmed', amountCents:7564, ...proof}, taxes:absent, unbilledOrders:absent} as const;
  const complete = recordCoverage(snapshot,items);
  const coverages = {complete, estimated:recordCoverage(snapshot,{...items,payroll:{state:'estimated',amountCents:9999}},complete),
    expired:recordCoverage(snapshot,{...items,taxes:{...absent,validThrough:'2024-03-04'}},complete)};
  const input = {current, incoming, approval, companyId, snapshotVersion:snapshot.version, baseDate, evaluationDate,
    evidence:{companyId,snapshotVersion:snapshot.version,baseDate,reconciledAccounts:[[source,'A'],[source,'B']]},
    premise:{id:'reserva-sintetica',version:'v1',reserveCents:2000,includeRescheduledReceivables:false},
    scenario:{purchasePrincipalCents:1000,conditions:{cash:{state:'confirmed',priceCents:1000,feesCents:0,
      payments:[{date:'2024-03-05',amountCents:1000}]}}},
  } as const satisfies Omit<ActivatedReviewInput,'coverageVersion'>;
  return {source,snapshot,approval,input,coverages};
}

export function projectionInput(exercise: ReturnType<typeof projectionExercise>, choice: ProjectionChoice): ActivatedReviewInput {
  const {input,coverages} = exercise;
  const coverage = choice === 'missing' ? undefined : coverages[choice === 'refused' ? 'complete' : choice];
  return {...input,coverage,coverageVersion:coverage?.version ?? null,
    evidence:choice === 'refused' ? {...input.evidence,reconciledAccounts:[]} : input.evidence};
}
