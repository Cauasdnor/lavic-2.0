import React, {useState} from 'react';
import {money} from '../money.ts';
import {date, Fields} from './preview.tsx';
import {projectActivatedReview} from './project.ts';
import {calculateResidual} from './residual.ts';
import {residualChoices, residualExercise, type ResidualChoice, type ResidualFixture} from './residual-exercise.ts';

declare const __RESIDUAL_FIXTURE__: ResidualFixture;
const exercises = Object.fromEntries((Object.keys(residualChoices) as ResidualChoice[]).map(choice=>
  [choice,residualExercise(__RESIDUAL_FIXTURE__,choice)]));
const amount = (cents:number) => <span className="amount">{money(cents)}</span>;
const labels = {inconclusive:'Inconclusivo','above-reserve':'Acima da reserva','at-reserve':'Na reserva',
  'below-reserve':'Abaixo da reserva','negative-balance':'Saldo negativo'};
type Result = ReturnType<typeof projectActivatedReview>;
type Exercise = ReturnType<typeof residualExercise>;

function Reading({result, exercise}:{result:Extract<Result,{status:'projected'}>;exercise:Exercise}) {
  const {projection} = result;
  const {order,orderEvidence} = exercise;
  const residual = calculateResidual({synthetic:true,scope:orderEvidence.scope,assumedCents:order.originalCents,
    schedule:order.schedule,evidence:orderEvidence});
  const {none,cash} = projection.scenarios;
  if (residual.status==='pending' || none.classification==='missing-conditions' || cash.classification==='missing-conditions') {
    return <p className="notice">Não foi possível verificar as condições e o residual do exemplo.</p>;
  }
  const partial = none.classification==='inconclusive' || cash.classification==='inconclusive';
  return <>
    {partial ? <p className="notice"><strong>Leitura preliminar.</strong>{projection.pending.some(p=>p.reason==='coverage-conflict' && p.check==='unbilledOrders') &&
      ' A ausência confirmada no checklist contradiz o residual positivo.'} Os saldos conhecidos não permitem concluir sobre a reserva.</p>
      : <p>Cobertura vigente, sem pendências que impeçam a leitura dos saldos deste caso sintético.</p>}
    <section className="csv-batch" aria-labelledby="order-breakdown"><h3 id="order-breakdown">Composição do pedido {order.id}</h3><Fields items={[
      ['Valor assumido',amount(residual.assumedCents)],['Já convertido em títulos',amount(residual.convertedCents)],
      ['Cancelado antes de faturar',amount(residual.cancelledCents)],['Saldo em aberto dos títulos',<span data-linked-open>{amount(residual.openCents)}</span>],
      ['Residual não faturado',<span data-residual-total>{amount(residual.residualCents)}</span>],
    ]}/>
    <p>O saldo em aberto dos títulos segue as datas dos títulos; quitá-los não recria o residual. O residual entra só no consolidado, sem atribuição a conta.</p>
    <h4>Cronograma do residual</h4>
    {residual.status==='zero' ? <p>Nenhuma saída de residual programada.</p> : <ul data-residual-schedule>{residual.schedule.map(payment=>
      <li key={payment.date}>{date(payment.date)}: {amount(payment.amountCents)}</li>)}</ul>}
    </section>
    <div className="table-scroll" role="region" aria-label="Resumo das opções" tabIndex={0}><table><caption>Resumo das opções do residual</caption>
      <thead><tr><th scope="col">Opção</th>{!partial && <th scope="col">Leitura</th>}<th scope="col">Data do menor saldo</th><th scope="col">Menor saldo{partial && ' conhecido'}</th>{!partial && <th scope="col">Folga sobre a reserva</th>}</tr></thead>
      <tbody>{([['Não comprar',none],['À vista',cash]] as const).map(([label,option])=><tr key={label}><th scope="row">{label}</th>
        {!partial && <td>{labels[option.classification]}</td>}<td>{date(option.worst.date)}</td><td data-worst>{amount(option.worst.balanceCents)}</td>
        {!partial && <td data-headroom>{amount(option.headroomCents)}</td>}</tr>)}</tbody>
    </table></div>
    <details className="daily-details"><summary>Ver saldos do residual dia a dia</summary><div className="table-scroll" role="region" aria-label="Tabela dos saldos do residual" aria-describedby="residual-scroll-tip" tabIndex={0}>
      <table><caption>30 dias de caixa: consolidado e conta A</caption><thead><tr><th scope="col">Data</th><th scope="col">Não comprar</th><th scope="col">À vista</th><th scope="col">Conta A (ambas as opções)</th></tr></thead>
        <tbody>{none.daily.map((point,i)=><tr key={point.date}><th scope="row">{date(point.date)}</th><td>{amount(point.balanceCents)}</td><td>{amount(cash.daily[i].balanceCents)}</td><td>{amount(point.accounts[0].balanceCents)}</td></tr>)}</tbody></table>
    </div><p className="table-tip" id="residual-scroll-tip">Se necessário, role a tabela para o lado para ler todas as colunas.</p></details>
    <section className="metadata" aria-labelledby="residual-metadata"><h3 id="residual-metadata">Identificação do cálculo</h3><Fields items={[
      ['Regras',projection.versions.rules],['Hash de entrada',<code data-projection-hash>{projection.inputHash}</code>],
    ]}/></section>
  </>;
}

