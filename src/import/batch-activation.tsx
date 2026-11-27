import React, { useRef, useState } from 'react';
import { money } from '../money.ts';
import { activateBatch, reviewActivation, type Snapshot } from './activate.ts';
import { previewCsv } from './csv.ts';
import { date, Fields, reason, states } from './preview.tsx';

// Closed exercise: no files or values supplied by the user reach the gate.
declare const __ACTIVATION_BEFORE__: string;
declare const __ACTIVATION_INCOMING__: string;
declare const __CSV_BLOCKED__: string;
const decode = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0));
const company = { synthetic:true, companyId:'empresa-sintetica' } as const;
const seed = previewCsv(decode(__ACTIVATION_BEFORE__));
const baseDate = seed.batch?.baseDate;
const source = seed.batch?.source;
if (seed.status !== 'ready' || !source || !baseDate) throw new Error('Retrato sintético inválido.');
const initial: Snapshot = { ...company, version:'retrato-ativacao-01', coverageVersion:'cobertura-exemplo-01',
  positions:seed.rows.slice(1).map(row => {
    if (row.kind !== 'CONTA' || row.state !== 'aceito' || !row.value) throw new Error('Conta sintética inválida.');
    return { kind:row.kind, value:row.value, origin:{ source, batchId:'lote-ativacao-01', baseDate, line:row.line } };
  }) };
const examples = {
  eligible: { ...company, batchId:'lote-ativacao-02', bytes:decode(__ACTIVATION_INCOMING__) },
  blocked: { ...company, batchId:'lote-bloqueado', bytes:decode(__CSV_BLOCKED__) },
} as const;
const diagnostics = previewCsv(examples.blocked.bytes);

type Review = Extract<ReturnType<typeof reviewActivation>, {status:'reviewable'}>;
type Successor = Extract<ReturnType<typeof activateBatch>, {status:'activated'}>['snapshot'];
export type ActivationHistory = { previous:Snapshot; active:Successor };
const amount = (cents: number) => <span className="amount">{money(cents)}</span>;

function SnapshotView({ snapshot, prior = false }: { snapshot:Snapshot; prior?:boolean }) {
  const id = prior ? 'activation-previous' : 'activation-current';
  return <section className="csv-batch activation-snapshot" aria-labelledby={id}>
    <h2 id={id}>{prior ? 'Retrato anterior do exercício' : 'Retrato ativo do exercício'}</h2>
    <Fields items={[
      ['Versão', <code>{snapshot.version}</code>],
      ['Cobertura', snapshot.coverageVersion ?? 'Cobertura não confirmada'],
    ]}/>
    <table><caption>Saldos por conta e origem</caption><thead><tr><th scope="col">Conta</th><th scope="col">Saldo</th><th scope="col">Origem</th></tr></thead>
      <tbody>{snapshot.positions.map(position => {
        if (position.kind !== 'CONTA') throw new Error('O exercício contém apenas contas.');
        const { source, batchId, baseDate, line } = position.origin;
        return <tr key={position.value.id}><th scope="row">{position.value.id}</th><td>{amount(position.value.balanceCents)}</td>
          <td>{source} · {batchId} · {date(baseDate)} · Linha {line}</td></tr>;
      })}</tbody>
    </table>
  </section>;
}

function Balance({ position }: { position:Snapshot['positions'][number] | undefined | null }) {
  return position?.kind === 'CONTA' ? amount(position.value.balanceCents) : '—';
}

