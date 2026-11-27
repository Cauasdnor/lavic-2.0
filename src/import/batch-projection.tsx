import React, { useState } from 'react';
import { money } from '../money.ts';
import { date, Fields } from './preview.tsx';
import { projectActivatedReview } from './project.ts';
import { projectionChoices, projectionExercise, projectionInput, type ProjectionChoice } from './projection-exercise.ts';

declare const __PROJECTION_REVIEW__: string;
const exercise = projectionExercise(Uint8Array.from(atob(__PROJECTION_REVIEW__), char => char.charCodeAt(0)));
const labels = {balances:'Saldo conciliado',arrears:'Atrasos',payroll:'Folha de pagamento',taxes:'Impostos',unbilledOrders:'Pedidos não faturados'};
const reasons = {missing:'sem confirmação',estimated:'estimativa não confirma',expired:'confirmação vencida',pending:'confirmação posterior à avaliação'} as const;
const classes = {'inconclusive':'Inconclusivo','negative-balance':'Saldo negativo','below-reserve':'Abaixo da reserva','at-reserve':'Na reserva','above-reserve':'Acima da reserva'};
const refusals = {activation_refused:'Não foi possível reexecutar a aprovação sintética.', snapshot_mismatch:'O retrato não corresponde à aprovação.',
  cutoff_mismatch:'O corte não corresponde ao lote aprovado.',coverage_mismatch:'O checklist não pertence à versão fixada.',
  invalid_evidence:'Atestações inválidas para este retrato e corte.',no_reconciled_balance:'Nenhum saldo conciliado está datado no corte.',
  unreconciled_commitment:'Há compromissos ou vínculos sem conciliação.',ambiguous_position:'Há posições sem identificação ou vínculo confiável.',
  invalid_projection:'Não foi possível validar as premissas ou condições da projeção.'};
const amount = (cents:number) => <span className="amount">{money(cents)}</span>;
const civil = date;
type Result = ReturnType<typeof projectActivatedReview>;

export function ProjectionReading({result}: {result: Extract<Result, {status:'projected'}>}) {
  const {coverage, projection} = result;
  const {none,cash} = projection.scenarios;
  if (none.classification === 'missing-conditions' || cash.classification === 'missing-conditions') return <p>As condições do exemplo estão incompletas.</p>;
  const partial = none.classification === 'inconclusive' || cash.classification === 'inconclusive';
  return <>
    <p className={partial ? 'notice' : undefined}><strong>{coverage.status === 'complete' ? 'Cobertura completa.' : 'Cobertura parcial.'}</strong>{partial && ' Leitura preliminar: os saldos conhecidos não permitem concluir sobre a reserva.'}</p>
    {projection.versions.coverage === 'unconfirmed' && <p>Sem cobertura registrada para este retrato.</p>}
    {coverage.status === 'partial' && <ul>{(Object.keys(reasons) as (keyof typeof reasons)[]).flatMap(category=>coverage[category].map(check=>
      <li key={`${category}-${check}`}>{labels[check]}: {reasons[category]}.</li>))}</ul>}
    <div className="table-scroll" role="region" aria-label="Resumo das opções" aria-describedby="projection-scroll-tip" tabIndex={0}><table><caption>Resumo das opções do lote</caption>
      <thead><tr><th scope="col">Opção</th>{!partial && <th scope="col">Leitura</th>}<th scope="col">Data do menor saldo</th><th scope="col">Menor saldo{partial && ' conhecido'}</th>{!partial && <th scope="col">Folga sobre a reserva</th>}</tr></thead>
      <tbody>{([['Não comprar',none],['À vista',cash]] as const).map(([name,scenario])=><tr key={name}><th scope="row">{name}</th>
        {!partial && <td>{classes[scenario.classification]}</td>}<td>{civil(scenario.worst.date)}</td><td data-worst>{amount(scenario.worst.balanceCents)}</td>
        {!partial && <td data-headroom>{amount(scenario.headroomCents)}</td>}</tr>)}</tbody>
    </table></div>
    <p className="table-tip" id="projection-scroll-tip">Se necessário, role o resumo para o lado para ler todas as colunas.</p>
    <details className="daily-details"><summary>Ver saldos do lote dia a dia</summary><div className="table-scroll" role="region" aria-label="Tabela dos saldos do lote" tabIndex={0}>
      <table><caption>Saldo consolidado em 30 dias</caption><thead><tr><th scope="col">Data</th><th scope="col">Não comprar</th><th scope="col">À vista</th></tr></thead>
        <tbody>{none.daily.map((point,i)=><tr key={point.date}><th scope="row">{civil(point.date)}</th><td>{amount(point.balanceCents)}</td><td>{amount(cash.daily[i].balanceCents)}</td></tr>)}</tbody></table>
    </div></details>
    <section className="metadata" aria-labelledby="projection-metadata"><h3 id="projection-metadata">Identificação do cálculo</h3><Fields items={[
      ['Regras',projection.versions.rules],['Hash de entrada',<code data-projection-hash>{projection.inputHash}</code>],
    ]}/></section>
  </>;
}

export function BatchProjection() {
  const [choice,setChoice] = useState<ProjectionChoice>('missing');
  const [result,setResult] = useState<Result|null>(null);
  const input = projectionInput(exercise,choice);
  return <div className="csv-preview batch-projection">
    <p>Carteira sintética separada: este exercício reexecuta a aprovação arquivada do lote abaixo. Não usa nem altera o retrato de Ativar lote, o checklist de Confirmar cobertura ou o caixa de Início.</p>
    <section className="csv-batch" aria-label="Contexto fixado da projeção"><Fields items={[
      ['Empresa',input.companyId],['Origem',exercise.source],['Lote',input.incoming.batchId],['Aprovação arquivada',<code>{input.approval.reviewId}</code>],
      ['Retrato sucessor',<code>{input.snapshotVersion}</code>],['Data-base',civil(input.baseDate)],['Avaliação',civil(input.evaluationDate)],
      ['Premissa',`${input.premise.id} / ${input.premise.version}`],['Reserva informada',amount(input.premise.reserveCents)],
      ['Compra à vista',<>{amount(input.scenario.purchasePrincipalCents)} em {date(exercise.input.scenario.conditions.cash.payments[0].date)}</>],
    ]}/></section>
    <div className="csv-controls"><label>Cobertura fixada<select aria-describedby="pinned-coverage" value={choice} onChange={event=>{
      const next = event.target.value;
      if (!Object.hasOwn(projectionChoices,next)) return;
      setChoice(next as ProjectionChoice); setResult(null);
    }}>{Object.entries(projectionChoices).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label></div>
    <p id="pinned-coverage" role="status">Versão fixada: {input.coverageVersion ? <code>{input.coverageVersion}</code> : <span>Sem versão registrada</span>}. Valores do checklist não são lançamentos.</p>
    <button type="button" className="primary" onClick={()=>setResult(projectActivatedReview(input))}>Calcular projeção do lote</button>
    {result && <section className="projection-result" aria-labelledby="projection-result">
      <h2 id="projection-result" tabIndex={-1} ref={node=>{node?.focus();}}>Resultado da projeção</h2>
      {result.status === 'refused' ? <p className="notice"><strong>Projeção recusada.</strong> {refusals[result.reason]}</p> : <ProjectionReading result={result}/>}
    </section>}
  </div>;
}
