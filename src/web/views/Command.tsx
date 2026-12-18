import type React from 'react';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { api, type Opportunity, type Requirement } from '../api';
import { Actions, Avatar, Dpill, F, Flag, Gauge, Icon, Modal, PathIcon, PersonChip, RiskBar, Sx, Ticks, TicksMulti, Unverified, c } from '../components/ui';
import { TOWN, UgandaMap, useRelief, type Pin } from '../components/UgandaMap';
import { BidForm, DecisionForm, TaskForm, useStageMove } from '../forms';
import { HC, HL, PSTEPS, RANK, accountability, ago, checklist, clocks, daysTo, fd, fm, health, inScope, isOpen, issues, moneyList, numbers, passed, preparing, processIndex, riskLabel, riskOf, today, type Issue, type Level } from '../lib/derive';
import { applyBp, formatFull } from '../../shared/money';
import { FUNDING, METHODS, PROCUREMENT_TYPES, REQUIREMENT_LABEL, REQUIREMENT_STATUSES, TRANSITIONS, TYPE_SHORT, isOutstanding, stageOf, workingDaysSince, type StageId } from '../../shared/rules';
import { useStore } from '../store';

const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const CLOCK_ICON: Record<string, string> = { close: 'M12 7v5l3 2M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z', per: 'M4 12h12M12 8l4 4-4 4M20 5v14', pre: 'M7 8h10M7 12h6M4 4h16v12H9l-5 4z', eval: 'M6 3h12M6 21h12M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9' };
const REQ_COLOR: Record<string, string> = { verified: '#3ecf8e', not_required: 'rgba(255,255,255,.16)', uploaded: '#7fb0ff', under_review: '#7fb0ff', required: '#e2b35a', missing: '#e5484d', rejected: '#e5484d', expired: '#e5484d' };

function useOpenIssue() {
  const s = useStore();
  return (i: Issue) => {
    if (i.kind === 'opportunity') s.open(s.company ? s.company.id : i.companyId, 'command', i.id);
    else if (i.kind === 'task') { const t = s.data.tasks.find((x) => x.id === i.id); if (t) s.openModal(<TaskForm task={t} />); }
    else s.open(s.company ? s.company.id : 'group', 'brief');
  };
}

