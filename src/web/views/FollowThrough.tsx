import { useState } from 'react';
import { Avatar, Dpill, Kpi, PathIcon, PersonChip, Unverified, c } from '../components/ui';
import { ApprovalRequestForm, DecisionForm, DossierForm, MessageBox, TaskForm, chaseText } from '../forms';
import { RANK, accountability, daysTo, fd, inScope, isOpen, isStale, lastUpdate, passed, preparing, today } from '../lib/derive';
import { TASK_CATEGORIES, TASK_STATUS, stageOf, workingDaysSince } from '../../shared/rules';
import { useStore } from '../store';

const CAT_COLOR: Record<string, string> = { Approval: '#8f7cf7', Registration: '#5fa8e0', Delivery: '#3ecf8e', Authorization: '#e59a6b', 'Legal & guarantees': '#e5484d', 'Bid follow-up': '#c7c98a', 'Client engagement': '#f06fb0', 'Finance & admin': '#e2b35a', 'Contract set-up': '#4fd1c5', Task: '#8b8d92' };
const PRI: Record<string, number> = { routine: 0, watch: 1, critical: 2 };
const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

export function FollowThrough() {
  const s = useStore(), { data, scope } = s, acc = accountability(data, scope);
  const [filter, setFilter] = useState('Open');
  const B = data.opportunities.filter((o) => inScope(scope, o));
  const lodged = B.filter((o) => o.submitted === 1), notSubmitted = B.filter((o) => o.stageId === 'lost' && o.submitted === 0), lostNoReason = B.filter((o) => o.stageId === 'lost' && o.submitted !== 0 && !o.outcomeReason);
  const unknown = B.filter(passed), won = B.filter((o) => o.stageId === 'won'), inEval = B.filter((o) => o.stageId === 'sub' || o.stageId === 'eval');
  const pending = data.approvals.filter((a) => inScope(scope, a) && ['submitted', 'under_review'].includes(a.status)), decided = data.approvals.filter((a) => inScope(scope, a) && ['approved', 'rejected', 'returned'].includes(a.status));
  const request = data.requests.find((r) => inScope(scope, r)), items = request ? data.requestItems.filter((i) => i.requestId === request.id) : [];
  const flags = data.flags.filter((f) => scope.companyIds.has(f.companyId) && f.entityType === 'opportunity');
  const gapTasks = acc.all.filter((t) => t.gapNote && t.status !== 'closed');
  const shown = acc.all.filter((t) => filter === 'All' || (filter === 'Open' ? t.status !== 'closed' : t.category === filter)).sort((a, b) => Number(a.status === 'closed') - Number(b.status === 'closed') || PRI[b.priority] - PRI[a.priority] || lastUpdate(data, a).localeCompare(lastUpdate(data, b)));
  const auto = B.filter((o) => passed(o) || (o.stageId === 'eval' && o.deadlineOn && workingDaysSince(o.deadlineOn, today()) > o.evaluationDays + 10));
  const owners = data.people.map((p) => ({ p, matters: acc.open.filter((t) => t.ownerUserId === p.id || data.taskAssignments.some((a) => a.taskId === t.id && a.userId === p.id)).length, bids: B.filter((o) => isOpen(o) && o.ownerUserId === p.id).length })).filter((x) => x.matters || x.bids).sort((a, b) => b.matters + b.bids - a.matters - a.bids);
  const canAdd = s.session.companies.some((co) => scope.companyIds.has(co.id) && s.can('task.create', co.id));
  const canAsk = s.session.companies.some((co) => scope.companyIds.has(co.id) && s.can('approval.request', co.id));
  const src = request?.source, age = request ? -daysTo(request.requestedAt.slice(0, 10)) : 0;
  const answerLink: Record<string, [string, string, string]> = { out: ['Outcomes ledger', 'ledger', `${won.length} awarded · ${lodged.length} lodged`], reg: ['Action register', 'register', `${acc.open.length} open · ${Math.round(acc.coverage * 100)}% fully owned`], drone: ['Dossier', 'dossier', request?.answeredAt ? 'answered' : `open ${age} days`], vis: ['Decisions & support', 'support', `${pending.length} waiting`] };
  const funnel: [string, number][] = [['Tracked', B.length], ['Submitted', lodged.length], ['In evaluation', inEval.length], ['Awarded', won.length], ['Contract recorded', data.contracts.filter((ct) => inScope(scope, ct)).length]];
  const fmax = Math.max(1, funnel[0][1]);
  const ledger: [string, string, [number, string][]][] = [
    ['Activities recorded', 'act', [[lodged.length, 'bids submitted'], [B.filter((o) => o.prebidOn && daysTo(o.prebidOn) < 0).length, 'pre-bid site meetings attended'], [data.updates.filter((u) => inScope(scope, u)).length, 'weekly reports on file']]],
    ['Outcomes delivered', 'out', [[won.length, `award${won.length === 1 ? '' : 's'}`], [acc.closed, 'matters closed'], [data.payments.filter((p) => inScope(scope, p) && p.status === 'confirmed').length, 'payments confirmed received']]],
    ['Outcomes at risk', 'rk', [[notSubmitted.length, 'bid not submitted'], [lostNoReason.length, 'bid lost, no reason recorded'], [unknown.length, 'deadlines passed, status unknown'], [acc.critical, 'critical matters open']]],
  ];
  return (
    <div className="view">
      <div className="head" style={{ marginBottom: 12 }}>
        <h2>Follow-through</h2><Kpi icon="◎" value={acc.open.length} label="Open matters" /><Kpi icon="✓" value={`${Math.round(acc.coverage * 100)}%`} label="Fully owned" good={acc.coverage >= 0.7} /><Kpi icon="!" value={acc.critical} label="Critical" />
        <div className="grow" /><button className="btn g" onClick={() => window.print()}>Print brief</button>
      </div>
      <p className="mut" style={{ fontSize: 11.5, margin: '-4px 0 12px', maxWidth: 820 }}>Every pending matter with its owner, its date and its history until closure. Counts on this page are worked out from saved records and change as people update them.</p>

      {src?.paragraphs && <div className="panel em" style={{ animationDelay: '.04s' }}>
        <div className="emh"><Avatar initials={(src.from ?? '?').split(' ').map((w) => w[0]).join('').slice(0, 2)} style={{ background: '#e9a6a6', color: '#3a1010', width: 34, height: 34 }} /><div style={{ minWidth: 0 }}><div className="iv" style={{ fontWeight: 600 }}>{src.from}</div><div className="mut" style={{ fontSize: 11 }}>To: {src.to} · Cc: {src.cc}</div></div><div className="grow" /><span className="mono mut" style={{ fontSize: 11 }}>{fd(src.date)} · {src.date?.slice(11)}</span></div>
        <div className="emb">{src.paragraphs.map(([kind, text], i) => <div key={i} className={`emp ${kind}`}><p>{text}</p>{answerLink[kind] ? <a className="ema" href={`#${answerLink[kind][1]}`} onClick={(e) => { e.preventDefault(); scrollTo(answerLink[kind][1]); }}><span>→ {answerLink[kind][0]}</span><em>{answerLink[kind][2]}</em></a> : <span />}</div>)}</div>
      </div>}

      <div id="ledger" className="sect">
        <div className="sech"><span className="secn">1</span><div><div className="eyebrow">“Progress is measured … by tangible outcomes delivered”</div><h3>Outcomes, not activities</h3></div></div>
        <div className="trow" style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr))' }}>{ledger.map(([h, k, rows], i) => <div key={k} className={`panel ldg ${k}`} style={{ animationDelay: `${i * 70}ms` }}><div className="eyebrow" style={{ marginBottom: 10 }}>{h}</div>{rows.map((r) => <div className="lr" key={r[1]}><b>{r[0]}</b><span>{r[1]}</span></div>)}</div>)}</div>
        <div className="panel" style={{ marginTop: 12 }}><div className="ph"><h3>From tender to contract</h3><span className="mut" style={{ fontSize: 11 }}>Each bar is bids that reached that stage. The drop between bars is where effort does not yet turn into outcomes.</span></div>
          <div className="fun" style={{ gridTemplateColumns: `repeat(${funnel.length},1fr)` }}>{funnel.map((f, i) => <div className="fc" key={f[0]} style={{ animationDelay: `${i * 80}ms` }}><div className="fb"><i style={{ height: `${Math.max(4, (100 * f[1]) / fmax)}%` }} /></div><b>{f[1]}</b><small>{f[0]}</small>{i > 0 && <em>{funnel[i - 1][1] ? Math.round((100 * f[1]) / funnel[i - 1][1]) : 0}%</em>}</div>)}</div></div>
      </div>

      <div id="register" className="sect">
        <div className="sech"><span className="secn">2</span><div><div className="eyebrow">“Tracked with clear ownership, defined timelines and regular status updates until closure”</div><h3>Action register</h3></div><div className="grow" />{canAdd && <button className="btn g" onClick={() => s.openModal(<TaskForm />)}>＋ Add matter</button>}</div>
        <div className="trow kbrow" style={{ gridTemplateColumns: 'repeat(5,minmax(0,1fr))', marginBottom: 12 }}>{([['Open matters', acc.open.length, '#7f9cc9'], ['Without an owner', acc.open.length - acc.owned, '#e5484d'], ['Without a date', acc.open.length - acc.dated, '#e2b35a'], ['No update in 7 days', acc.stale, '#e59a6b'], ['Closed', acc.closed, '#3ecf8e']] as const).map((k, i) => <div key={k[0]} className="panel kb" style={c(k[2], { animationDelay: `${i * 50}ms` })}><b>{k[1]}</b><small>{k[0]}</small></div>)}</div>
        <div className="panel" style={{ padding: '10px 12px' }}>
          <div className="chips2">{['All', 'Open', ...TASK_CATEGORIES].map((cat) => { const cnt = cat === 'All' ? acc.all.length : cat === 'Open' ? acc.open.length : acc.all.filter((t) => t.category === cat).length; return cnt || cat === 'All' ? <button key={cat} className={filter === cat ? 'on' : ''} onClick={() => setFilter(cat)} style={CAT_COLOR[cat] ? c(CAT_COLOR[cat]) : undefined}>{cat} <em>{cnt}</em></button> : null; })}</div>
          <div style={{ overflowX: 'auto' }}><table className="dt2" style={{ minWidth: 980 }}><thead><tr><th>Matter</th><th>Type</th><th>Owner</th><th>Opened</th><th>Due</th><th className="r">Days open</th><th>Last update</th><th>Status</th><th /></tr></thead><tbody>
            {shown.map((t, j) => { const lu = lastUpdate(data, t), stale = isStale(data, t), open = t.status !== 'closed';
              return (
                <tr key={t.id} className={`cl ${open ? '' : 'done'}`} onClick={() => s.openModal(<TaskForm task={t} />)} style={{ animation: `up .35s ${j * 25}ms backwards` }}>
                  <td style={{ maxWidth: 330 }}><div className="iv">{t.priority === 'critical' && open && <span className="dotc" />}{t.title}</div><div className="mut" style={{ fontSize: 10.5 }}>{s.companyOf(t.companyId).mark} · {t.counterpart || '—'}{t.gapNote && <> · <span style={{ color: 'var(--warn)' }}>gap noted</span></>}</div></td>
                  <td><span className="ctag" style={c(CAT_COLOR[t.category] ?? '#8b8d92')}>{t.category}</span></td>
                  <td><PersonChip id={t.ownerUserId} fallback={t.ownerLabel || undefined} /></td>
                  <td className="mono mut">{fd(t.openedOn)}</td>
                  <td>{t.dueOn ? <span className={`mono ${daysTo(t.dueOn) < 0 && open ? 'dn' : ''}`}>{fd(t.dueOn)}</span> : <Dpill level="warn">None</Dpill>}</td>
                  <td className="r mono">{open ? -daysTo(t.openedOn) : '—'}</td>
                  <td><span className={`mono ${stale ? 'dn' : ''}`}>{fd(lu)}</span>{stale && <span className="mut" style={{ fontSize: 10 }}> {-daysTo(lu)}d ago</span>}</td>
                  <td><span className="stp" style={c(TASK_STATUS[t.status][1])}>{TASK_STATUS[t.status][0]}</span></td>
                  <td>{open && <button className="btn sm g" onClick={(e) => { e.stopPropagation(); s.openModal(<MessageBox title="Follow-up" text={chaseText(s, t)} />); }}>Chase</button>}</td>
                </tr>); })}
          </tbody></table></div>
          {!shown.length && <div className="empty">No matters in this view.</div>}
          {auto.length > 0 && <><div className="eyebrow" style={{ margin: '14px 0 8px' }}>Raised automatically from the tender list</div><div className="autol">{auto.map((o) => <div key={o.id} className="cl" onClick={() => s.open(s.company ? s.company.id : o.companyId, 'command', o.id)}><span className="dotc" style={{ background: passed(o) ? '#e2b35a' : '#e59a6b' }} /><b>{o.entityName}</b> {o.title}<span className="mut"> · {passed(o) ? `closed ${fd(o.deadlineOn)}, submission not recorded` : `evaluation at ${workingDaysSince(o.deadlineOn!, today())} working days`}</span></div>)}</div></>}
        </div>
        {owners.length > 0 && <div className="panel" style={{ marginTop: 12 }}><div className="ph"><h3>Who owns what</h3><span className="mut" style={{ fontSize: 11 }}>Open matters and open bids per person.</span></div><div className="ownr">
          {owners.map(({ p, matters, bids }) => <div key={p.id}><Avatar initials={p.initials} small /><span className="iv">{p.shortName || p.name}</span><span className="mut">{matters} matter{matters === 1 ? '' : 's'} · {bids} bid{bids === 1 ? '' : 's'}</span></div>)}
          <div><Avatar initials="?" small style={{ background: '#3a2224', color: '#f1898c' }} /><span className="iv">Unassigned</span><span className="mut">{acc.open.length - acc.owned} matters · {B.filter((o) => isOpen(o) && !o.ownerUserId).length} bids</span></div>
        </div></div>}
      </div>

      {request && <div id="dossier" className="sect">
        <div className="sech"><span className="secn">3</span><div><div className="eyebrow">Requested by {request.requesterLabel} · {request.asks.join(' · ')}</div><h3>{request.title}</h3></div><div className="grow" /><Unverified status="unverified" /><Dpill level={request.answeredAt ? undefined : 'crit'}>{request.answeredAt ? 'Answered' : `Asked ${fd(request.requestedAt)} · open ${age} days`}</Dpill></div>
        <div className="trow" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>{items.map((it, j) => { const opp = data.opportunities.find((o) => o.id === it.opportunityId); const F: [string, string][] = [['Submission', it.submission], ['Current status', it.currentStatus], ['Responses received', it.responses], ['Outstanding requirements', it.outstanding], ['Expected next steps', it.nextSteps]];
          return (
            <div key={it.id} className="panel dos" style={{ animationDelay: `${j * 90}ms` }}>
              <div className="ph" style={{ marginBottom: 8 }}><h3 style={{ fontSize: 16 }}>{it.counterpart}</h3><div className="grow" />{opp ? <span className="stp" style={c(stageOf(opp.stageId).color)}>{stageOf(opp.stageId).name}</span> : <span className="stp" style={c('#8b8d92')}>No record</span>}</div>
              {F.map(([k, v]) => <div className="dq" key={k}><span className="eyebrow">{k}</span><p className={/None recorded|Unknown|^No /.test(v) ? 'gapt' : ''}>{v || '—'}</p></div>)}
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12 }}>{it.ownerUserId ? <PersonChip id={it.ownerUserId} /> : <Dpill level="crit">No owner</Dpill>}<div className="grow" />
                {s.can('task.create', request.companyId) && <button className="btn sm g" onClick={() => s.openModal(<DossierForm item={it} answered={!!request.answeredAt} />)}>Record update</button>}
                <button className="btn sm" onClick={() => s.openModal(<MessageBox title={`Follow-up: ${it.counterpart}`} text={`Hi team,\n\nThe Chairman asked on ${fd(request.requestedAt)} for an update on: ${request.title} (${it.counterpart}). Please reply with:\n\n${request.asks.map((a, i) => `${i + 1}. ${a}`).join('\n')}\n\nWhat we have so far: ${it.submission}\n\nThanks,\n${s.session.user.shortName}`} />)}>Draft follow-up</button></div>
            </div>); })}</div>
        <p className="mut" style={{ fontSize: 11, marginTop: 8 }}>The fields mirror the question that was asked. Gaps in red are what the records do not answer yet.</p>
      </div>}

      <div id="support" className="sect">
        <div className="sech"><span className="secn">{request ? 4 : 3}</span><div><div className="eyebrow">“Visibility … so that appropriate management decisions and support can be provided”</div><h3>Decisions &amp; support needed</h3></div><div className="grow" />{canAsk && <button className="btn g" onClick={() => s.openModal(<ApprovalRequestForm />)}>＋ Ask for a decision</button>}</div>
        <div className="trow" style={{ gridTemplateColumns: 'minmax(0,1.4fr) minmax(0,1fr)' }}>
          <div className="panel">{pending.map((a, i) => (
            <div key={a.id} className="sup" style={{ animation: `up .4s ${i * 40}ms backwards` }}>
              <span className="itile" style={c(a.decisionType === 'expenditure' || a.decisionType === 'budget' ? '#e2b35a' : '#8f7cf7')}><PathIcon d={a.decisionType === 'expenditure' || a.decisionType === 'budget' ? 'M4 7h16v10H4zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z' : 'M5 4h14v16H5zM9 9h6M9 13h6'} /></span>
              <div style={{ flex: 1, minWidth: 0 }}><div className="iv">{a.title}</div>
                {a.relatedType === 'opportunity' && data.opportunities.some(o=>o.id===a.relatedId && o.companyId===a.companyId) && <button className="jump" onClick={()=>s.open(a.companyId,'command',a.relatedId)}>View linked bid</button>}
                {a.supportingInfo && <p className="support">{a.supportingInfo}</p>}
                {a.dueOn && <strong>Due {fd(a.dueOn)}</strong>}<div className="mut" style={{ fontSize: 10.8 }}>{s.companyOf(a.companyId).mark} · {a.requesterLabel || s.person(a.requesterUserId)?.name || 'Requested'} · raised {fd(a.raisedOn)}</div></div>
              {a.requesterUserId !== s.session.user.id && s.can('approval.decide', a.companyId) && <><button className="btn sm" onClick={() => s.openModal(<DecisionForm approval={a} decision="approved" />)}>Approve</button><button className="btn sm g" onClick={() => s.openModal(<DecisionForm approval={a} decision="returned" />)}>Return</button><button className="btn sm g" onClick={() => s.openModal(<DecisionForm approval={a} decision="rejected" />)}>Reject</button></>}
            </div>))}{!pending.length && <p className="mut">Nothing waiting.</p>}</div>
          <div className="panel"><div className="eyebrow" style={{ marginBottom: 10 }}>Next closing dates</div>
            {B.filter((o) => isOpen(o) && preparing(o) && o.deadlineOn && daysTo(o.deadlineOn) >= 0).sort((a, b) => a.deadlineOn!.localeCompare(b.deadlineOn!)).slice(0, 5).map((o) => <div className="lr" key={o.id} style={{ padding: '6px 0' }}><span className="mono" style={{ minWidth: 52, color: daysTo(o.deadlineOn!) <= 7 ? '#f1898c' : 'var(--ivory)' }}>{daysTo(o.deadlineOn!)}d</span><span>{o.entityName} · {o.title}</span></div>)}
            <p className="mut" style={{ fontSize: 11.5, lineHeight: 1.5, marginTop: 8 }}>Facilitation can be scheduled against these dates, so funds arrive before documents are due.</p>
            {decided.length > 0 && <><div className="eyebrow" style={{ margin: '14px 0 6px' }}>Decided</div>{decided.map((a) => <div key={a.id} className="mut" style={{ fontSize: 11.5, padding: '3px 0' }}><span style={{ color: a.status === 'approved' ? '#6fe0ab' : '#f1898c' }}>{a.status[0].toUpperCase() + a.status.slice(1)}</span> · {a.title}{a.decisionComment && ` — ${a.decisionComment}`}</div>)}</>}
          </div>
        </div>
      </div>

      {(flags.length > 0 || gapTasks.length > 0) && <div className="sect">
        <div className="sech"><span className="secn" style={{ background: '#2b2418', color: '#e2b35a' }}>!</span><div><div className="eyebrow">Found while loading the reports</div><h3>Data to confirm</h3></div><div className="grow" /><span className="mut" style={{ fontSize: 11 }}>{flags.length + gapTasks.length} points</span></div>
        <div className="panel dql">
          {[...new Set(flags.map((f) => f.entityId))].map((id) => { const o = data.opportunities.find((x) => x.id === id); if (!o) return null; return <div key={id} className="cl" onClick={() => s.open(s.company ? s.company.id : o.companyId, 'command', o.id)}><span className="mono mut">{s.companyOf(o.companyId).mark}</span><span><b>{o.entityName} · {o.title}</b>{flags.filter((f) => f.entityId === id).map((f) => <span key={f.id} className="mut" style={{ display: 'block', marginTop: 3 }}>· {f.note}</span>)}</span></div>; })}
          {gapTasks.map((t) => <div key={t.id} className="cl" onClick={() => s.openModal(<TaskForm task={t} />)}><span className="mono mut">{s.companyOf(t.companyId).mark}</span><span><b>{t.title}</b><br /><span className="mut">{t.gapNote}</span></span></div>)}
        </div>
      </div>}
    </div>
  );
}
