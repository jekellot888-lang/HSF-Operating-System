import {useState,useEffect,type FormEvent} from 'react';
import {api} from '../api';
import {useStore} from '../store';
import {F,Modal,Actions,Row2} from '../components/ui';
import {BidForm,DecisionForm,roleName} from '../forms';
import {today} from '../lib/derive';
import './watch.css';

type Notice={id:string;source:string;url:string;title:string;buyer:string;deadline:string|null;published:string|null;category:string;privateCompany:string|null;changed:string};
type Review={id:string;noticeId:string;companyId:string;department:string;reviewer:string|null;due:string|null;status:string;reason:string;notes:string;approvalId:string|null;opportunityId:string|null;version:number;confirmedBuyer:string;confirmedDeadline:string;updated:string};
type Feed={notices:Notice[];reviews:Review[];rules:{id:string;department:string;phrases:string}[];people:{id:string;companyId:string;roleId:string;name:string}[];sources:{source:string;checked:string|null;scanned:number;accepted:number;state:string;detail:string}[]};
const roles=['procurement','bizdev','operations','finance'];
const labels:Record<string,string>={matched:'New match',assigned:'In review',returned:'Revision needed',submitted:'Awaiting approval',approved:'Approved',rejected:'Rejected',dismissed:'Passed',tracked:'In pipeline'};
const format=(v:string)=>new Date(v).toLocaleString('en-GB',{timeZone:'Africa/Kampala',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
type Mode='rules'|'assign'|'submit'|'dismiss';
function WatchForm({mode,feed,n,r}:{mode:Mode;feed:Feed;n?:Notice;r?:Review}){
 const s=useStore(),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const allowed=s.session.companies.filter(c=>s.can('opportunity.create',c.id)&&s.scope.companyIds.has(c.id)&&(!n?.privateCompany||n.privateCompany===c.id));
 const [co,choose]=useState(r?.companyId??allowed[0]?.id??'');
 const rule=feed.rules.find(x=>x.id===co);
 const [dept,department]=useState(r?.department??rule?.department??'procurement');
 const options=feed.people.filter(p=>p.companyId===co&&p.roleId===dept);
 const current=feed.reviews.find(x=>x.companyId===co&&x.noticeId===n?.id);
 const submit=async(e:FormEvent<HTMLFormElement>)=>{
   e.preventDefault();if(busy)return;
   const fields=Object.fromEntries(new FormData(e.currentTarget));setBusy(true);setError('');
   try{
    await api.post('/intake/'+(mode==='rules'||mode==='assign'?mode:r!.id+'/review'),{...fields,companyId:co,department:dept,noticeId:n?.id,version:current?.version??0,action:mode});
    await s.refresh();s.closeModal();s.toast({rules:'Matching rules saved',assign:'Review assigned',submit:'Sent for approval',dismiss:'Marked as passed'}[mode]);
   }catch(err){setError((err as Error).message)}finally{setBusy(false)}
 };
 return <Modal title={{rules:'Alert rules',assign:'Assign review',submit:'Recommend a bid',dismiss:'Pass on this notice'}[mode]} sub={n?.title}>
 <form onSubmit={submit}>
 {(mode==='rules'||mode==='assign')&&<>
 <Row2><F label="Company"><select value={co} disabled={!!r} onChange={e=>{choose(e.target.value);department(feed.rules.find(x=>x.id===e.target.value)?.department??'procurement')}}>{allowed.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></F>
 <F label="Department"><select aria-label="Department" value={dept} onChange={e=>department(e.target.value)}>{roles.map(d=><option key={d} value={d}>{roleName(d)}</option>)}</select></F></Row2>
 {mode==='rules'?<><F label="Match any of these words or phrases"><textarea key={co} name="phrases" rows={5} maxLength={600} defaultValue={rule?.phrases}/></F>
 <p className="support">Separate phrases with commas. Matches use the title and buyer. Saving checks open notices again. Existing assignments stay with their reviewers. Supplier alerts always go to the subscribed company.</p></>:
 <><F label="Reviewer"><select key={co+dept} aria-label="Reviewer" name="reviewer" required defaultValue={options.find(x=>x.id===r?.reviewer)?.id??''}><option value="">Choose a reviewer</option>{options.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></F>
 <F label="Review by"><input name="due" type="date" required min={today()} max={n?.deadline??undefined} defaultValue={r?.due??''}/></F></>}
 {!options.length&&<p className="support">No active reviewer in this department. Choose another or ask an administrator to add a member.</p>}
 </>}
 {mode==='submit'&&<>
 <a className="jump" href={n!.url} target="_blank" rel="noreferrer">Check original notice</a>
 <F label="Verified buyer"><input name="buyer" maxLength={160} required defaultValue={r?.confirmedBuyer||n?.buyer}/></F>
 <Row2><F label="Closing date"><input name="deadline" required readOnly={!!n?.deadline} type="date" min={today()} defaultValue={n?.deadline??r?.confirmedDeadline??''}/></F>
 <F label="Decision needed by"><input name="due" type="date" min={today()} max={n?.deadline??undefined} required/></F></Row2></>}
 {mode!=='rules'&&<F label={mode==='assign'?'Instructions':mode==='submit'?'Why pursue this bid? Include eligibility, risks and closing time.':'Reason for passing'}><textarea name="notes" maxLength={mode==='assign'?900:1400} rows={4} required={mode!=='assign'}/></F>}
 {error&&<p role="alert" className="urgent">{error}</p>}
 <Actions><button type="button" className="btn g" onClick={s.closeModal}>Cancel</button><button disabled={busy||(mode==='assign'&&!options.length)} className="btn">{busy?'Saving…':{rules:'Save rules',assign:'Assign review',submit:'Send for approval',dismiss:'Pass on notice'}[mode]}</button></Actions>
 </form></Modal>
}

export function Watch(){
 const s=useStore(),[feed,update]=useState<Feed>(),[error,report]=useState(''),[query,search]=useState(''),[filter,set]=useState('Inbox'),[busy,setBusy]=useState(false),[attempt,retry]=useState(0);
 useEffect(()=>{let active=true;api.get<Feed>('/intake').then(f=>{if(active){update(f);report('')}}).catch(e=>{if(active)report(e.message)});return()=>{active=false}},[attempt,s.data.cursor]);
 useEffect(()=>{if(s.selected&&feed){set('All');search('');requestAnimationFrame(()=>document.getElementById('watch-'+s.selected)?.scrollIntoView({block:'center'}))}},[s.selected,!!feed]);
 async function check(){
   setBusy(true);try{const {ran}=await api.post<{ran:boolean}>('/intake/scan');s.toast(ran?'Source checks finished':'Checked within the last minute');retry(x=>x+1);await s.refresh()}catch(e){report((e as Error).message)}finally{setBusy(false)}
 }
 if(!feed)return <p role="status">{error||'Loading tender watch…'} {error&&<button className="jump" onClick={()=>retry(x=>x+1)}>Retry</button>}</p>;
 const can=s.can('opportunity.create');
 const open=(mode:Mode,n?:Notice,r?:Review)=>s.openModal(<WatchForm {...{mode,feed,n,r}}/>);
 const rows=feed.notices.flatMap(n=>{
  if(n.privateCompany&&!s.scope.companyIds.has(n.privateCompany))return [];
  const reviews=feed.reviews.filter(r=>r.noticeId===n.id&&s.scope.companyIds.has(r.companyId));
  return (reviews.length?reviews:[undefined]).map(r=>({n,r}));
 });
 const tabs:Record<string,typeof rows>={
  Inbox:rows.filter(({r})=>!r||r.status==='matched'),
  'My reviews':rows.filter(({r})=>r?.reviewer===s.session.user.id&&['assigned','returned'].includes(r.status)),
  Decisions:rows.filter(({r})=>r?.status==='submitted'),
  Approved:rows.filter(({r})=>r?.status==='approved'),All:rows
 };
 const results=tabs[filter].filter(({n,r})=>[n.source,n.title,n.buyer,r?.reason,r?.department,s.person(r?.reviewer)?.name].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 return <section className="desk watch">
  <header><div><small>Opportunity monitoring · Uganda</small><h2>Tender watch</h2></div>
  <div className="actions">{can&&<button className="btn g" onClick={()=>open('rules')}>Alert rules</button>}
  {(can||s.can('system.admin'))&&<button className="btn g" disabled={busy} onClick={check}>{busy?'Checking…':'Check now'}</button>}
  {can&&<button className="btn" onClick={()=>s.openModal(<BidForm/>)}>Enter a notice</button>}</div></header>
  <div className="sourceGrid">{feed.sources.map(x=>{
    const stale=x.checked&&Date.now()-Date.parse(x.checked)>7200000;
    return <div key={x.source}><strong>{x.source}</strong><span className={x.state==='ok'&&!stale?'healthy':'urgent'}>{stale?'Stale':x.state==='ok'?x.accepted+' shortlisted · '+x.scanned+' checked':x.state}</span>
    <small>{x.detail|| (x.source==='PPDA'?'Public bids':x.source==='eGP 2.0'?'Supplier alerts':'Indexed headlines')}</small>
    {x.checked&&<small>{format(x.checked)} EAT</small>}</div>})}</div>
  <details><summary>Coverage and verification</summary><p className="support">Checks run hourly while the local server runs. Newspaper checks search the last 30 days of Google News headlines and can miss print ads and PDFs. eGP uses authenticated supplier emails. Check amendments, eligibility and closing time with the buyer.</p>
  <div className="sources">{Object.entries({'PPDA':'https://gpp.ppda.go.ug/public/bid-invitations','eGP 2.0':'https://egp.go.ug/egp/notices/bid-notices','Daily Monitor':'https://www.monitor.co.ug/','New Vision':'https://www.newvision.co.ug/'}).map(([name,url])=><a key={name} href={url} target="_blank" rel="noreferrer">{name}</a>)}</div></details>
  {error&&<p role="alert">{error} <button className="jump" onClick={()=>retry(x=>x+1)}>Retry</button></p>}
  <div className="queueTabs">{Object.entries(tabs).map(([key,items])=><button key={key} aria-pressed={filter===key} onClick={()=>set(key)}>{key} <b>{items.length}</b></button>)}</div>
  <div className="finder"><input type="search" aria-label="Search tender watch" placeholder="Search notices, buyers or reviewers" value={query} onChange={e=>search(e.target.value)}/></div>
  <div className="ledger">{results.map(({n,r})=>{
   const a=s.data.approvals.find(x=>x.id===r?.approvalId),stage=r?.status??'unmatched';
   const mine=r?.reviewer===s.session.user.id&&['assigned','returned'].includes(stage);
   const editable=can&&(!r||s.can('opportunity.create',r.companyId))&&['matched','unmatched','assigned','returned','dismissed'].includes(stage);
   const expired=!!n.deadline&&n.deadline<today();
   return <article key={r?.id??n.id} id={'watch-'+(r?.id??n.id)} className={'decision '+(r&&r.id===s.selected?'focused':'')}>
    <div><small>{n.source} · {n.buyer||'Buyer to verify'} {n.published&&' · Published '+n.published}</small>
     <h3><a href={n.url} target="_blank" rel="noreferrer">{n.title} ↗</a></h3>
     <div className="watchMeta"><span className={expired?'urgent':''}>{n.deadline?'Closes '+n.deadline:'Deadline to verify'}</span>{r&&<span>{s.companyOf(r.companyId).mark} · {roleName(r.department)} · {r.reason}</span>}</div>
     {r&&n.changed>r.updated&&<p className="urgent">Notice updated. Check the source before proceeding.</p>}
     {r?.reviewer&&<p>{s.person(r.reviewer)?.name} {r.due&&' · Review by '+r.due}</p>}
     {r?.notes&&<p>{r.notes}</p>}{a?.decisionComment&&<p>Decision note · {a.decisionComment}</p>}
     {a&&stage==='submitted'&&<p className="support">{a.supportingInfo.split('\n').slice(0,2).join(' · ')} · Decision by {a.dueOn}</p>}
    </div>
    <div className="reviewActions"><strong>{labels[stage]??'Unmatched'}</strong>
    <div className="actions">
     {editable&&!expired&&<button className="btn g" onClick={()=>open('assign',n,r)}>{r?.reviewer?'Reassign':'Assign review'}</button>}
     {r&&(mine||editable)&&stage!=='dismissed'&&<button className="jump" onClick={()=>open('dismiss',n,r)}>Pass</button>}
     {mine&&!expired&&<button className="btn" onClick={()=>open('submit',n,r)}>Recommend bid</button>}
     {a&&stage==='submitted'&&s.can('approval.decide',a.companyId)&&a.requesterUserId!==s.session.user.id&&(['approved','returned','rejected'] as const).map((decision,i)=><button className={i?'btn g':'btn'} key={decision} onClick={()=>s.openModal(<DecisionForm approval={a} decision={decision}/>)}>{['Approve','Return','Reject'][i]}</button>)}
     {r&&stage==='approved'&&s.can('opportunity.create',r.companyId)&&!expired&&<button className="btn" onClick={()=>s.openModal(<BidForm reviewId={r.id} draft={{companyId:r.companyId,title:n.title,entityName:r.confirmedBuyer,deadlineOn:r.confirmedDeadline,source:n.source,sourceUrl:n.url,publishedOn:n.published,procurementType:n.category,ownerUserId:r.reviewer}}/>)}>Create opportunity</button>}
     {r?.opportunityId&&<button className="jump" onClick={()=>s.open(r.companyId,'command',r.opportunityId)}>Open opportunity</button>}
    </div></div>
   </article>
  })}{!results.length&&<p className="blank">No notices in this view. <button className="jump" onClick={()=>{set('All');search('')}}>Show all notices</button></p>}</div>
 </section>
}
