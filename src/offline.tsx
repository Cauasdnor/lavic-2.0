import React, { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { centsFromText, fixture, initialDraft, readDraft, type Draft, type Sample } from './demo.ts';
import { project, type Projection } from './engine.ts';
import { money, words } from './money.ts';
import { CsvPreview } from './import/preview.tsx';
import { BatchComparison } from './import/batch-comparison.tsx';
import { BatchActivation, type ActivationHistory } from './import/batch-activation.tsx';
import { BatchResidual } from './import/batch-residual.tsx';
import { BatchProjection } from './import/batch-projection.tsx';
import { BatchHistory } from './import/batch-history.tsx';

const civil = (iso: string) => iso.split('-').reverse().join('/');
const labels = { none:'Não comprar', cash:'À vista', term:'A prazo', staged:'Em etapas' } as const;
const offers = ['cash','term','staged'] as const;
const classifications = { 'missing-conditions':'Condição não informada', inconclusive:'Inconclusivo', 'negative-balance':'Saldo negativo', 'below-reserve':'Abaixo da reserva', 'at-reserve':'Na reserva', 'above-reserve':'Acima da reserva' };
type Profile = 'manager' | 'finance' | 'consult';
import { BatchCoverage, type CoverageHistory } from './import/batch-coverage.tsx';

import {OfflineAccess,canOpenAccess,initialAccess} from './offline-access.tsx';

type Screen = 'landing' | 'home' | 'simulation' | 'comparison' | 'csv' | 'batch' | 'activation' | 'coverage' | 'batch-projection' | 'residual' | 'history' | 'access';
const complete = project(fixture('complete'));
const partial = project(fixture('partial'));

function Amount({cents}:{cents:number}) { return <span className="amount">{money(cents)}</span>; }
function Coverage({result}:{result:Projection}) {
  return result.pending.some(item => item.blocking) ? <p className="notice"><strong>Leitura preliminar.</strong> Folha de pagamento não confirmada. Os saldos conhecidos não permitem concluir sobre a reserva.</p> : null;
}
function Metadata({result}:{result:Projection}) {
  return <section className="metadata" aria-labelledby="metadata"><h2 id="metadata">Premissas e rastreabilidade</h2><dl>
    <div><dt>Data-base</dt><dd>{civil(result.baseDate)}</dd></div><div><dt>Avaliação</dt><dd>{civil(result.evaluationDate)}</dd></div>
    <div><dt>Reserva informada</dt><dd><Amount cents={result.reserveCents}/></dd></div><div><dt>Retrato</dt><dd>{result.versions.snapshot}</dd></div>
    <div><dt>Cobertura</dt><dd>{result.versions.coverage}</dd></div><div><dt>Premissa</dt><dd>{result.premise.id} / {result.versions.premise}</dd></div>
    <div><dt>Regras</dt><dd>{result.versions.rules}</dd></div></dl>
    <details><summary>Identificador do cálculo</summary><code id="input-hash">{result.inputHash}</code></details></section>;
}
function Cash({result,profile}:{result:Projection;profile:Profile}) {
  const scenario = result.scenarios.none;
  if (scenario.classification === 'missing-conditions') throw new Error('Missing reference baseline');
  const isPartial = scenario.classification === 'inconclusive';
  const points = scenario.daily;
  const values = [...points.map(point => point.balanceCents), ...(!isPartial ? [result.reserveCents] : [])];
  const bottom = Math.min(...values), top = Math.max(...values);
  const y = (value:number) => 164 - 150 * (value - bottom) / (top - bottom || 1);
  const x = (i:number) => 10 + 580 * i / (points.length - 1);
  const worstIndex = points.findIndex(p => p.date === scenario.worst.date);
  return <>
    <Coverage result={result}/>
    {!isPartial && <p className="headroom">{scenario.headroomCents > 0 ? 'Sobra acima da reserva: ' : scenario.headroomCents < 0 ? 'Falta para a reserva: ' : 'Diferença para a reserva: '}<strong id="cash-headroom"><Amount cents={Math.abs(scenario.headroomCents)}/></strong></p>}
    <p className="readout">{isPartial ? 'Menor saldo conhecido sem compra:' : 'Sem comprar, o menor saldo em 30 dias é'} <strong id="cash-worst"><Amount cents={scenario.worst.balanceCents}/></strong> <time dateTime={scenario.worst.date}>{civil(scenario.worst.date)}</time>{!isPartial && <span>({classifications[scenario.classification].toLowerCase()})</span>}</p>
    <figure className="plot"><svg viewBox="0 0 600 178" preserveAspectRatio="none" aria-hidden="true">
      {[14,64,114,164].map(v => <line key={v} x1="10" x2="590" y1={v} y2={v} stroke="#385481"/>)}
      {!isPartial && <line x1="10" x2="590" y1={y(result.reserveCents)} y2={y(result.reserveCents)} stroke="white" strokeWidth="2" strokeDasharray="6 6" vectorEffect="non-scaling-stroke"/>}
      <polyline points={points.map((p,i)=>`${x(i).toFixed(2)},${y(p.balanceCents).toFixed(2)}`).join(' ')} fill="none" stroke="#bdd7ff" strokeWidth="3" vectorEffect="non-scaling-stroke"/>
      <circle cx={x(worstIndex).toFixed(2)} cy={y(scenario.worst.balanceCents).toFixed(2)} r="4" fill="white"/>
    </svg><figcaption><span className="plot-key"><span>Saldo projetado</span>{!isPartial && <span className="reserve">Reserva: <Amount cents={result.reserveCents}/></span>}</span><span><time>{civil(points[0].date)}</time> a <time>{civil(points.at(-1)!.date)}</time></span></figcaption></figure>
    <details className="daily-details"><summary>Ver saldos dia a dia</summary><div className="table-scroll" role="region" aria-label="Tabela de saldos diários" tabIndex={0}><table id="daily"><caption>Projeção sem compra, por dia</caption><thead><tr><th scope="col">Data</th><th scope="col">Saldo</th></tr></thead><tbody>{points.map(p=><tr key={p.date}><th scope="row"><time dateTime={p.date}>{civil(p.date)}</time></th><td><Amount cents={p.balanceCents}/></td></tr>)}</tbody></table></div></details>
    {profile === 'consult' && <p>Peça revisão ao financeiro</p>}
    <Metadata result={result}/>
  </>;
}
function Compare({result}:{result:Projection}) {
  const blocked = result.pending.some(item => item.blocking);
  return <><Coverage result={result}/><p>Adiar não é economizar. Leia as parcelas fora dos 30 dias antes de comparar as opções.</p>
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Tabela do comparativo" aria-describedby="compare-scroll-tip"><table className="comparison"><caption>Reposição de estoque: efeitos no caixa</caption>
      <thead><tr><th scope="col">Opção</th><th scope="col">Leitura</th><th scope="col">Data do menor saldo</th><th scope="col">Menor saldo{blocked ? ' conhecido' : ''}</th>{!blocked && <th scope="col">Folga sobre a reserva</th>}<th scope="col">Pagamentos nos 30 dias</th><th scope="col">Pagamentos após 30 dias</th></tr></thead>
      <tbody>{Object.entries(result.scenarios).map(([key,s]) => <tr key={key} data-scenario={key}><th scope="row">{labels[key as keyof typeof labels]}</th><td className={s.classification === 'negative-balance' || s.classification === 'below-reserve' ? 'status-bad' : undefined}>{classifications[s.classification]}</td>{s.classification === 'missing-conditions' ? <td colSpan={blocked ? 4 : 5}>Sem métricas</td> : <><td><time dateTime={s.worst.date}>{civil(s.worst.date)}</time></td><td data-worst><Amount cents={s.worst.balanceCents}/></td>{!blocked && <td data-headroom><Amount cents={s.headroomCents}/></td>}<td><Payments payments={s.within}/></td><td><Payments payments={s.after}/></td></>}</tr>)}</tbody>
    </table></div><p className="table-tip" id="compare-scroll-tip">Se necessário, role a tabela para o lado para ver todas as parcelas.</p><Metadata result={result}/></>;
}
function Payments({payments}:{payments:readonly {date:string;amountCents:number}[]}) {
  return payments.length ? <ul>{payments.map((p,i)=><li key={i}><time dateTime={p.date}>{civil(p.date)}</time>: <Amount cents={p.amountCents}/></li>)}</ul> : <>Nenhum</>;
}
function Simulation({draft,setDraft,onCompare,result}:{draft:Draft;setDraft:React.Dispatch<React.SetStateAction<Draft>>;onCompare:(draft:Draft)=>void;result:Projection}) {
  const [error,setError] = useState('');
  let written = '';
  try { written = words(centsFromText(draft.principal)); } catch { /* Wait for a valid amount. */ }
  const update = (key:typeof offers[number], fn:(row:Draft['rows'][typeof key])=>Draft['rows'][typeof key]) => setDraft(d => ({...d, rows:{...d.rows,[key]:fn(d.rows[key])}}));
  return <><Coverage result={result}/><p>Use o mesmo valor de compra em todas as opções. Marque apenas as condições que o fornecedor ofereceu.</p><form noValidate onSubmit={e=>{e.preventDefault();try{onCompare(draft);setError('');}catch(reason){setError(reason instanceof RangeError && !/^[A-Z][a-z]+ (?:civil|cent|whole)/.test(reason.message) && !reason.message.includes('safe integer') ? reason.message : 'Não foi possível calcular. Confira os valores e as datas.');}}}>
    <div className="principal"><label htmlFor="principal">Valor da compra em reais</label><input id="principal" inputMode="decimal" maxLength={26} value={draft.principal} aria-describedby="written" onChange={e=>setDraft(d=>({...d,principal:e.target.value}))}/><small id="written">{written || 'Exemplo: 40.000,00'}</small></div>
    <div className="offers">{offers.map(key=>{const row=draft.rows[key];return <fieldset key={key}><legend>{labels[key]}</legend>
      <label className="check"><input type="checkbox" checked={row.offered} onChange={e=>update(key,r=>({...r,offered:e.target.checked}))}/> Fornecedor ofereceu</label>
      {row.offered && <>{key==='term' && <label>Encargos em reais<input inputMode="decimal" maxLength={26} value={row.fees} onChange={e=>update(key,r=>({...r,fees:e.target.value}))}/></label>}
      {row.payments.map((p,i)=><div className="payment" key={i}>
        <label>{key==='cash'?'Data do pagamento':`Data do pagamento ${i+1}`}<input type="date" value={p.date} onChange={e=>update(key,r=>({...r,payments:r.payments.map((item,j)=>j===i?{...item,date:e.target.value}:item)}))}/></label>
        {key!=='cash' && <label>Valor do pagamento {i+1}<input inputMode="decimal" maxLength={26} value={p.amount} onChange={e=>update(key,r=>({...r,payments:r.payments.map((item,j)=>j===i?{...item,amount:e.target.value}:item)}))}/></label>}
        {key!=='cash' && row.payments.length>1 && <button type="button" onClick={()=>update(key,r=>({...r,payments:r.payments.filter((_,j)=>j!==i)}))}>Remover pagamento {i+1}</button>}
      </div>)}
      {key!=='cash' && <button type="button" onClick={()=>update(key,r=>({...r,payments:[...r.payments,{date:'',amount:''}]}))}>Adicionar pagamento</button>}</>}
    </fieldset>;})}</div>
    <div role="alert">{error && <p className="notice">{error}</p>}</div>
    <div className="form-actions"><button className="primary">Comparar opções</button><button type="button" onClick={()=>{setDraft(initialDraft());setError('');}}>Restaurar exemplo</button></div>
  </form><Metadata result={result}/></>;
}
function App(){
  const [screen,setScreen]=useState<Screen>('landing');
  const [sample,setSample]=useState<Sample>('complete');
  const [profile,setProfile]=useState<Profile>('manager');
  const [draft,setDraft]=useState(initialDraft);
  const [comparison,setComparison]=useState<Projection|null>(null);
  const [activation,setActivation]=useState<ActivationHistory|null>(null);
  const [coverage,setCoverage]=useState<CoverageHistory|null>(null);
  const [access,setAccess]=useState(initialAccess);
  const focusHeading = useRef(false);
  const baseline = sample==='complete'?complete:sample==='partial'?partial:null;
  function go(next:Screen) { if (next!==screen){ focusHeading.current=true; setScreen(next); } }
  function submit(value:Draft){
    if (profile==='consult' || sample==='empty') return;
    setComparison(project(readDraft(sample,value))); go('comparison');
  }
  const title = {landing:'Como repor o estoque sem apertar o caixa?',home:'Início',simulation:'Simulação',comparison:'Comparativo',csv:'Prévia de CSV',batch:'Comparar lotes',activation:'Ativar lote',coverage:'Confirmar cobertura','batch-projection':'Projeção do lote',residual:'Residual não faturado',history:'Resultados anteriores',access:'Acessos'}[screen];
  const h1 = <h1 key={screen} tabIndex={-1} ref={node=>{if(node && focusHeading.current){focusHeading.current=false;node.focus();}}}>{title}</h1>;
  const cash = complete.scenarios.cash;
  if (screen==='landing') return <main className="layout" id="main" tabIndex={-1}><section className="hero"><svg viewBox="0 0 1000 250" preserveAspectRatio="none" aria-hidden="true"><path d="M0 249C260 249 386 179 583 179S856 144 1000 28" fill="none" stroke="#0055ff" strokeWidth="3" vectorEffect="non-scaling-stroke"/></svg>
    <div>{h1}<p>Veja o que muda no seu caixa nos próximos 30 dias antes de negociar a compra.</p><button className="primary" onClick={()=>go('home')}>Ver demonstração</button></div>
    <div className="example"><p>Exemplo de reposição</p><strong><Amount cents={centsFromText(initialDraft().principal)}/></strong>{cash.classification!=='missing-conditions' && <p>Neste exemplo sintético, pagar à vista leva o menor saldo a <Amount cents={cash.worst.balanceCents}/> em <time>{civil(cash.worst.date)}</time>.</p>}</div>
  </section></main>;
  const canSimulate = baseline && profile!=='consult';
  const canPreview = profile!=='consult';
  const canAccess = canOpenAccess(access,profile);
  return <main className="layout" id="main" tabIndex={-1}>
    <div className="toolbar"><nav aria-label="Demonstração"><button aria-current={screen==='home'?'page':undefined} onClick={()=>go('home')}>Início</button>{canSimulate && <button aria-current={screen==='simulation'?'page':undefined} onClick={()=>go('simulation')}>Simulação</button>}{canSimulate && comparison && <button aria-current={screen==='comparison'?'page':undefined} onClick={()=>go('comparison')}>Comparativo</button>}{canPreview && <><button aria-current={screen==='csv'?'page':undefined} onClick={()=>go('csv')}>Prévia de CSV</button><button aria-current={screen==='batch'?'page':undefined} onClick={()=>go('batch')}>Comparar lotes</button><button aria-current={screen==='activation'?'page':undefined} onClick={()=>go('activation')}>Ativar lote</button><button aria-current={screen==='coverage'?'page':undefined} onClick={()=>go('coverage')}>Confirmar cobertura</button><button aria-current={screen==='batch-projection'?'page':undefined} onClick={()=>go('batch-projection')}>Projeção do lote</button><button aria-current={screen==='residual'?'page':undefined} onClick={()=>go('residual')}>Residual não faturado</button><button aria-current={screen==='history'?'page':undefined} onClick={()=>go('history')}>Resultados anteriores</button></>}{canAccess && <button aria-current={screen==='access'?'page':undefined} onClick={()=>go('access')}>Acessos</button>}</nav>
      <div className="selectors"><label>Perfil de demonstração<select value={profile} onChange={e=>{setProfile(e.target.value as Profile);setDraft(initialDraft());setComparison(null);go('home');}}><option value="manager">Gestor</option><option value="finance">Financeiro</option><option value="consult">Consulta</option></select></label>
      <label>Cobertura sintética<select value={sample} onChange={e=>{setSample(e.target.value as Sample);setComparison(null);go('home');}}><option value="complete">Completa</option><option value="partial">Parcial</option><option value="empty">Sem dados</option></select></label></div>
    </div>{h1}
    {screen==='home' && (baseline ? <Cash result={baseline} profile={profile}/> : <><p>Nenhum retrato disponível</p><p>Escolha uma cobertura sintética para ver a projeção.</p>{profile==='consult' && <p>Peça revisão ao financeiro</p>}</>)}
    {screen==='simulation' && canSimulate && <Simulation draft={draft} setDraft={setDraft} onCompare={submit} result={baseline}/>}
    {screen==='comparison' && canSimulate && comparison && <Compare result={comparison}/>}
    {screen==='csv' && canPreview && <CsvPreview/>}
    {screen==='batch' && canPreview && <BatchComparison/>}
    {screen==='activation' && canPreview && <BatchActivation history={activation} onActivate={value=>{setActivation(value);setCoverage(null);}}/>}
    {screen==='coverage' && canPreview && (activation
      ? <BatchCoverage key={activation.active.version} snapshot={activation.active} history={coverage} onRecord={setCoverage}/>
      : <p role="status">Ative um lote apto para revisar a cobertura do novo retrato sintético.</p>)}
    {screen==='batch-projection' && canPreview && <BatchProjection/>}
    {screen==='residual' && canPreview && <BatchResidual/>}
    {screen==='history' && canPreview && <BatchHistory/>}
    {screen==='access' && canAccess && <OfflineAccess state={access} onChange={setAccess}/>}
    <p className="footer-note">Perfis e dados sintéticos, sem autenticação real, sessão persistente, regras de acesso do banco, importação real ou contratação. As alterações somem ao recarregar.</p>
  </main>;
}
createRoot(document.getElementById('root')!).render(<App/>);