// ───────────── left column ─────────────
export function Side() {
  const s = useStore(), { data, scope } = s;
  const [openSec, setOpenSec] = useState({ a: true, b: true });
  if (scope.group) {
    return (
      <section className="side" id="side" aria-label="Portfolio">
        <div className="sh"><span className="hic"><Icon name="gauge" /></span><h2>Portfolio</h2></div>
        <div className="sec" onClick={() => setOpenSec({ ...openSec, a: !openSec.a })}><span className="n">{s.session.companies.length}</span>Companies<span className="chev">{openSec.a ? '▴' : '▾'}</span></div>
        {openSec.a && s.session.companies.map((co, i) => {
          const sc = { group: false, companyIds: new Set([co.id]) }, n = numbers(data, sc), acc = accountability(data, sc), iss = issues(data, sc, s.session.companies);
          return (
            <div key={co.id} className="item" style={{ animationDelay: `${i * 50}ms` }} onClick={() => s.open(co.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && s.open(co.id)}>
              <div className="t"><span className="num" style={{ background: co.accent, color: '#111' }}>{co.mark}</span>{co.name}</div>
              <div className="row"><Flag color={co.accent}>{co.descriptor}</Flag><span className="r"><span className="st" style={c(iss.length ? HC.warn : HC.ok)}><b>{n.open.length}</b> open bids</span></span></div>
              <div className="row">{iss.length ? <span className="rchip">{iss.length} issue{iss.length === 1 ? '' : 's'}</span> : <span className="rchip n">No issues</span>}<span>◎ {moneyList(n.pipeline.totals, true)}</span><span className="r"><span className="mut">{acc.open.length} matters</span></span></div>
              {co.relationship === 'unverified' && <div className="row"><span className="mut" style={{ fontSize: 10.5 }}>Ownership not yet verified</span></div>}
            </div>);
        })}
        <div className="sec" onClick={() => setOpenSec({ ...openSec, b: !openSec.b })}><span className="n">{data.projects.length}</span>Ideas &amp; proposals<span className="chev">{openSec.b ? '▴' : '▾'}</span></div>
        {openSec.b && data.projects.map((p, i) => { const order = ['idea', 'scoping', 'building', 'pilot', 'live'], k = order.indexOf(p.stage);
          return (
            <div key={p.id} className="item" style={{ animationDelay: `${200 + i * 40}ms`, cursor: 'default' }}>
              <div className="t"><span className="num">{i + 1}</span>{p.title}</div>
              <div className="row"><PersonChip id={p.leadUserId} /><span className="r"><span className="st" style={c(k === 4 ? HC.ok : k >= 2 ? '#7fb0ff' : HC.warn)}><b>{p.stage[0].toUpperCase() + p.stage.slice(1)}</b></span></span></div>
              <div className="proj">{order.map((_, j) => <span key={j} style={j <= k ? { background: k === 4 ? HC.ok : '#7fb0ff' } : undefined} />)}</div>
              <div className="row" style={{ marginTop: 6 }}>Next: {p.nextStep}</div>
            </div>); })}
      </section>
    );
  }
  const bids = data.opportunities.filter((o) => inScope(scope, o) && isOpen(o)).sort((a, b) => RANK[health(b)] - RANK[health(a)] || (a.deadlineOn ?? '9').localeCompare(b.deadlineOn ?? '9'));
  const matters = data.tasks.filter((t) => inScope(scope, t) && t.status !== 'closed').sort((a, b) => (b.priority === 'critical' ? 1 : 0) - (a.priority === 'critical' ? 1 : 0));
  return (
    <section className="side" id="side" aria-label="Open bids and matters">
      <div className="sh"><span className="hic"><Icon name="gauge" /></span><h2>Open work</h2>{s.can('opportunity.create', s.company!.id) && <button className="ib" title="New opportunity" aria-label="New opportunity" onClick={() => s.openModal(<BidForm />)}>＋</button>}</div>
      <div className="sec" onClick={() => setOpenSec({ ...openSec, a: !openSec.a })}><span className="n">{bids.length}</span>Open bids<span className="chev">{openSec.a ? '▴' : '▾'}</span></div>
      {openSec.a && bids.map((o, i) => <BidItem key={o.id} o={o} i={i + 1} />)}
      {openSec.a && !bids.length && <p className="mut" style={{ padding: '4px 16px 10px' }}>No open bids.</p>}
      <div className="sec" onClick={() => setOpenSec({ ...openSec, b: !openSec.b })}><span className="n">{matters.length}</span>Open matters<span className="chev">{openSec.b ? '▴' : '▾'}</span></div>
      {openSec.b && matters.map((t, i) => (
        <div key={t.id} className="item" style={{ animationDelay: `${i * 35}ms` }} onClick={() => s.openModal(<TaskForm task={t} />)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && s.openModal(<TaskForm task={t} />)}>
          <div className="t"><span className="num">{i + 1}</span>{t.title}</div>
          <div className="row"><span className="mut">{t.category} · {t.counterpart}</span><span className="r">{t.priority === 'critical' && <span className="rchip">Critical</span>}</span></div>
        </div>))}
    </section>
  );
}

function BidItem({ o, i }: { o: Opportunity; i: number }) {
  const s = useStore(), h = health(o), ck = checklist(s.data, o), d = o.deadlineOn ? daysTo(o.deadlineOn) : null, co = s.companyOf(o.companyId);
  return (
    <div className={`item ${s.selected === o.id ? 'sel' : ''}`} style={{ animationDelay: `${i * 35}ms` }} onClick={() => s.select(o.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && s.select(o.id)}>
      <div className="t"><span className="num">{i}</span>{o.title}</div>
      <div className="row"><Flag color={co.accent}>{o.entityName}</Flag><span className="r"><span className="st" style={c(!ck.reported ? '#8b8d92' : ck.outstanding ? HC.warn : HC.ok)}>{!ck.needed.length ? 'no checklist' : !ck.reported ? 'checklist not started' : <><b>{ck.done}</b>/ {ck.needed.length} docs</>}</span></span></div>
      <div className="row">
        {h !== 'ok' ? <span className={`rchip ${h === 'warn' ? 'w' : ''}`}>{d === null ? 'no deadline' : d < 0 ? (passed(o) ? 'status unknown' : `${-d}d with entity`) : `${d}d left`}</span> : <span className="rchip n">{stageOf(o.stageId).name}</span>}
        <span>▦ {fd(o.deadlineOn)}</span><span className="mut">{TYPE_SHORT[o.procurementType]}</span>
      </div>
    </div>
  );
}

// ───────────── right column ─────────────
export function RightCol() {
  const s = useStore(), { data, scope } = s, openIssue = useOpenIssue();
  const n = numbers(data, scope), IS = issues(data, scope, s.session.companies);
  const pending = data.approvals.filter((a) => inScope(scope, a) && ['submitted', 'under_review'].includes(a.status)).sort((a, b) => (a.raisedOn ?? '').localeCompare(b.raisedOn ?? ''));
  const latest = scope.group ? null : data.updates.filter((u) => inScope(scope, u))[0];
  const feed = data.activity.filter((e) => inScope(scope, e)).slice(0, 8);
  const nx = n.next, nh = nx ? health(nx) : 'ok';
  return (
    <aside className="rcol" id="rcol" aria-label="Deadlines, decisions and activity">
      {nx && <div className={`next ${nh !== 'ok' ? nh : ''}`} onClick={() => s.open(scope.group ? nx.companyId : s.company!.id, 'command', nx.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && s.open(scope.group ? nx.companyId : s.company!.id, 'command', nx.id)}>
        <small>Next deadline</small>
        <div className="d"><b>{+nx.deadlineOn!.slice(8)}</b><span>{MN[+nx.deadlineOn!.slice(5, 7) - 1]} {nx.deadlineOn!.slice(0, 4)}<br /><span style={{ fontWeight: 500, opacity: 0.85 }}>{nx.title}</span></span></div>
        <small style={{ display: 'block', marginTop: 8 }}>{s.companyOf(nx.companyId).mark} · {nx.entityName} · {daysTo(nx.deadlineOn!)} days left</small>
      </div>}
      <div className="rs" style={{ animationDelay: '.05s' }}>
        <h4>Needs a decision <span className="pchip">{pending.length}</span></h4>
        {pending.map((a) => (
          <div key={a.id} className="risk" style={{ cursor: 'default' }}>
            <b><span className="bar3" style={c(HC.warn, { marginTop: 3 })} />{a.title}</b>
            <span>{s.companyOf(a.companyId).mark} · raised {fd(a.raisedOn)}</span>
            {s.can('approval.decide', a.companyId) && <div style={{ display: 'flex', gap: 6, margin: '6px 0 0 15px', flexWrap: 'wrap' }}>
              <button className="btn sm" onClick={() => s.openModal(<DecisionForm approval={a} decision="approved" />)}>Approve</button>
              <button className="btn sm g" onClick={() => s.openModal(<DecisionForm approval={a} decision="returned" />)}>Return</button>
              <button className="btn sm g" onClick={() => s.openModal(<DecisionForm approval={a} decision="rejected" />)}>Reject</button>
            </div>}
          </div>))}
        {!pending.length && <span className="mut">Nothing waiting.</span>}
      </div>
      <div className="rs" style={{ animationDelay: '.15s' }}>
        <h4>Issues <span className="pchip">{IS.length}</span></h4>
        {IS.slice(0, 5).map((i, k) => <div key={k} className="risk" onClick={() => openIssue(i)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && openIssue(i)}><b><span className="bar3" style={c(HC[i.level], { marginTop: 3 })} />{i.title}</b><span>{s.companyOf(i.companyId).name}</span></div>)}
        {!IS.length && <span className="mut">No open issues.</span>}
      </div>
      {!scope.group && <>
        <div className="rs" style={{ animationDelay: '.2s' }}>
          <h4>Latest report <button className="runb" onClick={() => s.go('updates')}>All</button></h4>
          {latest ? <><b className="iv" style={{ fontWeight: 500 }}>{latest.periodLabel}</b><span className="mut" style={{ fontSize: 11 }}> · {latest.authorLabel}, {fd(latest.periodEnd)}</span><p style={{ fontSize: 12, marginTop: 5 }}>{latest.progress}</p><p style={{ fontSize: 12, marginTop: 4, color: '#e8c27d' }}>{latest.issues}</p></> : <span className="mut">No report on file.</span>}
        </div>
        <div className="rs" style={{ animationDelay: '.25s' }}>
          <h4>Recommendations</h4>
          {IS.slice(0, 3).map((i, k) => <button key={k} className="rec" onClick={() => openIssue(i)}>→ {i.recommend}</button>)}
          {!IS.length && <span className="mut">Nothing urgent.</span>}
        </div>
      </>}
      <div className="rs" style={{ border: 0, animationDelay: '.3s' }}>
        <h4>Activity <SyncBadge small /></h4>
        <div className="feed">{feed.map((e) => <div key={e.id} className="fe" style={c(s.companyOf(e.companyId).accent)}><b>{e.actorLabel}</b> {e.summary}<small>{s.companyOf(e.companyId).mark} · {ago(e.at)}{e.origin === 'import' ? ' · from the reports' : e.origin === 'automation' ? ' · automatic' : ''}</small></div>)}</div>
        {!feed.length && <span className="mut">No activity recorded yet.</span>}
      </div>
    </aside>
  );
}

/** The real state of the connection to the server: never a decorative "Live" label. */
export function SyncBadge({ small }: { small?: boolean }) {
  const { sync } = useStore(), [, tick] = useState(0);
  useEffect(() => { const t = window.setInterval(() => tick((x) => x + 1), 5000); return () => window.clearInterval(t); }, []);
  const secs = sync.at ? Math.round((Date.now() - sync.at) / 1000) : null;
  const label = sync.status === 'offline' ? `Offline${secs !== null ? ` · last synced ${secs < 90 ? secs + 's' : Math.round(secs / 60) + 'm'} ago` : ''}` : sync.status === 'syncing' && secs === null ? 'Loading…' : `Synced ${secs !== null && secs > 20 ? (secs < 90 ? secs + 's ago' : Math.round(secs / 60) + 'm ago') : 'just now'}`;
  return <span className={`live ${sync.status === 'offline' ? 'off' : ''}`} style={small ? { fontSize: 10.5 } : undefined} title={sync.status === 'offline' ? sync.error : 'Records are checked against the server every 15 seconds'} role="status">{label}</span>;
}

// ───────────── hero: ticker, greeting, accountability arc, clocks ─────────────
function Orb({ accent }: { accent: string }) {
  return (
    <svg className="orb" viewBox="-100 -100 200 200" aria-hidden="true">
      <defs>
        <linearGradient id="og0" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#9ff3e4" /><stop offset=".5" stopColor="#4fd1c5" /><stop offset="1" stopColor="#7b5cff" /></linearGradient>
        <linearGradient id="og1" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" stopOpacity=".95" /><stop offset=".5" stopColor={accent} /><stop offset="1" stopColor="#3b1f7a" /></linearGradient>
        <radialGradient id="osh" cx=".35" cy=".3" r=".75"><stop offset="0" stopColor="#fff" stopOpacity=".35" /><stop offset=".6" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".45" /></radialGradient>
        <clipPath id="oc"><circle r="82" /></clipPath>
      </defs>
      <g transform="rotate(-24)"><g clipPath="url(#oc)">{Array.from({ length: 10 }, (_, i) => <ellipse key={i} cx="0" cy="0" rx={8+i*8} ry="80" fill="none" stroke={`url(#og${i % 2})`} strokeWidth={i % 3 ? 7 : 11} strokeOpacity=".9"></ellipse>)}</g></g>
      <circle r="82" fill="url(#osh)" />
    </svg>
  );
}

function ArcGauge({ pct, big, sub }: { pct: number; big: string; sub: string }) {
  const W = 260, H = 158, cx = 130, cy = 128, r = 100, a0 = 150, a1 = 390, rad = (a: number) => (a * Math.PI) / 180;
  const arc = `M${(cx + r * Math.cos(rad(a0))).toFixed(1)} ${(cy + r * Math.sin(rad(a0))).toFixed(1)}A${r} ${r} 0 1 1 ${(cx + r * Math.cos(rad(a1))).toFixed(1)} ${(cy + r * Math.sin(rad(a1))).toFixed(1)}`;
  const L = (Math.PI * r * (a1 - a0)) / 180, p = Math.max(0.005, Math.min(1, pct)), end = a0 + (a1 - a0) * Math.min(1, pct);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${big}: ${sub}`}>
      <defs><linearGradient id="ag" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#f06fb0" /><stop offset=".45" stopColor="#8f7cf7" /><stop offset="1" stopColor="#3ecf8e" /></linearGradient></defs>
      {Array.from({ length: 49 }, (_, i) => { const a = rad(a0 + ((a1 - a0) * i) / 48), r1 = r + 14, r2 = r + (i % 6 ? 17 : 21); return <line key={i} x1={cx + r1 * Math.cos(a)} y1={cy + r1 * Math.sin(a)} x2={cx + r2 * Math.cos(a)} y2={cy + r2 * Math.sin(a)} stroke={`rgba(255,255,255,${i % 6 ? 0.14 : 0.3})`} strokeWidth="1" />; })}
      <path d={arc} fill="none" stroke="rgba(255,255,255,.07)" strokeWidth="12" strokeLinecap="round" />
      <path className="arcp" d={arc} fill="none" stroke="url(#ag)" strokeWidth="12" strokeLinecap="round" style={{ '--L': L.toFixed(1), '--o': (L * (1 - p)).toFixed(1) } as CSSProperties} />
      <circle cx={cx + r * Math.cos(rad(end))} cy={cy + r * Math.sin(rad(end))} r="5" fill="#fff" style={{ opacity: 0, animation: 'fadeS .4s 1.6s forwards' }} />
      <text x={cx} y={cy - 14} textAnchor="middle" fill="#f5f5f3" fontSize="36" fontWeight="300" fontFamily="Inter">{big}</text><text x={cx} y={cy + 6} textAnchor="middle" fill="#8b8d92" fontSize="10.5" fontFamily="Inter">{sub}</text>
    </svg>
  );
}

function Hero() {
  const s = useStore(), { data, scope } = s, n = numbers(data, scope), acc = accountability(data, scope), IS = issues(data, scope, s.session.companies);
  const pending = data.approvals.filter((a) => inScope(scope, a) && ['submitted', 'under_review'].includes(a.status)).length, crit = IS.filter((i) => i.level === 'crit').length;
  const slides: [string, [string | number, string][]][] = [
    ['Tender desk', [[n.open.length, 'Open bids'], [n.due14, 'Close ≤ 14d'], [n.withEntity, 'With entity'], [n.statusUnknown, 'Status unknown']]],
    ['Follow-through', [[acc.open.length, 'Open matters'], [acc.open.length - acc.owned, 'No owner'], [acc.stale, 'Stale'], [acc.critical, 'Critical']]],
    ['Decisions', [[pending, 'Waiting'], [IS.length, 'Issues'], [crit, 'Critical'], [n.winRate === null ? '—' : Math.round(n.winRate * 100) + '%', 'Win rate']]],
  ];
  const [slide, setSlide] = useState(0);
  const req = data.requests.find((r) => inScope(scope, r) && !r.answeredAt);
  const line = `${n.open.length} open bids · ${pending} decision${pending === 1 ? '' : 's'} waiting · ${crit} critical${n.next ? ` · next close ${n.next.entityName} in ${daysTo(n.next.deadlineOn!)}d` : ''}${req ? ` · ${fd(req.requestedAt)} request open ${-daysTo(req.requestedAt.slice(0, 10))}d` : ''}`;
  
  const h = new Date().getHours(), cur = slides[slide % slides.length];
  const waiting = useMemo(() => { const E: Record<string, number[]> = {}; data.opportunities.filter((o) => inScope(scope, o) && (o.stageId === 'sub' || o.stageId === 'eval') && o.deadlineOn).forEach((o) => (E[o.entityName] ??= []).push(workingDaysSince(o.deadlineOn!, today()))); return Object.entries(E).map(([e, w]) => [e, Math.max(...w), w.length] as const).sort((a, b) => b[1] - a[1]).slice(0, 6); }, [data, scope]);
  const CL = data.opportunities.filter((o) => inScope(scope, o)).flatMap((o) => clocks(o).filter((k) => k.key !== 'close' || k.level !== 'ok').map((k) => ({ ...k, o }))).sort((a, b) => RANK[b.level] - RANK[a.level]).slice(0, 4);
  return (
    <div id="hero" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>

      <div className="herorow">
        <div className="hero">
          <div className="dots">{slides.map((x, i) => <button key={i} className={i === slide % slides.length ? 'on' : ''} title={x[0]} aria-label={x[0]} onClick={() => setSlide(i)} />)}</div>
          <Orb accent={s.company?.accent ?? '#EA6868'} />
          <div className="hi">
            <div className="eyebrow" style={{ color: 'rgba(255,255,255,.7)' }}>{scope.group ? `${s.session.organization.name || 'Group'} · portfolio` : s.company!.name}</div>
            <h2 style={{ marginTop: 8 }}>{h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}, {s.session.user.shortName || s.session.user.name}</h2>
            <div className="term mono" aria-label={line}>{line}</div>
            <div className="slide" key={slide}><div className="sl">{cur[0]}</div><div className="pills">{cur[1].map((p) => <div className="pl" key={p[1]}><b>{p[0]}</b>{p[1]}</div>)}</div></div>
          </div>
        </div>
        <div className="panel arcc" style={{ animationDelay: '.08s' }}>
          <div className="ph" style={{ marginBottom: 0 }}><div><div className="eyebrow">Open operational matters</div><h3 style={{ marginTop: 6 }}>Accountability coverage</h3></div></div>
          {acc.open.length ? <ArcGauge pct={acc.coverage} big={`${Math.round(acc.coverage * 100)}%`} sub={`${acc.full} of ${acc.open.length} have an owner, a date and a fresh update`} /> : <ArcGauge pct={0} big="—" sub="No open matters recorded" />}
          <div className="ax"><span>No owner<b>{acc.open.length - acc.owned}</b></span><span style={{ textAlign: 'center' }}>No date<b>{acc.open.length - acc.dated}</b></span><span style={{ textAlign: 'right' }}>Stale &gt; 7 days<b>{acc.stale}</b></span></div>
        </div>
        <div className="panel" style={{ animationDelay: '.14s' }}>
          {scope.group ? <>
            <div className="ph" style={{ marginBottom: 6 }}><div><div className="eyebrow">Working days since closing</div><h3 style={{ marginTop: 6 }}>Waiting on clients</h3></div></div>
            <div className="pbars">{waiting.map(([e, w, k], i) => { const mx = Math.max(30, ...waiting.map((x) => x[1])); return <div className="pb" key={e} style={{ gridTemplateColumns: '70px 1fr 52px' }}><span className="lab">{e}{k > 1 ? ` ×${k}` : ''}</span><div className="tr" style={{ height: 10 }}><i style={{ left: 0, width: `${(100 * w) / mx}%`, background: w > 30 ? '#e5484d' : w > 20 ? '#e2b35a' : '#3ecf8e', transformOrigin: 'left', animationDelay: `${i * 90}ms` }} /></div><span className="val" style={{ color: w > 30 ? '#f1898c' : w > 20 ? '#ecc77f' : '#6fe0ab' }}>{w} wd</span></div>; })}</div>
            {!waiting.length && <p className="mut" style={{ fontSize: 12, padding: '20px 0' }}>No bids are with an entity.</p>}
            <div className="rlab" style={{ marginTop: 12 }}><span>Evaluation usually 20 wd</span><span>Ask the PDU past 30</span></div>
          </> : <>
            <div className="ph" style={{ marginBottom: 2 }}><div><div className="eyebrow">PPDA timelines</div><h3 style={{ marginTop: 6 }}>Statutory clocks</h3></div><span className="pchip" style={{ marginLeft: 'auto' }}>{CL.length}</span></div>
            {CL.map((k, i) => <div key={i} className="clk cl" style={{ cursor: 'pointer' }} onClick={() => s.select(k.o.id)}><span className="itile" style={c(HC[k.level])}><PathIcon d={CLOCK_ICON[k.key] ?? CLOCK_ICON.close} /></span><div style={{ minWidth: 0 }}><div className="iv" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{k.title}</div><div className="mut" style={{ fontSize: 10.8, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{k.o.title}</div></div><Dpill level={k.level}>{k.value}</Dpill></div>)}
            {!CL.length && <p className="mut" style={{ fontSize: 12, padding: '20px 0' }}>No statutory clocks running.</p>}
          </>}
        </div>
      </div>
    </div>
  );
}

// ───────────── bid detail ─────────────
function RequirementForm({ req, canVerify }: { req: Requirement; canVerify: boolean }) {
  const s = useStore(), [busy, setBusy] = useState(false);
  const options = REQUIREMENT_STATUSES.filter((x) => canVerify || (x !== 'verified' && x !== 'rejected'));
  return <Modal title={req.name} sub={`${req.category === 'company' ? 'Company document' : 'Tender document'} · currently ${REQUIREMENT_LABEL[req.status].toLowerCase()}`}>
    <form onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget); setBusy(true); const ok = await s.run(() => api.patch(`/opportunities/requirements/${req.id}`, { status: f.get('status'), note: f.get('note') }), 'Checklist updated'); setBusy(false); if (ok) s.closeModal(); }}>
      <F label="Status"><select name="status" defaultValue={req.status}>{options.map((x) => <option key={x} value={x}>{REQUIREMENT_LABEL[x]}</option>)}</select></F>
      <F label="Note"><input name="note" defaultValue={req.note} placeholder="e.g. requested from the bank on 12 Nov" /></F>
      {!canVerify && <p className="mut" style={{ fontSize: 11 }}>Only Procurement can mark a document verified or rejected.</p>}
      <p className="mut" style={{ fontSize: 11 }}>File upload arrives with the document vault (Phase 3). Until then “Uploaded” records that the file exists outside this system.</p>
      <Actions><button type="button" className="btn g" onClick={s.closeModal}>Cancel</button><button className="btn" disabled={busy}>Save</button></Actions>
    </form></Modal>;
}

function BidDetail({ o }: { o: Opportunity }) {
  const s = useStore(), move = useStageMove(), { data } = s, co = s.companyOf(o.companyId), h = health(o), ck = checklist(data, o), r = riskOf(data, o), CL = clocks(o), k = processIndex(o), lost = o.stageId === 'lost';
  const d = o.deadlineOn ? daysTo(o.deadlineOn) : null, flags = data.flags.filter((f) => f.entityType === 'opportunity' && f.entityId === o.id);
  const canEdit = s.can('opportunity.edit', o.companyId), canMove = s.can('opportunity.move', o.companyId), canVerify = s.can('requirement.verify', o.companyId);
  const next = TRANSITIONS[o.stageId as StageId] ?? [];
  const group = (cat: 'company' | 'tender') => ck.all.filter((x) => x.category === cat);
  const tile = (x: Requirement) => (
    <div key={x.id} className={`dtile ${canEdit ? 'click' : ''}`} style={c(REQ_COLOR[x.status])} title={x.note || x.name} onClick={canEdit ? () => s.openModal(<RequirementForm req={x} canVerify={canVerify} />) : undefined} role={canEdit ? 'button' : undefined} tabIndex={canEdit ? 0 : undefined} onKeyDown={canEdit ? (e) => e.key === 'Enter' && s.openModal(<RequirementForm req={x} canVerify={canVerify} />) : undefined}>
      <span className="ic2">{x.status === 'verified' ? '✓' : x.status === 'not_required' ? '–' : isOutstanding(x.status) && x.status !== 'required' && x.status !== 'uploaded' && x.status !== 'under_review' ? '✕' : '!'}</span><b>{x.name}</b><small>{REQUIREMENT_LABEL[x.status]}</small>
    </div>);
  return (
    <>
      <div className="ph"><button className="runb" aria-label="Back to overview" onClick={() => s.select(null)}>‹</button><span className="mut">Bid · {co.mark} · {o.code}</span><h3>{o.title}</h3><Unverified status={o.dataStatus} /></div>
      <div className="obj" style={{ marginBottom: 12 }}>
        {o.source && <p className="support">{o.source} {o.publishedOn && fd(o.publishedOn)} {o.sourceUrl?.startsWith('https://') && <a className="jump" target="_blank" rel="noreferrer" href={o.sourceUrl}>Original notice</a>}</p>}
        <div className="dgrid">
          <div><small>Procuring entity</small><div>{o.entityName}</div></div>
          <div><small>Reference</small><div>{o.procurementRef ? `# ${o.procurementRef}` : <span className="mut">Not recorded</span>}</div></div>
          <div><small>Location</small><div><Flag color={co.accent}>{o.location || '—'}</Flag></div></div>
          <div><small>Closing window</small><div>{o.deadlineOn ? <>▦ {fd(o.deadlineOn)} · {d! >= 0 ? `${d} days left` : `${-d!} days ago`}</> : <span className="mut">Not recorded</span>}</div></div>
          <div><small>Estimated value</small><div>{o.estimatedValueMinor === null ? <span className="mut">Not recorded</span> : <>{formatFull(o.estimatedValueMinor, o.currency)} <span className="mut">· weighted {fm(applyBp(o.estimatedValueMinor, stageOf(o.stageId).weightBp), o.currency)}</span></>}</div></div>
          <div><small>Status</small><div style={{ display: 'flex', gap: 6 }}><span className="status" style={{ color: stageOf(o.stageId).color }}>● {stageOf(o.stageId).name}</span>{isOpen(o) && <span className="status" style={{ color: HC[h] }}>{HL[h]}</span>}</div></div>
        </div>
        {o.notes && <p style={{ marginTop: 10, fontSize: 12, borderLeft: `2px solid ${HC[h === 'ok' ? 'warn' : h]}`, paddingLeft: 9, color: '#d4d4d2' }}>{o.notes}</p>}
        {o.outcomeReason && <p style={{ marginTop: 8, fontSize: 12, borderLeft: '2px solid var(--crit)', paddingLeft: 9, color: '#d4d4d2' }}>{o.outcome}: {o.outcomeReason}</p>}
        {flags.length > 0 && <div style={{ marginTop: 10 }}><div className="eyebrow" style={{ color: '#e2b35a', marginBottom: 4 }}>Data to confirm</div>{flags.map((f) => <div key={f.id} className="mut" style={{ fontSize: 12, padding: '2px 0' }}>· {f.note}</div>)}</div>}
      </div>

      <div className="obj" style={{ marginBottom: 12 }}>
        <div className="ph" style={{ marginBottom: 6 }}><h3 style={{ fontSize: 12.5 }}>PPDA process</h3><span className="mut" style={{ fontSize: 11 }}>{(METHODS[o.method] ?? METHODS.UNK)[0]} · {FUNDING[o.funding] ?? o.funding} · {PROCUREMENT_TYPES[o.procurementType as keyof typeof PROCUREMENT_TYPES]}</span></div>
        <div className="sub" style={c(co.accent)}>{PSTEPS.map((st, i) => { const done = i < k, x = lost && i === k, cur = i === k && !lost; const dt = st[0] === 'prebid' ? o.prebidOn : st[0] === 'open' ? o.deadlineOn : st[0] === 'notice' ? o.publishedOn : null;
          return <div key={st[0]} className={`ss ${done ? 'd' : ''} ${cur ? 'cur d half' : ''} ${x ? 'x' : ''}`} title={st[2]}><i /><b>{st[1]}</b><small>{dt ? fd(dt) : x ? (o.submitted === 0 ? 'not submitted' : 'lost') : cur ? 'now' : ''}</small></div>; })}</div>
        <div className="trow" style={{ gridTemplateColumns: r !== null ? 'minmax(0,1.2fr) minmax(0,1fr)' : '1fr', gap: 16, marginTop: 12 }}>
          <div>{CL.length ? CL.map((x) => <div className="clk" key={x.key}><span className="itile" style={c(HC[x.level])}><PathIcon d={CLOCK_ICON[x.key] ?? CLOCK_ICON.close} /></span><div><div className="iv">{x.title}</div><div className="mut" style={{ fontSize: 11 }}>{x.detail}</div></div><Dpill level={x.level}>{x.value}</Dpill></div>) : <p className="mut" style={{ fontSize: 11.5 }}>No statutory clocks running on this bid.</p>}</div>
          {r !== null && <div><div className="eyebrow" style={{ marginBottom: 10 }}>Bid risk</div><div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 10 }}><b style={{ font: '300 28px Inter', color: 'var(--ivory)' }}>{r}</b><span className="mut">/ 100 · {riskLabel(r)}</span></div><RiskBar r={r} /><div className="rlab"><span>Low</span><span>High</span></div>
            <p className="mut" style={{ fontSize: 10.8, marginTop: 8 }}>Weighs time to closing, the document checklist, a missing owner or value and, after closing, how long evaluation has run.</p></div>}
        </div>
      </div>

      {ck.all.length > 0 && <>
        <div className="ph" style={{ marginBottom: 8 }}><h3 style={{ fontSize: 12.5 }}>Bid readiness</h3><span className="mut" style={{ fontSize: 11 }}>{ck.reported ? 'Each document is set by a person. Stage changes never tick these.' : 'Checklist not started: nothing has been marked yet.'}</span></div>
        <div style={{ display: 'grid', gridTemplateColumns: '96px 1fr', gap: 14, alignItems: 'start' }}>
          <div style={{ textAlign: 'center' }}><Gauge pct={ck.needed.length ? ck.done / ck.needed.length : 0} color={!ck.outstanding ? HC.ok : ck.reported ? HC.warn : '#8b8d92'} value={ck.done} label={`of ${ck.needed.length}`} /></div>
          <div>
            <div className="mut" style={{ fontSize: 11, marginBottom: 5 }}>Company documents · {co.name}</div><div className="dt">{group('company').map(tile)}</div>
            <div className="mut" style={{ fontSize: 11, margin: '10px 0 5px' }}>Tender documents · {PROCUREMENT_TYPES[o.procurementType as keyof typeof PROCUREMENT_TYPES]}</div><div className="dt">{group('tender').map(tile)}</div>
          </div>
        </div>
      </>}
      <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap', alignItems: 'center' }}>
        <PersonChip id={o.ownerUserId} /><div className="grow" />
        {canMove && next.filter((t) => t !== 'lost' && t !== 'opp').map((t) => <button key={t} className="btn sm" onClick={() => void move(o, t)}>▶ Move to {stageOf(t).name}</button>)}
        {canMove && next.includes('lost') && <button className="btn sm g" onClick={() => void move(o, 'lost')}>Record as lost</button>}
        {canEdit && <button className="btn sm g" onClick={() => s.openModal(<BidForm opp={o} />)}>✎ Edit</button>}
        <button className="btn sm g" onClick={() => s.go('pipeline')}>Pipeline ↗</button>
      </div>
    </>
  );
}

