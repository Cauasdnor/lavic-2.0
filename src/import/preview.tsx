import React, { useState } from 'react';
import { money } from '../money.ts';
import { previewCsv } from './csv.ts';
import type { Position } from './reconcile.ts';

declare const __CSV_VALID__: string;
declare const __CSV_BLOCKED__: string;
const fixtures = { valid: __CSV_VALID__, blocked: __CSV_BLOCKED__ } as const;
type Example = keyof typeof fixtures;
type Row = ReturnType<typeof previewCsv>['rows'][number];
export const states = { aceito: 'Aceito', pendente: 'Pendente', rejeitado: 'Rejeitado' } as const;
const reasons: Readonly<Partial<Record<string, string>>> = {
  ok: 'Sem ressalvas', tipo_invalido: 'Tipo de registro desconhecido',
  conta_desconhecida: 'Conta informada não consta entre as contas aceitas',
  aberto_maior_original: 'Valor em aberto maior que o original',
  data_invalida: 'Data inválida',
};
export const reason = (code: string) => reasons[code] ?? code.replaceAll('_', ' ');
const civil = (iso: string) => iso.split('-').reverse().join('/');
export const date = (iso: string) => <time dateTime={iso}>{civil(iso)}</time>;
const amount = (cents: number) => <span className="amount">{money(cents)}</span>;
const parse = (sample: Example) => previewCsv(Uint8Array.from(atob(fixtures[sample]), byte => byte.charCodeAt(0)));

export function Fields({items}: {items: [string, React.ReactNode][]}) {
  return <dl>{items.map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}</dl>;
}

export function RowValue({row}: {row: Row | Position}) {
  if (!row.value) return <>{row.kind === 'LOTE' && row.state === 'aceito' ? 'Veja os metadados do lote.' : '—'}</>;
  if (row.kind === 'CONTA') {
    const {id,name,balanceCents,balanceDate} = row.value;
    return <Fields items={[[ 'Conta', id ], [ 'Nome', name ], [ 'Saldo', amount(balanceCents) ], [ 'Data do saldo', date(balanceDate) ]]}/>;
  }
  if (row.kind === 'TITULO') {
    const {direction,id,installment,dueDate,originalCents,openCents,accountId,expectedDate,orderId,category} = row.value;
    return <Fields items={[[ 'Direção', direction === 'P' ? 'A pagar' : 'A receber' ], [ 'Título', id ], [ 'Parcela', installment ],
      [ 'Vencimento', date(dueDate) ], [ 'Original', amount(originalCents) ], [ 'Em aberto', amount(openCents) ], [ 'Conta', accountId ],
      [ 'Data prevista', expectedDate && date(expectedDate) ], [ 'Pedido', orderId ], [ 'Categoria', category ]]}/>;
  }
  const {id,originalCents,cancelledCents,schedule} = row.value;
  return <Fields items={[[ 'Pedido', id ], [ 'Original', amount(originalCents) ],
    [ 'Cancelado', cancelledCents === null ? null : amount(cancelledCents) ],
    [ 'Cronograma', <ul>{schedule.map(({date: when, amountCents}, index) => <li key={index}>{date(when)}: {amount(amountCents)}</li>)}</ul> ]]}/>;
}

export function CsvPreview() {
  const [example, setExample] = useState(() => ({key:'valid' as Example, result:parse('valid')}));
  const [filter, setFilter] = useState<Row['state'] | 'all'>('all');
  const [event, setEvent] = useState('Exemplo selecionado');
  const {rows, batch, issues, encoding, status} = example.result;
  const shown = filter === 'all' ? rows : rows.filter(row => row.state === filter);
  const blocked = status === 'blocked';
  return <div className="csv-preview">
    <p>Confira como o LAVIC interpreta um CSV. Esta tela usa apenas exemplos sintéticos incluídos na demonstração: não recebe arquivos, não ativa lotes e não altera o caixa.</p>
    <div className="csv-controls"><label>Exemplo sintético<select value={example.key} onChange={e => {
      const key = e.target.value;
      if (key !== 'valid' && key !== 'blocked') return;
      setExample({key, result:parse(key)});
      setEvent('Exemplo selecionado');
    }}><option value="valid">Lote válido</option><option value="blocked">Lote com problemas</option></select></label></div>
    <div className={blocked ? 'csv-verdict notice' : 'csv-verdict'}>
      <h2>{blocked ? 'Lote bloqueado' : 'Estrutura válida para prévia'}</h2>
      <p>{blocked ? 'Linhas recuperadas servem apenas para diagnóstico. Mesmo as marcadas como aceitas não podem ser aproveitadas.' : 'O estado de cada linha descreve a validação local, não uma autorização de ativação.'}</p>
    </div>
    {batch && <section className="csv-batch" aria-labelledby="csv-batch"><h2 id="csv-batch">Metadados do lote</h2><Fields items={[
      ['Fonte', batch.source], ['Versão', batch.version], ['Data-base', date(batch.baseDate)],
      ['Responsável', batch.responsible], ['Codificação', encoding.toUpperCase()],
      ['Tipos no escopo', batch.scope.types.join(', ')], ['Contas no escopo', batch.scope.accounts.join(', ') || 'Nenhuma'],
    ]}/></section>}
    {blocked && <section className="csv-issues" aria-labelledby="csv-issues"><h2 id="csv-issues">Problemas do lote</h2>
      <ul>{issues.map((issue,index) => <li key={index}>{issue.line === null ? 'Lote' : `Linha ${issue.line}`}: {reason(issue.reason)}</li>)}</ul>
    </section>}
    <section><h2>Inventário de linhas</h2>
      <p>Os números correspondem à primeira linha física de cada registro, inclusive o cabeçalho LOTE.</p>
      <div className="csv-controls"><label>Estado da linha<select value={filter} onChange={e => {
        setFilter(e.target.value as typeof filter);
        setEvent('Filtro atualizado');
      }}><option value="all">Todos</option>{Object.entries(states).map(([value,label]) => <option value={value} key={value}>{label}</option>)}</select></label></div>
      <p role="status">{event === 'Filtro atualizado' ? `${event} (${filter === 'all' ? 'Todos' : states[filter]})` : event}: {blocked ? 'lote bloqueado' : 'estrutura válida'}, {shown.length} de {rows.length} registros exibidos.</p>
      {shown.length ? <><p className="table-tip" id="csv-scroll-tip">Se necessário, role a tabela para o lado para ler os dados normalizados.</p>
        <div className="table-scroll" role="region" aria-label="Inventário de linhas" aria-describedby="csv-scroll-tip" tabIndex={0}>
          <table className="csv-table"><caption>Registros do CSV por linha de origem</caption><thead><tr>
            <th scope="col">Linha</th><th scope="col">Tipo</th><th scope="col">Estado</th><th scope="col">Motivo</th><th scope="col">Dados normalizados</th>
          </tr></thead><tbody>{shown.map(row => <tr key={row.line}>
            <th scope="row">{row.line}</th><td>{row.kind ?? '—'}</td><td><span className={`csv-state csv-${row.state}`}>{states[row.state]}</span></td>
            <td>{reason(row.reason)}</td><td><RowValue row={row}/></td>
          </tr>)}</tbody></table>
        </div></> : <p>Nenhum registro com este estado. Escolha outro filtro.</p>}
    </section>
  </div>;
}
