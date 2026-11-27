import React, { useRef, useState } from 'react';
import { money } from '../money.ts';
import type { ActivationHistory } from './batch-activation.tsx';
import { evaluateCoverage, recordCoverage, type CoverageCheck, type CoverageVersion } from './coverage.ts';
import { date, Fields } from './preview.tsx';

const evaluationDate = '2024-03-05';
const proof = { confirmedBy:'financeiro-sintetico', confirmedOn:'2024-03-02', validThrough:'2024-03-05' };
const absent = { state:'confirmed-absent', ...proof } as const;
const complete = { balances:{state:'confirmed',amountCents:10835,...proof}, arrears:{state:'confirmed',amountCents:0,...proof},
  payroll:absent, taxes:absent, unbilledOrders:absent } as const;
const examples = {
  complete, estimated:{...complete, payroll:{state:'estimated',amountCents:8000}},
  expired:{...complete, taxes:{...absent,validThrough:'2024-03-03'}},
} as const;
const labels: Record<CoverageCheck,string> = {
  balances:'Saldo conciliado', arrears:'Atrasos', payroll:'Folha de pagamento', taxes:'Impostos', unbilledOrders:'Pedidos não faturados',
};
const states = { 'confirmed':'Confirmado com valor', 'confirmed-absent':'Ausência confirmada',
  'estimated':'Estimado', 'not-informed':'Não informado' };
export type CoverageHistory = { active:CoverageVersion; previous?:CoverageVersion };
type Snapshot = ActivationHistory['active'];

function Checklist({snapshot, version}: {snapshot:Snapshot; version?:CoverageVersion}) {
  const reading = evaluateCoverage(snapshot,evaluationDate,version);
  return <>
    <p><strong>{reading.status === 'complete' ? 'Cobertura completa' : 'Cobertura parcial'}</strong> no checklist do exercício.</p>
    <ul className="coverage-items">{(Object.keys(labels) as CoverageCheck[]).map(key=>{
      const item = version?.items[key];
      const why = reading.missing.includes(key) ? 'Falta confirmação explícita.'
        : reading.estimated.includes(key) ? 'Estimativa não confirma.'
        : reading.pending.includes(key) ? 'Confirmação posterior à data de avaliação.'
        : reading.expired.includes(key) ? 'Vencido na data de avaliação.' : 'Vigente na data de avaliação.';
      return <li key={key}><strong>{labels[key]}</strong><div>{states[item?.state ?? 'not-informed']}</div>
        {item && 'amountCents' in item && <span className="amount">{money(item.amountCents)}</span>}
        <div>{why}{item && 'confirmedBy' in item && <> {item.confirmedBy} · Confirmado em {date(item.confirmedOn)} · Válido até {date(item.validThrough)}.</>}</div>
      </li>;
    })}</ul>
  </>;
}

function SavedChecklist({snapshot, version, archived = false}: {snapshot:Snapshot; version?:CoverageVersion; archived?:boolean}) {
  const id = archived ? 'coverage-archive' : 'coverage-active';
  return <section className="csv-batch" aria-labelledby={id}>
    <h2 id={id}>{archived ? 'Versão anterior de cobertura' : 'Cobertura do retrato ativo'}</h2>
    {version ? <Fields items={[
      ['Versão de cobertura', <code>{version.version}</code>],
      ['Versão precedente', version.previousVersion ? <code>{version.previousVersion}</code> : 'Nenhuma'],
    ]}/> : <p>Nenhuma versão de cobertura registrada.</p>}
    <Checklist snapshot={snapshot} version={version}/>
  </section>;
}

export function BatchCoverage({snapshot, history, onRecord}: {
  snapshot:Snapshot; history:CoverageHistory|null; onRecord:(value:CoverageHistory)=>void;
}) {
  const [example,setExample] = useState<keyof typeof examples>('complete');
  const [proposal,setProposal] = useState<CoverageVersion|null>(null);
  const [message,setMessage] = useState('');
  const focus = useRef<'review'|'start'|'result'|null>(null);
  const current = history?.active;
  function openReview() {
    const next = recordCoverage(snapshot,examples[example],current);
    focus.current = 'review'; setProposal(next); setMessage('');
  }
  function confirm() {
    if (!proposal) return;
    const next = recordCoverage(snapshot,examples[example],current);
    if (next.version !== proposal.version) {
      focus.current = 'result'; setProposal(null); setMessage('A proposta mudou. Revise o checklist novamente.'); return;
    }
    focus.current = 'result'; setProposal(null); setMessage('Versão de cobertura registrada no exercício.');
    onRecord({active:next,previous:current});
  }
  return <div className="csv-preview coverage">
    <p>Confirme o checklist separadamente da ativação. Os valores destes exemplos são sintéticos e não são lançamentos. <strong>A cobertura do exercício não altera retratos, saldos, projeções ou conclusões do caixa.</strong> Recarregar descarta as versões.</p>
    <section className="csv-batch" aria-label="Contexto da cobertura">
      <Fields items={[
        ['Empresa',snapshot.companyId], ['Retrato ativado',<code>{snapshot.version}</code>], ['Avaliação em',date(evaluationDate)],
      ]}/>
    </section>
    <div className="csv-controls"><label>Exemplo de cobertura<select value={example} onChange={e=>{
      const value = e.target.value;
      if (value !== 'complete' && value !== 'estimated' && value !== 'expired') return;
      setExample(value); setProposal(null); setMessage('');
    }}><option value="complete">Todos os itens confirmados</option><option value="estimated">Folha estimada</option><option value="expired">Confirmação de impostos vencida</option></select></label></div>
    <p role="status" tabIndex={-1} ref={node=>{
      if (node && focus.current === 'result') { focus.current = null; node.focus(); }
    }}>{message}</p>
    {!proposal ? <button type="button" onClick={openReview} ref={node=>{
      if (node && focus.current === 'start') { focus.current = null; node.focus(); }
    }}>Revisar cobertura</button> : <section className="csv-batch" aria-labelledby="coverage-review">
      <h2 id="coverage-review" tabIndex={-1} ref={node=>{
        if (node && focus.current === 'review') { focus.current = null; node.focus(); }
      }}>Checklist em revisão</h2>
      <p>Esta proposta ainda não foi registrada. Confirme para criar uma versão vinculada ao retrato acima.</p>
      <Checklist snapshot={snapshot} version={proposal}/>
      <div className="form-actions"><button type="button" className="primary" onClick={confirm}>Registrar versão de cobertura</button>
        <button type="button" onClick={()=>{ focus.current = 'start'; setProposal(null); }}>Cancelar revisão de cobertura</button></div>
    </section>}
    <SavedChecklist snapshot={snapshot} version={current}/>
    {history?.previous && <SavedChecklist snapshot={snapshot} version={history.previous} archived/>}
  </div>;
}
