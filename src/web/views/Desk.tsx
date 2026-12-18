import {useEffect,useState} from 'react';
import {api, type Opportunity} from '../api';
import {useStore} from '../store';
import {ApprovalRequestForm, BidForm, DecisionForm} from '../forms';
import {daysTo,fd,inScope,isOpen,preparing} from '../lib/derive';
import {stageOf} from '../../shared/rules';

export function Desk(){
  const s=useStore(), {data,scope}=s;
  const [query,search]=useState(''),[filter,set]=useState('Open');
  const group=data.opportunities.filter(o=>inScope(scope,o));
  const pending=data.approvals.filter(a=>inScope(scope,a)&&['submitted','under_review'].includes(a.status));
  const filters:Record<string,Opportunity[]>={
    Open:group.filter(isOpen),
    'Due in 7 days':group.filter(o=>preparing(o)&&isOpen(o)&&o.deadlineOn&&daysTo(o.deadlineOn)>=0&&daysTo(o.deadlineOn)<=7),
    'No owner':group.filter(o=>isOpen(o)&&!o.ownerUserId),
    Closed:group.filter(o=>!isOpen(o))
  };
  const needle=query.trim().toLowerCase();
  const list=(filters[filter]??[]).filter(o=>[o.title,o.entityName,o.code,o.procurementRef,o.source,s.person(o.ownerUserId)?.name].join(' ').toLowerCase().includes(needle));
  return <section className="desk">
    <header><div><small>{s.session.user.shortName} · {s.company?.name ?? 'Group portfolio'}</small><h2>Deal register</h2></div>
    {s.can('opportunity.create') && <button className="btn" onClick={()=>s.openModal(<BidForm/>)}>New opportunity</button>}</header>
    <div className="filters">{Object.entries(filters).map(([key,rows])=><button key={key} aria-pressed={filter===key} onClick={()=>set(key)}>{key} <b>{rows.length}</b></button>)}
      <button aria-pressed={filter==='Decisions'} onClick={()=>set('Decisions')}>Decisions <b>{pending.length}</b></button></div>
    {filter!=='Decisions' && <div className="finder"><input type="search" aria-label="Search deals" value={query} placeholder="Search deals, buyers, references or owners" onChange={e=>search(e.target.value)}/>
    </div>}
    {filter==='Decisions' ? <Decisions/> : <div className="ledger">
      <div className="record labels"><span>Opportunity / buyer</span><span>Stage</span><span>Owner</span><span>Deadline</span><span>Decision</span></div>
      {list.map(o=>{
        const approval=data.approvals.filter(a=>a.relatedType==='opportunity'&&a.relatedId===o.id).at(-1);
        return <div className="record" key={o.id}>
        <button className="subject" onClick={()=>s.open(o.companyId,'command',o.id)}><small>{s.companyOf(o.companyId).mark} · {o.entityName}</small><strong>{o.title}</strong>{o.nextAction&&<span>{o.nextAction}</span>}</button>
        <span style={{color:stageOf(o.stageId).color}}>{stageOf(o.stageId).name}</span>
        <span>{s.person(o.ownerUserId)?.name||'Unassigned'}</span>
        <time title="Submission deadline" className={o.deadlineOn&&preparing(o)&&daysTo(o.deadlineOn)<=3?'urgent':''}>{o.deadlineOn ? fd(o.deadlineOn)+", "+o.deadlineOn.slice(0,4) : "No date"}</time>
        {approval && ['submitted','under_review'].includes(approval.status) ? <button className="jump" onClick={()=>set('Decisions')}>Pending</button> :
          <div>{approval?.status}{s.can('approval.request',o.companyId)&&<button className="jump" onClick={()=>s.openModal(<ApprovalRequestForm bid={o}/>)}>{approval?'Ask again':'Request decision'}</button>}{!approval&&!s.can('approval.request',o.companyId)&&'—'}</div>}
        </div>})}
      {!list.length&&<p className="blank">No deals match these filters.</p>}
    </div>}
  </section>
}

function Decisions(){
  const s=useStore();
  const rows=s.data.approvals.filter(a=>inScope(s.scope,a)&&['submitted','under_review'].includes(a.status)).sort((a,b)=>(a.dueOn||'z').localeCompare(b.dueOn||'z'));
  return <div className="ledger">
    {s.can('approval.request')&&<button className="jump" onClick={()=>s.openModal(<ApprovalRequestForm/>)}>Ask for a decision</button>}
    {rows.map(a=><article key={a.id} className="decision">
      <div><small>{s.companyOf(a.companyId).mark} · {a.decisionType.replaceAll('_',' ')} · {a.dueOn?'Due '+a.dueOn:'No due date'}</small><h3>{a.title}</h3>
      <p>{a.supportingInfo}</p>
      {a.relatedType==='opportunity'&&s.data.opportunities.some(o=>o.id===a.relatedId&&o.companyId===a.companyId)&&<button className="jump" onClick={()=>s.open(a.companyId,'command',a.relatedId)}>View linked bid</button>}</div>
      {s.can('approval.decide',a.companyId)&&a.requesterUserId!==s.session.user.id&&<div className="actions">{(['approved','returned','rejected'] as const).map((decision,i)=><button key={decision} className={i?'btn g':'btn'} onClick={()=>s.openModal(<DecisionForm approval={a} decision={decision}/>)}>{['Approve','Return','Reject'][i]}</button>)}</div>}
    </article>)}
    {!rows.length&&<p className="blank">No decisions waiting.</p>}
  </div>
}


export { Watch } from "./Watch";
