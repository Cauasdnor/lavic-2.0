import React, { useState } from 'react';
import { previewCsv } from './csv.ts';
import { date, Fields, reason, RowValue, states } from './preview.tsx';
import { reconcileBatch, type Position } from './reconcile.ts';

declare const __BATCH_BEFORE__: string;
declare const __BATCH_OTHER__: string;
declare const __BATCH_INCOMING__: string;
declare const __CSV_BLOCKED__: string;

const examples = { review: { bytes: __BATCH_INCOMING__, batchId: 'lote-02' },
  blocked: { bytes: __CSV_BLOCKED__, batchId: 'lote-bloqueado' } } as const;
const company = { synthetic: true, companyId: 'empresa-sintetica' } as const;
type Example = keyof typeof examples;
type Result = ReturnType<typeof reconcileBatch>;
type Difference = NonNullable<Result['differences']>[number];
const labels: Record<Difference['status'], string> = {
  novo:'Novo', inalterado:'Inalterado', alterado:'Alterado', preservado:'Preservado', pendente:'Pendente', 'baixado?':'Baixado?',
};
const explanations: Record<string, string> = {
  identidade_nova:'Não consta no retrato anterior.', mesmos_valores:'Mesmos valores normalizados.',
  valores_diferentes:'Os dados normalizados mudaram.', fora_escopo:'Fora do escopo declarado; mantém a origem.',
  ausencia_nao_conclusiva:'A ausência não permite concluir baixa.', identidade_ambigua:'Identidade repetida; nenhuma substituição proposta.',
  linha_nao_aceita:'Linha pendente ou rejeitada; nenhuma substituição proposta.',
  posicao_anterior_fora_escopo:'A posição anterior está fora do escopo declarado.',
  titulo_sem_identidade:'Há título sem identificação segura no lote.',
  ausente_no_escopo:'Não veio no escopo declarado; não confirma pagamento.',
};

const parse = (base64: string) => previewCsv(Uint8Array.from(atob(base64), c => c.charCodeAt(0)), { includeRejectedIdentity:true });
function priorPositions(bytes: string, batchId: string): Position[] {
  const { status, batch, rows } = parse(bytes);
  if (status !== 'ready' || !batch) throw new Error('Retrato sintético inválido.');
  const positions: Position[] = [];
  for (const row of rows) {
    if (row.state !== 'aceito' || !row.value) continue;
    const origin = { batchId, source:batch.source, baseDate:batch.baseDate, line:row.line };
    if (row.kind === 'CONTA') positions.push({ kind:row.kind, value:row.value, origin });
    if (row.kind === 'TITULO') positions.push({ kind:row.kind, value:row.value, origin });
    if (row.kind === 'COMPROMISSO') positions.push({ kind:row.kind, value:row.value, origin });
  }
  return positions;
}
function compare(key: Example) {
  const { bytes, batchId } = examples[key];
  const preview = parse(bytes);
  const positions = [...priorPositions(__BATCH_BEFORE__, 'lote-01'), ...priorPositions(__BATCH_OTHER__, 'outro-lote')];
  return { key, batchId, batch:preview.batch, result:reconcileBatch({ ...company, positions }, { ...company, batchId, preview }) };
}
function PositionView({ position }: { position: Position }) {
  const { source, batchId, baseDate, line } = position.origin;
  return <div className="batch-position"><p className="muted">{source} · {batchId}<br/>{date(baseDate)} · Linha {line}</p><RowValue row={position}/></div>;
}
function Identity({ identity }: { identity: Difference['identity'] }) {
  const [,source,kind,...parts] = identity;
  return kind === 'TITULO' ? <>{kind} {parts[1]} / {parts[2]}<small>{parts[0] === 'P' ? 'A pagar' : 'A receber'} · {source}</small></>
    : <>{kind} {parts[0]}<small>{source}</small></>;
}