// ───────────── overview cards and company comparison ─────────────
function Overview() {
  const s = useStore(), { data, scope } = s, n = numbers(data, scope), acc = accountability(data, scope), relief = useRelief(), nx = n.next;
  const toPipeline = () => (scope.group ? s.toast('Open a company to see its pipeline') : s.go('pipeline'));
  const p = nx ? TOWN[nx.location] ?? TOWN.Kampala : null, w = 230, hh = 150;
  return (
    <>
      <div className="ph"><h3>Activity overview</h3><span className="mut" style={{ fontSize: 11 }}>Every figure is worked out from stored records. Click a card to see them.</span></div>
      <div className="cards">
        <div className="kc" onClick={toPipeline} style={{ cursor: 'pointer' }}><div className="kt"><i>◎</i>Open bids</div><div className="kb" style={{ padding: 0, border: 0 }}><span className="big">{n.open.length}</span><div className="stats"><Sx value={n.withEntity} label="With the entity" color={HC.ok} /><Sx value={n.preparing} label="Preparing" color="#7d7f84" /></div></div>
          {scope.group ? <TicksMulti parts={s.session.companies.map((co) => [n.open.filter((o) => o.companyId === co.id).length, co.accent])} /> : <Ticks n={n.withEntity} of={n.open.length} color={HC.ok} />}</div>
        <div className="kc" style={{ animationDelay: '.08s' }}><div className="kt"><i>⚠</i>At risk</div><div className="kb" style={{ padding: 0, border: 0 }}><Gauge pct={n.atRisk.length / Math.max(1, n.open.length)} color={HC.crit} value={n.atRisk.length} label="Bids" /><div className="stats"><Sx value={n.statusUnknown} label="Status unknown" color={HC.warn} /><Sx value={n.due14} label="Close ≤ 14 days" color={HC.crit} /><Sx value={acc.critical} label="Critical matters" color="#7d7f84" /></div></div></div>
        <div className="kc" style={{ animationDelay: '.16s', cursor: 'pointer' }} onClick={() => s.go('brief')}><div className="kt"><i>↙</i>Follow-through</div><div className="kb" style={{ padding: 0, border: 0 }}><span className="big">{Math.round(acc.coverage * 100)}<small>%</small></span><div className="stats"><Sx value={acc.open.length} label="Open matters" color={HC.ok} /><Sx value={acc.open.length - acc.owned} label="No owner" color="#7d7f84" /></div></div><Ticks n={acc.coverage} of={1} color={acc.coverage >= 0.7 ? HC.ok : HC.warn} /></div>
        <div className="kc" style={{ animationDelay: '.24s' }}><div className="kt"><i>✓</i>Win rate</div><div className="kb" style={{ padding: 0, border: 0 }}><Gauge pct={n.winRate ?? 0} color={HC.ok} value={n.winRate === null ? '—' : Math.round(n.winRate * 100)} label="%" /><div className="stats"><Sx value={n.won.length} label="Won" color={HC.ok} /><Sx value={n.decided.length - n.won.length} label="Lost / not submitted" color="#7d7f84" /></div></div></div>
        {nx && p ? <div className="kc tile" style={{ animationDelay: '.32s' }} onClick={() => s.open(scope.group ? nx.companyId : s.company!.id, 'command', nx.id)}>
          <svg viewBox={`${p[0] - w / 2} ${p[1] - hh / 2} ${w} ${hh}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect x="-600" y="-400" width="2200" height="1500" fill="#0b0c0e" />{relief && <image href={relief} x="-420" y="-220" width="1840" height="1080" preserveAspectRatio="none" />}<circle cx={p[0]} cy={p[1]} r="6" fill="none" stroke={HC[health(nx)]} strokeWidth="2.5" /><circle className="halo" cx={p[0]} cy={p[1]} r="6" fill="none" stroke={HC[health(nx)]} strokeWidth="1.5" /><defs><linearGradient id="tileg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".85" /></linearGradient></defs><rect x={p[0] - w / 2} y={p[1]} width={w} height={hh / 2} fill="url(#tileg)" /></svg>
          <span className="chip">◈ Next deadline</span><div className="tl"><b>{nx.title} — {nx.location}</b><small><Flag color={s.companyOf(nx.companyId).accent}>{nx.entityName}</Flag><span>◷ {daysTo(nx.deadlineOn!)}d left</span></small></div>
        </div> : <div className="kc tile"><div className="tl"><b>No upcoming deadline</b></div></div>}
      </div>
      <div className="legend2" style={{ marginTop: 2 }}>
        <span>Open pipeline <b className="iv" style={{ fontWeight: 500 }}>{moneyList(n.pipeline.totals)}</b></span><span>Weighted <b className="iv" style={{ fontWeight: 500 }}>{moneyList(n.weighted.totals)}</b></span>
        {n.pipeline.unrecorded > 0 && <span style={{ color: '#e8c27d' }}>{n.pipeline.unrecorded} open bid{n.pipeline.unrecorded === 1 ? ' has' : 's have'} no value recorded, so these totals understate the pipeline</span>}
      </div>
    </>
  );
}

function Comparison() {
  const s = useStore(), { data, scope } = s;
  const rows = s.session.companies.filter((co) => scope.companyIds.has(co.id)).map((co) => { const sc = { group: false, companyIds: new Set([co.id]) }; return { co, n: numbers(data, sc), acc: accountability(data, sc) }; });
  const mx = Math.max(1, ...rows.map((r) => r.n.pipeline.totals.find((t) => t.currency === 'UGX')?.minor ?? 0));
  return (
    <div className="panel" id="cmp" style={{ animationDelay: '.15s' }}>
      <div className="ph"><h3>Companies side by side</h3><span className="mut" style={{ fontSize: 11 }}>Click a row to open that company’s dashboard</span></div>
      <div style={{ overflowX: 'auto' }}><table className="cmp"><thead><tr><th>Company</th><th>Open pipeline</th><th>Weighted</th><th>Open bids</th><th>Open matters</th><th>Fully owned</th><th>Health</th><th /></tr></thead><tbody>
        {rows.map(({ co, n, acc }, i) => { const cnt: Record<Level, number> = { ok: 0, warn: 0, crit: 0 }; n.open.forEach((o) => cnt[health(o)]++); const ugx = n.pipeline.totals.find((t) => t.currency === 'UGX')?.minor ?? 0;
          return (
            <tr key={co.id} className="cl" onClick={() => s.open(co.id)} style={{ animation: `up .4s ${i * 60}ms backwards` }}>
              <td><span className="flag iv" style={c(co.accent)}><i />{co.name}</span></td>
              <td style={{ minWidth: 150 }}><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><div className="pbar" style={{ flex: 1 }}><span style={{ width: `${(100 * ugx) / mx}%`, background: co.accent }} /></div><span className="iv">{moneyList(n.pipeline.totals, true)}</span></div></td>
              <td>{moneyList(n.weighted.totals, true)}</td><td>{n.open.length}{n.pipeline.unrecorded ? <span className="mut"> · {n.pipeline.unrecorded} no value</span> : ''}</td><td>{acc.open.length}</td>
              <td style={{ color: acc.coverage >= 0.7 ? HC.ok : HC.warn }}>{acc.open.length ? Math.round(acc.coverage * 100) + '%' : '—'}</td>
              <td><div style={{ display: 'flex', gap: 2, width: 90 }}>{(['ok', 'warn', 'crit'] as Level[]).flatMap((h) => Array(cnt[h]).fill(h)).map((h, j) => <span key={j} style={{ flex: 1, height: 12, borderRadius: 1.5, background: HC[h as Level] }} />)}{!n.open.length && <span className="mut">—</span>}</div></td>
              <td><button className="runb"><span className="pl">▶</span>Open</button></td>
            </tr>); })}
      </tbody></table></div>
    </div>
  );
}

// ───────────── the command view ─────────────
export function Command() {
  const s = useStore(), { data, scope } = s, openIssue = useOpenIssue();
  const sel = s.selected ? data.opportunities.find((o) => o.id === s.selected) ?? null : null;
  const IS = issues(data, scope, s.session.companies), [issueIdx, setIssueIdx] = useState(0), [issuesOpen, setIssuesOpen] = useState(true);
  const I = IS[Math.min(issueIdx, Math.max(0, IS.length - 1))];
  const pins = useMemo<Pin[]>(() => {
    const by: Record<string, Opportunity[]> = {};
    data.opportunities.filter((o) => inScope(scope, o) && isOpen(o)).forEach((o) => (by[o.location || 'Kampala'] ??= []).push(o));
    return Object.entries(by).map(([town, L]) => ({ town, count: L.length, level: L.reduce<Level>((a, o) => (RANK[health(o)] > RANK[a] ? health(o) : a), 'ok'), accents: [...new Set(L.map((o) => s.companyOf(o.companyId).accent))], selected: L.some((o) => o.id === s.selected), titles: L.map((o) => ({ title: o.title, mark: s.companyOf(o.companyId).mark, level: health(o) })) }));
  }, [data, scope, s.selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const onPin = (town: string) => { const L = data.opportunities.filter((o) => inScope(scope, o) && isOpen(o) && (o.location || 'Kampala') === town); if (!L.length) return; const i = L.findIndex((o) => o.id === s.selected), nxt = L[(i + 1) % L.length]; s.open(scope.group ? nxt.companyId : s.company!.id, 'command', nxt.id); };
  return (
    <>
      <Hero />
      <UgandaMap pins={pins} focus={sel?.location ?? null} coord={sel ? `${sel.location} · ${sel.entityName}` : '0.3476°N, 32.5825°E · Kampala'} onPin={onPin} onFit={() => s.select(null)}>
        {IS.length > 0 && <div className="ov gl issues">
          <div className="hd" onClick={() => setIssuesOpen(!issuesOpen)}><span style={{ color: 'var(--crit)' }}>⓵</span><b>Issues</b><span className="pchip">{IS.length}</span><span className="mut">{issuesOpen ? '▴' : '▾'}</span></div>
          {issuesOpen && I && <div className={`icard ${I.level === 'warn' ? 'w' : ''}`}><span className="rd" />
            <div className="pills"><span className={`rchip ${I.level === 'warn' ? 'w' : ''}`}>● {I.level === 'crit' ? 'Critical' : 'Warning'}</span><span className="rchip n">{s.companyOf(I.companyId).mark}</span></div>
            <h5>{I.title}</h5><p>{I.detail}</p>
            <div className="nav"><button className="runb" onClick={() => openIssue(I)}><span className="pl">▶</span>Open</button><span className="mut" style={{ display: 'flex', gap: 4, alignItems: 'center' }}>{Math.min(issueIdx, IS.length - 1) + 1}/{IS.length}<button className="runb" aria-label="Previous issue" onClick={() => setIssueIdx((issueIdx - 1 + IS.length) % IS.length)}>‹</button><button className="runb" aria-label="Next issue" onClick={() => setIssueIdx((issueIdx + 1) % IS.length)}>›</button></span></div>
          </div>}
        </div>}
        <div className="ov gl legend"><div className="lh">☰ Legend</div>
          <label style={{ cursor: 'default' }}><span className="ring" style={c('#cfd0d2')} /><span>Open bid sites</span></label>
          {scope.group && <><h6>Companies</h6>{s.session.companies.map((co) => <label key={co.id}><input type="checkbox" checked={s.companyFilter[co.id] !== false} onChange={(e) => s.toggleCompany(co.id, e.target.checked)} /><span className="ring" style={c(co.accent, { borderWidth: 0, background: co.accent, width: 8, height: 8 })} /><span>{co.name}</span></label>)}</>}
          <h6>Operational health</h6>{(['ok', 'warn', 'crit'] as Level[]).map((h) => <label key={h} style={{ cursor: 'default' }}><span className="bar3" style={c(HC[h])} />{h === 'ok' ? 'On track' : h === 'warn' ? 'Watch' : 'At risk'}</label>)}
        </div>
      </UgandaMap>
      <div className="panel" id="bottom">{sel ? <BidDetail o={sel} /> : <Overview />}</div>
      {scope.group && <Comparison />}
      <p className="note">{data.opportunities.some((o) => o.dataStatus === 'unverified') ? 'Records marked “unverified” were loaded from the weekly reports of 8, 23 and 30 Oct and the obligations schedules. They are saved in the database and still need confirming against source documents.' : 'All figures come from saved records.'}</p>
    </>
  );
}
export { Avatar };
