import React, {useRef,useState} from 'react';
import {createAccessState,hasCapability,transitionAccess,type AccessCommand,type AccessContext,type AccessState,type Capability,type Membership} from './access-policy.ts';

declare const __ACCESS_FIXTURE__: {memberships: Membership[]; grant: AccessCommand & {action:'grant'}};
const {memberships: seeds, grant} = __ACCESS_FIXTURE__;
const companies = [...new Set(seeds.map(member=>member.companyId))];
const actions = {grant:'Concessão',revoke:'Revogação',regrant:'Restauração explícita'} as const;
type Action = keyof typeof actions;
const auditActions = {...actions,replace:'Substituição'};

export const initialAccess = () => createAccessState(seeds);

function demoAdministrator(companyId:string):AccessContext|undefined {
  const seed = seeds.find(member=>member.companyId===companyId && member.capabilities.includes('administrar'));
  return seed && {synthetic:true,companyId,userId:seed.userId,version:seed.version};
}

export function canOpenAccess(state:AccessState, profile:string):boolean {
  return profile==='manager' && companies.some(id=>hasCapability(state,demoAdministrator(id),'administrar'));
}

type Props = {state:AccessState; onChange:(next:AccessState)=>void};

export function OfflineAccess({state,onChange}:Props) {
  const [company,setCompany] = useState(companies[0]);
  const actor = demoAdministrator(company);
  return <div className="offline-access">
    <p>Exercício isolado com empresas e usuários fictícios. Sem autenticação real, sessão persistente ou RLS. Não altera o caixa; recarregar apaga as alterações e a trilha.</p>
    <label>Empresa sintética<select value={company} onChange={event=>{
      if (companies.includes(event.target.value)) setCompany(event.target.value);
    }}>{companies.map(id=><option key={id}>{id}</option>)}</select></label>
    {actor && hasCapability(state,actor,'administrar')
      ? <CompanyAccess key={company} actor={actor} state={state} onChange={onChange}/>
      : <p role="status">Administração sintética indisponível nesta empresa.</p>}
  </div>;
}

function CompanyAccess({actor,state,onChange}:Props & {actor:AccessContext}) {
  const {companyId} = actor;
  const members = state.memberships.filter(member=>member.companyId===companyId);
  const audit = state.audit.filter(event=>event.companyId===companyId);
  const targets = seeds.filter(member=>member.companyId===companyId).map(member=>member.userId);
  if (companyId===grant.companyId) targets.push(grant.userId);
  const [userId,setUser] = useState(targets[0]);
  const [action,setAction] = useState<Action>('grant');
  const [pending,setPending] = useState<AccessCommand|null>(null);
  const [message,setMessage] = useState('');
  const reviewButton = useRef<HTMLButtonElement>(null);

  function clear() { setPending(null); setMessage(''); }
  function finish(text:string) { setPending(null); setMessage(text); reviewButton.current?.focus(); }
  function review() {
    if (!targets.includes(userId) || !Object.hasOwn(actions,action)) return;
    const target = members.find(member=>member.userId===userId);
    if (action!=='grant' && !target) { finish('Não existe vínculo para esta ação.'); return; }
    const sequence = audit.length+1;
    const common = {companyId,userId,eventId:`sint-evento-${sequence}`,at:new Date(Date.parse(grant.at)+(sequence-1)*1000).toISOString()};
    const capabilities:readonly Capability[] = grant.capabilities;
    setMessage('');
    setPending(action==='grant' ? {...common,action,expectedVersion:null,capabilities} : action==='revoke'
      ? {...common,action,expectedVersion:target!.version} : {...common,action,expectedVersion:target!.version,capabilities});
  }
  function confirm() {
    if (!pending) return;
    const result = transitionAccess(state,actor,pending);
    if (result.status==='changed') {
      onChange(result.state);
      finish('Alteração registrada na trilha de auditoria.');
    } else if (result.status==='refused') {
      const revoked = members.some(member=>member.userId===pending.userId && member.revokedAt!==null);
      finish(result.reason==='last-admin' ? 'Recusado: não é possível remover o último administrador ativo.'
        : result.reason==='wrong-status' && pending.action==='grant' && revoked ? 'Recusado: vínculo revogado. Use a restauração explícita.'
        : 'Alteração recusada. Nenhum vínculo ou evento foi alterado.');
    } else finish('Nenhuma alteração registrada.');
  }

  return <>
    <p>Autor sintético: <strong>{actor.userId}</strong>. Os instantes da trilha são fixos para o exercício (UTC).</p>
    <fieldset><legend>Alterar vínculo</legend>
      <div className="selectors">
        <label>Usuário-alvo sintético<select value={userId} onChange={event=>{setUser(event.target.value);clear();}}>
          {targets.map(id=><option key={id}>{id}</option>)}
        </select></label>
        <label>Ação sintética<select value={action} onChange={event=>{setAction(event.target.value as Action);clear();}}>
          {Object.entries(actions).map(([id,label])=><option value={id} key={id}>{label}</option>)}
        </select></label>
      </div>
      <button ref={reviewButton} onClick={review}>Revisar alteração</button>
      {pending && <section className="notice" aria-label="Revisão da alteração" onKeyDown={event=>{
        if (event.key==='Escape') { event.stopPropagation();finish('Revisão cancelada.'); }
      }}>
        <p>{auditActions[pending.action]} de <strong>{pending.userId}</strong> em <strong>{pending.companyId}</strong>.
          {'capabilities' in pending ? ` Capacidades: ${pending.capabilities.join(', ')}.` : ' O vínculo ficará sem capacidades ativas.'}</p>
        <div className="form-actions"><button className="primary" onClick={confirm}>Confirmar alteração</button>
          <button onClick={()=>finish('Revisão cancelada.')}>Cancelar revisão</button></div>
      </section>}
      <div role="status">{message && <p>{message}</p>}</div>
    </fieldset>
    <section className="metadata" aria-labelledby="demo-access-members">
      <h2 id="demo-access-members">Vínculos sintéticos</h2>
      <ul>{members.map(member=><li key={member.userId}>
        <strong>{member.userId}</strong> — Versão {member.version} — {member.revokedAt===null?'Ativo':'Revogado'}
        {member.capabilities.length>0 && ` — ${member.capabilities.join(', ')}`}
      </li>)}</ul>
    </section>
    <section className="metadata" aria-labelledby="demo-access-audit">
      <h2 id="demo-access-audit">Trilha de auditoria</h2>
      {audit.length===0 ? <p>Nenhuma alteração registrada nesta empresa.</p> : <ol>{audit.map(event=><li key={event.id}><dl>
        <div><dt>Evento</dt><dd>{event.id}</dd></div><div><dt>Empresa</dt><dd>{event.companyId}</dd></div>
        <div><dt>Autor</dt><dd>{event.actorUserId}</dd></div><div><dt>Ação</dt><dd>{auditActions[event.action]}</dd></div>
        <div><dt>Usuário-alvo</dt><dd>{event.targetUserId}</dd></div><div><dt>Instante UTC</dt><dd><time dateTime={event.at}>{event.at}</time></dd></div>
        <div><dt>Versão do vínculo</dt><dd>{event.version}</dd></div>
      </dl></li>)}</ol>}
    </section>
  </>;
}
