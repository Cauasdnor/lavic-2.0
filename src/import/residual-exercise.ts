import {activateBatch, reviewActivation, type Snapshot} from './activate.ts';
import {recordCoverage} from './coverage.ts';
import type {ActivatedReviewInput} from './project.ts';

export const residualChoices = {
  partial:'Título parcialmente pago', paid:'Título quitado (mesmo residual)',
  zero:'Pedido sem residual', conflict:'Conflito: cobertura confirma ausência',
  refused:'Recusa: atestação do pedido incompleta',
} as const;
export type ResidualChoice = keyof typeof residualChoices;
type ArchiveCase = 'partial' | 'paid' | 'zero' | 'reflected';
type Case = {assumed:number; open:number; reflected?:boolean; schedule:{date:string; amountCents:number}[]};
export type ResidualFixture = {
  companyId:string; baseDate:string; source:string; converted:number[]; cancelled:number; batchCsv:string;
  cases:Record<ArchiveCase,Case>;
};

// The incoming batch updates only the account. Order and title links are carried by the real activation gate.
export function residualExercise(fixture:ResidualFixture, choice:ResidualChoice | 'reflected',
    edit:(rows:Snapshot['positions'][number][])=>void = () => {}) {
  const {companyId,baseDate,source,converted,cancelled} = fixture;
  const {assumed,open,reflected,schedule} = structuredClone(fixture.cases[choice==='conflict'||choice==='refused'?'partial':choice]);
  const company = {synthetic:true as const,companyId};
  const orderId = 'PED';
  const titleKey = (id:string) => [source,'P',id,'01'] as const;
  const origin = {source,batchId:'carteira-arquivada',baseDate,line:2};
  const order = {id:orderId,originalCents:assumed,cancelledCents:cancelled,schedule};
  const title = (index:number,openCents:number) => ({kind:'TITULO' as const,origin:{...origin,line:index+3},value:{
    direction:'P' as const,id:`FAT-${index}`,installment:'01',dueDate:reflected?baseDate:'2024-03-03',
    originalCents:converted[index],openCents,accountId:'A',expectedDate:null,orderId,category:null,
  }});
  const positions:Snapshot['positions'][number][] = [{kind:'COMPROMISSO',origin,value:order},title(0,open),title(1,0)];
  edit(positions);
  const current:Snapshot = {...company,version:'carteira-original',coverageVersion:null,positions};
  const incoming = {...company,batchId:'lote-sintetico-a',bytes:new TextEncoder().encode(fixture.batchCsv)};
  const review = reviewActivation(current,incoming);
  if (review.status!=='reviewable') throw new Error(review.reason);
  const approval = {approved:true,reviewId:review.reviewId} as const;
  const activated = activateBatch(current,incoming,approval);
  if (activated.status!=='activated') throw new Error(activated.reason);
  const {snapshot} = activated;
  const scope = {companyId,snapshotVersion:snapshot.version,baseDate};
  const proof = {confirmedBy:'QA-sintetico',confirmedOn:baseDate,validThrough:'2024-03-09'};
  const absent = {state:'confirmed-absent',...proof} as const;
  const items = {balances:{state:'confirmed',amountCents:20000,...proof},arrears:absent,payroll:absent,taxes:absent,
    unbilledOrders:choice==='zero'||choice==='conflict'?absent:({state:'confirmed',amountCents:6565,...proof} as const)} as const;
  const coverage = recordCoverage(snapshot,items);
  const orderEvidence = {source,scope:{...scope,orderId},state:choice==='refused'?'incomplete':'complete',links:[
    {title:titleKey('FAT-0'),state:'confirmed',convertedCents:converted[0],openCents:open},
    {title:titleKey('FAT-1'),state:'confirmed',convertedCents:converted[1],openCents:0},
  ],cancellations:[{id:'CANCEL-1',state:'confirmed',amountCents:cancelled,confirmedOn:baseDate,confirmedBy:proof.confirmedBy}]} as const;
  const input = {current,incoming,approval,...scope,evaluationDate:baseDate,coverage,coverageVersion:coverage.version,
    evidence:{...scope,reconciledAccounts:[[source,'A']],...(reflected && {titles:[
      {title:titleKey('FAT-0'),state:'reflected-in-opening',date:baseDate},
    ]}),orders:[orderEvidence]},
    premise:{id:'reserva-sintetica',version:'v1',reserveCents:2000,includeRescheduledReceivables:false},
    scenario:{purchasePrincipalCents:1000,conditions:{cash:{state:'confirmed',priceCents:1000,
      feesCents:0,payments:[{date:'2024-03-05',amountCents:1000}]}}},
  } as const satisfies ActivatedReviewInput;
  return {input,snapshot,order,orderEvidence,items,absent,source};
}