export function BatchActivation({ history, onActivate }: { history:ActivationHistory | null; onActivate: (value:ActivationHistory) => void }) {
  const [example,setExample] = useState<keyof typeof examples>('eligible');
  const [review,setReview] = useState<Review | null>(null);
  const [refused,setRefused] = useState(false);
  const focusNext = useRef<'review' | 'result' | 'start' | null>(null);
  const current = history?.active ?? initial;
  const blocked = example === 'blocked';
  function openReview() {
    if (blocked || history) return;
    const result = reviewActivation(current, examples.eligible);
    if (result.status === 'refused') { setRefused(true); return; }
    focusNext.current = 'review';
    setReview(result);
  }
  function confirm() {
    if (blocked || history || !review) return;
    const result = activateBatch(current, examples.eligible, { approved:true, reviewId:review.reviewId });
    focusNext.current = 'result';
    setReview(null);
    if (result.status === 'refused') { setRefused(true); return; }
    onActivate({ previous:current, active:result.snapshot });
  }
  return <div className="csv-preview activation">
    <p>Ative apenas o lote sintético incluído neste exercício. A ativação cria uma versão em memória e mantém o retrato anterior. <strong>Não confirma cobertura nem altera a projeção de caixa da demonstração.</strong> Recarregue para reiniciar.</p>
    <div className="csv-controls"><label>Lote sintético a ativar<select value={example} onChange={e => {
      const key = e.target.value;
      if (key !== 'eligible' && key !== 'blocked') return;
      setReview(null); setRefused(false); setExample(key);
    }}><option value="eligible">Lote apto para revisão</option><option value="blocked">Lote bloqueado</option></select></label></div>
    <p tabIndex={-1} role="status" ref={node=>{
      if (node && focusNext.current === 'result') { focusNext.current = null; node.focus(); }
    }}>{blocked ? 'Lote bloqueado. O retrato ativo não mudou.' : refused ? 'Ativação recusada. O retrato ativo não mudou.'
      : history ? 'Lote ativado no exercício. Cobertura não confirmada.' : 'Nenhuma ativação realizada.'}</p>
    {blocked && <section className="csv-verdict notice" aria-label="Diagnóstico do lote">
      <h2>Ativação indisponível</h2><p>As linhas recuperadas são apenas para diagnóstico. Nenhuma posição é proposta.</p>
      <ul>{diagnostics.issues.map(({line,reason:code},i) => <li key={i}>{line === null ? 'Lote' : `Linha ${line}`}: {reason(code)}</li>)}</ul>
      <table><caption>Linhas recuperadas</caption><thead><tr><th scope="col">Linha</th><th scope="col">Tipo</th><th scope="col">Estado</th></tr></thead>
        <tbody>{diagnostics.rows.map(({line,kind,state}) => <tr key={line}><th scope="row">{line}</th><td>{kind ?? '—'}</td><td>{states[state]}</td></tr>)}</tbody>
      </table>
    </section>}
    {!blocked && !history && !review && <button ref={node=>{
      if (node && focusNext.current === 'start') { focusNext.current = null; node.focus(); }
    }} type="button" onClick={openReview}>Revisar lote</button>}
    {!blocked && !history && review && <section className="csv-batch" aria-labelledby="activation-review">
      <h2 id="activation-review" tabIndex={-1} ref={node=>{
        if (node && focusNext.current === 'review') { focusNext.current = null; node.focus(); }
      }}>Mudanças para revisão</h2>
      <p>Lote <strong>{examples.eligible.batchId}</strong> · {source} · {date('2024-03-02')}. O saldo da conta D não veio no lote: sua ausência não remove a posição. A conta B está fora do escopo.</p>
      <p className="table-tip" id="activation-tip">Se necessário, role para o lado para ver os saldos propostos.</p>
      <div className="table-scroll" role="region" aria-label="Saldos anteriores e propostos" aria-describedby="activation-tip" tabIndex={0}>
      <table><caption>Revisão por conta</caption><thead><tr><th scope="col">Conta</th><th scope="col">Estado</th><th scope="col">Anterior</th><th scope="col">Proposto</th></tr></thead>
        <tbody>{review.differences.map(({identity,status,before:[prior],after}) => <tr key={JSON.stringify(identity)}>
          <th scope="row">{identity[3]}</th>
          <td>{status === 'novo' ? 'Novo' : status === 'alterado' ? 'Alterado' : 'Preservado'}</td>
          <td><Balance position={prior}/></td><td><Balance position={after ?? prior}/></td>
        </tr>)}</tbody>
      </table></div>
      <div className="form-actions"><button className="primary" type="button" onClick={confirm}>Confirmar ativação sintética</button>
        <button type="button" onClick={()=>{ focusNext.current = 'start'; setReview(null); }}>Cancelar revisão</button></div>
    </section>}
    <SnapshotView snapshot={current}/>
    {history && <>
      <p>Este retrato não recebe cobertura ao ser ativado. Consulte as versões do checklist em <strong>Confirmar cobertura</strong>.</p>
      <SnapshotView snapshot={history.previous} prior/>
    </>}
  </div>;
}