export function BatchResidual() {
  const [choice,setChoice] = useState<ResidualChoice>('partial');
  const [result,setResult] = useState<Result|null>(null);
  const exercise = exercises[choice];
  const {input,source} = exercise;
  return <div className="csv-preview batch-projection">
    <p>Exercício sintético e somente para leitura. Reexecuta uma aprovação de lote já arquivada, com vínculos preservados. Não altera o caixa de Início, o checklist ou os demais exercícios.</p>
    <div className="csv-controls"><label>Caso sintético<select value={choice} onChange={event=>{
      const next = event.target.value;
      if (!Object.hasOwn(residualChoices,next)) return;
      setChoice(next as ResidualChoice); setResult(null);
    }}>{Object.entries(residualChoices).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label></div>
    <section className="csv-batch" aria-label="Contexto fixado do residual"><Fields items={[
      ['Empresa',input.companyId],['Origem',source],['Lote',input.incoming.batchId],['Aprovação arquivada',<code>{input.approval.reviewId}</code>],
      ['Retrato sucessor',<code>{input.snapshotVersion}</code>],['Cobertura fixada',<code>{input.coverageVersion}</code>],
      ['Data-base',date(input.baseDate)],['Avaliação',date(input.evaluationDate)],['Premissa',`${input.premise.id} / ${input.premise.version}`],
      ['Reserva informada',amount(input.premise.reserveCents)],['Compra à vista',<>{amount(input.scenario.purchasePrincipalCents)} em {date(input.scenario.conditions.cash.payments[0].date)}</>],
    ]}/></section>
    <p>Valores do checklist atestam cobertura; não são lançamentos de caixa.</p>
    <button type="button" className="primary" onClick={()=>setResult(projectActivatedReview(input))}>Calcular projeção residual</button>
    {result && <section className="projection-result" aria-labelledby="residual-result">
      <h2 id="residual-result" tabIndex={-1} ref={node=>{node?.focus();}}>Resultado da projeção residual</h2>
      {result.status==='refused' ? <p className="notice"><strong>Projeção recusada.</strong> {choice==='refused' && result.reason==='unreconciled_commitment'
        ? 'Atestação do pedido incompleta: a projeção não publica saldos nem hash de entrada.'
        : 'Não foi possível verificar o retrato e as atestações do exemplo.'}</p> : <Reading result={result} exercise={exercise}/>}
    </section>}
  </div>;
}
