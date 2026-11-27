import React, {useState} from 'react';
import {ProjectionReading} from './batch-projection.tsx';
import {date, Fields} from './preview.tsx';
import {projectionExercise, projectionInput} from './projection-exercise.ts';
import {ResultArchive} from './result-archive.ts';

declare const __PROJECTION_REVIEW__: string;

function historySample() {
  const exercise = projectionExercise(Uint8Array.from(atob(__PROJECTION_REVIEW__), char => char.charCodeAt(0)));
  const context = {synthetic:true, companyId:exercise.input.companyId} as const;
  const archive = new ResultArchive();
  for (const choice of ['complete','estimated'] as const) {
    const outcome = archive.record(context, projectionInput(exercise, choice));
    if (outcome.status !== 'recorded') return null;
  }
  return {archive, context};
}

type Replay = ReturnType<ResultArchive['replay']>;
const focusDetail = (node: HTMLHeadingElement | null) => { node?.focus(); };

export function BatchHistory() {
  const [sample] = useState(historySample);
  const [snapshot,setSnapshot] = useState('');
  const [coverage,setCoverage] = useState('');
  const [selected,setSelected] = useState('');
  const [replay,setReplay] = useState<Replay|null>(null);
  if (!sample) return <p role="alert">Não foi possível verificar o histórico sintético.</p>;
  const {archive,context} = sample;
  const all = archive.list(context);
  const listed = archive.list(context,{snapshotVersion:snapshot || undefined, coverageVersion:coverage || undefined});
  const entry = selected ? archive.read(context,selected) : undefined;
  function select(id: string) { setSelected(id); setReplay(null); }
  return <div className="csv-preview batch-projection batch-history">
    <p>Dois registros sintéticos do mesmo retrato, com versões diferentes de cobertura. A reexecução usa apenas os insumos do registro, não a cobertura mais recente. Não aprova compras nem altera o caixa de Início. Sem envio de arquivos ou gravação permanente.</p>
    <section aria-labelledby="history-list">
      <h2 id="history-list">Histórico de resultados sintéticos</h2>
      <div className="csv-controls">
        <label>Filtrar por retrato<select value={snapshot} onChange={event=>{setSnapshot(event.target.value);select('');}}>
          <option value="">Todos os retratos</option>
          {[...new Set(all.map(item=>item.input.snapshotVersion))].map(version=><option key={version} value={version}>{version}</option>)}
        </select></label>
        <label>Filtrar por cobertura<select value={coverage} onChange={event=>{setCoverage(event.target.value);select('');}}>
          <option value="">Todas as coberturas</option>
          {all.map((item,i)=><option key={item.id} value={item.input.coverageVersion ?? ''}>Registro {i+1} — {item.result.coverage.status==='complete'?'Completa':'Parcial'}</option>)}
        </select></label>
      </div>
      {listed.length ? <ol>{listed.map(item=>{
        const number = all.findIndex(candidate=>candidate.id===item.id)+1;
        return <li key={item.id}>
          <button type="button" onClick={()=>select(item.id)}>Abrir registro {number}</button>{' '}
          {item.result.coverage.status==='complete'?'Cobertura completa':'Cobertura parcial — leitura preliminar'}
        </li>;
      })}</ol> : <p>Nenhum registro para estes filtros.</p>}
    </section>
    {entry && <section key={entry.id} className="projection-result" aria-labelledby="history-detail">
      <h2 id="history-detail" tabIndex={-1} ref={focusDetail}>Resultado arquivado</h2>
      <div className="csv-batch"><Fields items={[
        ['Registro',<code>{entry.id}</code>], ['Empresa',entry.input.companyId], ['Lote',entry.input.incoming.batchId],
        ['Aprovação do lote sintético',<code>{entry.input.approval.reviewId}</code>], ['Retrato',<code>{entry.input.snapshotVersion}</code>],
        ['Cobertura',<code>{entry.input.coverageVersion}</code>], ['Data-base',date(entry.input.baseDate)], ['Avaliação',date(entry.input.evaluationDate)],
        ['Premissa',`${entry.input.premise.id} / ${entry.input.premise.version}`],
      ]}/></div>
      <button type="button" onClick={()=>setReplay(archive.replay(context,entry.id))}>Reexecutar resultado arquivado</button>
      <p role="status">{replay?.status==='replayed' ? 'Reexecução conferida: versões, hash e resultado iguais aos do registro arquivado.' :
        replay?.status==='unavailable' ? `Reexecução indisponível (${replay.reason}). O resultado arquivado não foi alterado.` : ''}</p>
      <ProjectionReading result={replay?.status==='replayed' ? replay.result : entry.result}/>
    </section>}
  </div>;
}