export function BatchComparison() {
  const [example, setExample] = useState(() => compare('review'));
  const [filter, setFilter] = useState<'all' | Difference['status']>('all');
  const { batch, batchId, result } = example;
  const differences = result.differences;
  const shown = differences?.filter(entry => filter === 'all' || entry.status === filter) ?? [];
  return <div className="csv-preview batch-review">
    <p>Compare o retrato anterior ao lote proposto. Esta revisão usa apenas exemplos sintéticos incluídos no HTML. Não recebe arquivos, não confirma pagamento ou cobertura e não altera a projeção de caixa.</p>
    <div className="csv-controls"><label>Lote sintético a comparar<select value={example.key} onChange={e => {
      const key = e.target.value;
      if (key !== 'review' && key !== 'blocked') return;
      setExample(compare(key)); setFilter('all');
    }}><option value="review">Lote com diferenças</option><option value="blocked">Lote bloqueado</option></select></label></div>
    {batch && <section className="csv-batch" aria-labelledby="batch-scope"><h2 id="batch-scope">Escopo declarado pelo lote</h2><Fields items={[
      ['Empresa sintética', company.companyId], ['Lote', batchId], ['Fonte', batch.source], ['Data-base', date(batch.baseDate)],
      ['Tipos', batch.scope.types.join(', ')], ['Contas', batch.scope.accounts.join(', ') || 'Nenhuma'],
    ]}/></section>}
    {result.status === 'blocked' && <div className="csv-verdict notice"><h2>Lote bloqueado</h2>
      <p>Mesmo as linhas aceitas abaixo servem apenas para diagnóstico. Nenhuma diferença ou posição é proposta.</p>
      <ul>{result.diagnostics.issues.map(({line,reason:code},i) => <li key={i}>{line === null ? 'Lote' : `Linha ${line}`}: {reason(code)}</li>)}</ul>
    </div>}
    {differences && <div className="csv-controls"><label>Estado da diferença<select value={filter} onChange={e => setFilter(e.target.value as typeof filter)}>
      <option value="all">Todos</option>{Object.entries(labels).map(([value,label]) => <option value={value} key={value}>{label}</option>)}
    </select></label></div>}
    <p role="status">{differences ? `${shown.length} de ${differences.length} diferenças exibidas.` : 'Lote bloqueado. Apenas diagnóstico; sem proposta.'}</p>
    {differences && (shown.length ? <>
      <p className="table-tip" id="batch-tip">Se necessário, role para o lado para ver a posição proposta e as linhas correspondentes.</p>
      <div className="table-scroll" role="region" aria-label="Diferenças entre lotes" aria-describedby="batch-tip" tabIndex={0}>
        <table className="batch-table"><caption>Revisão por identidade</caption><thead><tr><th scope="col">Identidade</th><th scope="col">Estado e motivo</th><th scope="col">Posição anterior</th><th scope="col">Posição proposta</th><th scope="col">Linhas do lote</th></tr></thead>
        <tbody>{shown.map(({ identity, status, reason:code, before, after, lines }) => <tr key={JSON.stringify(identity)}>
          <th scope="row"><Identity identity={identity}/></th>
          <td><span className={`csv-state ${status === 'baixado?' || status === 'pendente' ? 'csv-pendente' : status === 'novo' ? 'csv-aceito' : ''}`}>{labels[status]}</span><p>{explanations[code] ?? reason(code)}</p></td>
          <td>{before.length ? before.map((position,i) => <PositionView key={i} position={position}/>) : 'Sem posição anterior'}</td>
          <td>{after ? <PositionView position={after}/> : 'Sem posição proposta'}</td><td>{lines.join(', ') || '—'}</td>
        </tr>)}</tbody></table>
      </div></> : <p>Nenhuma diferença neste estado. Escolha outro filtro.</p>)}
    <section><h2 id="batch-diagnostics">Diagnóstico de linhas</h2>
      <div className="table-scroll" role="region" aria-labelledby="batch-diagnostics" tabIndex={0}>
        <table className="batch-diagnostics"><caption>Linhas físicas do lote selecionado</caption><thead><tr><th scope="col">Linha</th><th scope="col">Tipo</th><th scope="col">Estado</th><th scope="col">Motivo</th></tr></thead>
        <tbody>{result.diagnostics.rows.map(({line,kind,state,reason:code}) => <tr key={line}><th scope="row">{line}</th><td>{kind ?? '—'}</td><td>{states[state]}</td><td>{reason(code)}</td></tr>)}</tbody></table>
      </div>
    </section>
  </div>;
}
