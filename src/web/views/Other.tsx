import { Desk, Watch } from './Desk';
import type React from 'react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Avatar, Dpill, Empty, Kpi, PersonChip, Unverified, c } from '../components/ui';
import { ContractForm, InviteForm, ObligationForm, PaymentForm, TaskForm, UpdateForm, roleName } from '../forms';
import { HC, checklist, daysTo, fd, fm, health, inScope, isOpen, loadColor, moneyList, numbers, personStats, preparing, today } from '../lib/derive';
import { formatFull, sumByCurrency } from '../../shared/money';
import { REQUIREMENT_LABEL, stageOf } from '../../shared/rules';
import { useStore } from '../store';

const Head = ({ title, children }: { title: string; children?: React.ReactNode }) => <div className="head" style={{ marginBottom: 12 }}><h2>{title}</h2>{children}</div>;

// ───────────── contracts ─────────────
export function Contracts() {
  const s = useStore(), { data, scope } = s;
  const C = data.contracts.filter((x) => inScope(scope, x)), awardedNoContract = data.opportunities.filter((o) => inScope(scope, o) && o.stageId === 'won' && !C.some((ct) => ct.opportunityId === o.id));
  const canAdd = s.session.companies.some((co) => scope.companyIds.has(co.id) && s.can('contract.edit', co.id));
  const received = (id: string) => data.payments.filter((p) => p.contractId === id && p.status === 'confirmed').reduce((a, p) => a + p.amountMinor, 0);
  const pendingPay = (id: string) => data.payments.filter((p) => p.contractId === id && p.status === 'recorded');
  const tot = sumByCurrency(C.filter((x) => !x.valueHidden).map((x) => ({ amountMinor: x.valueMinor, currency: x.currency })));
  return (
    <div className="view">
      <Head title="Contracts"><Kpi icon="✓" value={C.length} label="Contracts recorded" /><Kpi icon="◎" value={moneyList(tot.totals)} label="Signed value" good /><Kpi icon="!" value={awardedNoContract.length} label="Awarded, contract not set up" /><div className="grow" />{canAdd && <button className="btn" onClick={() => s.openModal(<ContractForm />)}>＋ Record a contract</button>}</Head>
      {awardedNoContract.length > 0 && <div className="panel" style={{ marginBottom: 12 }}><div className="eyebrow" style={{ marginBottom: 8, color: '#e2b35a' }}>Awarded bids without a contract record</div>
        {awardedNoContract.map((o) => <div key={o.id} className="lr" style={{ padding: '6px 0' }}><span className="iv">{o.entityName}</span><span>{o.title} <Unverified status={o.dataStatus} /></span></div>)}
        <p className="mut" style={{ fontSize: 11.5, marginTop: 6 }}>An award never creates contract figures by itself. Enter the signed value, dates and payment schedule from the contract document.</p></div>}
      <div className="panel" style={{ padding: '6px 6px 2px', overflowX: 'auto' }}>
        <table className="dt2" style={{ minWidth: 820 }}><thead><tr><th>Contract</th><th>Client</th><th className="r">Signed value</th><th className="r">Received (confirmed)</th><th className="r">Outstanding</th><th>Status</th><th /></tr></thead><tbody>
          {C.map((ct) => { const r = received(ct.id), pend = pendingPay(ct.id);
            return <tr key={ct.id}>
              <td><div className="iv">{ct.title}</div><div className="mut" style={{ fontSize: 10.5 }}>{s.companyOf(ct.companyId).mark} · {ct.reference || 'no reference'} · {fd(ct.startOn)}–{fd(ct.endOn)}</div></td>
              <td>{ct.clientName}</td>
              <td className="r mono">{ct.valueHidden ? <span className="mut">Finance only</span> : ct.valueMinor === null ? <span className="mut">Not entered</span> : formatFull(ct.valueMinor, ct.currency)}</td>
              <td className="r mono">{ct.valueHidden ? '—' : fm(r, ct.currency)}{pend.length > 0 && <div style={{ fontSize: 10, color: '#e2b35a' }}>{pend.length} awaiting confirmation</div>}</td>
              <td className="r mono">{ct.valueHidden || ct.valueMinor === null ? '—' : fm(ct.valueMinor - r, ct.currency)}</td>
              <td><span className="stp" style={c(ct.status === 'active' ? HC.ok : '#8b8d92')}>{ct.status}</span></td>
              <td style={{ display: 'flex', gap: 6 }}>{s.can('finance.edit', ct.companyId) && ct.valueMinor !== null && <button className="btn sm g" onClick={() => s.openModal(<PaymentForm contract={ct} />)}>Record payment</button>}
                {s.can('finance.confirm', ct.companyId) && pend.map((p) => <button key={p.id} className="btn sm" title={`${formatFull(p.amountMinor, p.currency)} · ${p.evidenceRef}`} onClick={() => void s.run(() => api.post(`/payments/${p.id}/confirm`, { decision: 'confirmed' }), 'Payment confirmed')}>Confirm {fm(p.amountMinor, p.currency, true)}</button>)}</td>
            </tr>; })}
        </tbody></table>
        {!C.length && <Empty>No contracts recorded yet. The weekly reports mention government vehicle and supply contracts (MoJCA, MoWT, MoFPED, OPM, UHRC), but not their values or terms, so none has been entered for you.</Empty>}
      </div>
    </div>
  );
}

// ───────────── documents (checklists across bids; file vault is Phase 3) ─────────────
export function Documents() {
  const s = useStore(), { data, scope } = s;
  const bids = data.opportunities.filter((o) => inScope(scope, o) && isOpen(o) && preparing(o));
  const all = bids.flatMap((o) => checklist(data, o).all), byStatus: Record<string, number> = {};
  all.forEach((r) => (byStatus[r.status] = (byStatus[r.status] ?? 0) + 1));
  return (
    <div className="view">
      <Head title="Documents">{Object.entries(byStatus).map(([k, n]) => <Kpi key={k} icon="▤" value={n} label={REQUIREMENT_LABEL[k]} good={k === 'verified'} />)}</Head>
      <p className="mut" style={{ fontSize: 11.5, marginBottom: 12, maxWidth: 820 }}>Document checklists for the bids being prepared. Click a bid to work its checklist. Secure file upload to a private store, with expiry tracking and version history, is the next phase: until then a document is marked “uploaded” when the file exists elsewhere.</p>
      <div className="panel" style={{ padding: '6px 6px 2px', overflowX: 'auto' }}>
        <table className="dt2" style={{ minWidth: 720 }}><thead><tr><th>Bid</th><th>Closes</th><th>Checklist</th><th className="r">Verified</th></tr></thead><tbody>
          {bids.map((o) => { const ck = checklist(data, o); return <tr key={o.id} className="cl" onClick={() => s.open(s.company ? s.company.id : o.companyId, 'command', o.id)}>
            <td><div className="iv">{o.title}</div><div className="mut" style={{ fontSize: 10.5 }}>{s.companyOf(o.companyId).mark} · {o.entityName}</div></td>
            <td className="mono">{fd(o.deadlineOn)}</td>
            <td><div style={{ display: 'flex', gap: 2, width: 220 }}>{ck.all.map((r) => <span key={r.id} title={`${r.name}: ${REQUIREMENT_LABEL[r.status]}`} style={{ flex: 1, height: 10, borderRadius: 1.5, background: r.status === 'verified' ? HC.ok : r.status === 'not_required' ? 'rgba(255,255,255,.12)' : ['missing', 'rejected', 'expired'].includes(r.status) ? HC.crit : ['uploaded', 'under_review'].includes(r.status) ? '#7fb0ff' : 'rgba(255,255,255,.22)' }} />)}</div></td>
            <td className="r mono">{ck.done}/{ck.needed.length}{!ck.reported && <div className="mut" style={{ fontSize: 10 }}>not started</div>}</td>
          </tr>; })}
        </tbody></table>
        {!bids.length && <Empty>No bids in preparation.</Empty>}
      </div>
    </div>
  );
}

// ───────────── clients & market: relationships worked out from the bids on record ─────────────
export function Market() {
  const s = useStore(), { data, scope } = s, E: Record<string, typeof data.opportunities> = {};
  data.opportunities.filter((o) => inScope(scope, o)).forEach((o) => (E[o.entityName] ??= []).push(o));
  const rows = Object.entries(E).map(([e, L]) => ({ e, L, open: L.filter(isOpen).length, won: L.filter((o) => o.stageId === 'won').length, lost: L.filter((o) => o.stageId === 'lost').length, val: sumByCurrency(L.filter(isOpen).map((o) => ({ amountMinor: o.estimatedValueMinor, currency: o.currency }))), next: L.filter((o) => preparing(o) && o.deadlineOn && daysTo(o.deadlineOn) >= 0).sort((a, b) => a.deadlineOn!.localeCompare(b.deadlineOn!))[0], matters: data.tasks.filter((t) => inScope(scope, t) && t.status !== 'closed' && t.counterpart.includes(e)).length })).sort((a, b) => b.L.length - a.L.length);
  return (
    <div className="view">
      <Watch/>
      <Head title="Clients & market"><Kpi icon="◎" value={rows.length} label="Procuring entities" /><Kpi icon="✓" value={rows.filter((r) => r.won).length} label="With an award" good /></Head>

      <div className="tgrid">{rows.map((r, i) => <div key={r.e} className="pcard" style={{ animationDelay: `${i * 40}ms` }}>
        <div className="top"><span className="itile" style={c(r.won ? HC.ok : r.open ? '#7fb0ff' : '#8b8d92')}><svg viewBox="0 0 24 24"><path d="M4 21V8l8-5 8 5v13M9 21v-6h6v6" /></svg></span><div style={{ flex: 1, minWidth: 0 }}><div className="iv" style={{ fontWeight: 600 }}>{r.e}</div><div className="mut" style={{ fontSize: 11 }}>{r.L.length} bid{r.L.length === 1 ? '' : 's'} on record</div></div></div>
        <div className="lr"><b>{r.open}</b><span>open · {moneyList(r.val.totals, true)}{r.val.unrecorded ? ` (${r.val.unrecorded} no value)` : ''}</span></div>
        <div className="lr"><b>{r.won}</b><span>won · {r.lost} lost or not submitted</span></div>
        {r.matters > 0 && <div className="lr"><b>{r.matters}</b><span>open matters</span></div>}
        {r.next && <div className="mut" style={{ fontSize: 11, marginTop: 6 }}>Next: {r.next.title} · {fd(r.next.deadlineOn)}</div>}
      </div>)}</div>
    </div>
  );
}

// ───────────── deals & proposals: the ideas board ─────────────
export function Deals() {
  const { data, scope, companyOf } = useStore(), order = ['idea', 'scoping', 'building', 'pilot', 'live'];
  const P = data.projects.filter((p) => (!p.companyId && scope.group) || (p.companyId && scope.companyIds.has(p.companyId)));
  return (
    <div className="view">
      <Desk key={scope.group ? "group" : [...scope.companyIds].join()}/>
      <Head title="Strategic initiatives"><Kpi icon="◎" value={P.length} label="Ideas and proposals" /></Head>

      <div className="board" style={{ gridTemplateColumns: `repeat(${order.length},minmax(200px,1fr))` }}>{order.map((st) => { const L = P.filter((p) => p.stage === st);
        return <div key={st} className="col"><h4>{st[0].toUpperCase() + st.slice(1)}<em>{L.length}</em></h4>{L.map((p) => <div key={p.id} className="card" style={{ cursor: 'default' }}><p>{p.title}</p><small>{p.why}</small><div className="ft"><span className="mut" style={{ fontSize: 10.5 }}>Next: {p.nextStep}</span><span>{p.companyId ? companyOf(p.companyId).mark : 'Group'}</span></div></div>)}</div>; })}</div>
    </div>
  );
}

// ───────────── finance ─────────────
export function Finance() {
  const s = useStore(), { data, scope } = s;
  const T = data.transactions.filter((t) => inScope(scope, t)), unpaid = T.filter((t) => t.status === 'unpaid'), urgent = unpaid.filter((t) => t.kind === 'obligation'), bulky = unpaid.filter((t) => t.kind === 'commitment');
  const sum = (L: typeof T) => sumByCurrency(L.map((t) => ({ amountMinor: t.amountMinor, currency: t.currency })));
  const confirmed = sumByCurrency(data.payments.filter((p) => inScope(scope, p) && p.status === 'confirmed').map((p) => ({ amountMinor: p.amountMinor, currency: p.currency })));
  const flags = data.flags.filter((f) => f.entityType === 'finance' && scope.companyIds.has(f.companyId));
  const canEdit = (id: string) => s.can('finance.edit', id);
  const table = (title: string, L: typeof T) => <div className="panel" style={{ padding: '10px 12px', marginBottom: 12 }}><div className="ph"><h3>{title}</h3><span className="pchip">{moneyList(sum(L).totals)}</span></div>
    <div style={{ overflowX: 'auto' }}><table className="dt2" style={{ minWidth: 700 }}><thead><tr><th>Obligation</th><th className="r">Amount</th><th>Payee</th><th>Owner</th><th>Due</th><th /></tr></thead><tbody>
      {L.map((t) => <tr key={t.id} className={canEdit(t.companyId) ? 'cl' : ''} onClick={canEdit(t.companyId) ? () => s.openModal(<ObligationForm txn={t} />) : undefined}>
        <td><div className="iv">{t.description}</div>{t.note && <div style={{ fontSize: 10.5, color: '#e8c27d' }}>{t.note}</div>}</td><td className="r mono">{formatFull(t.amountMinor, t.currency)}</td>
        <td>{t.payee || <span className="mut">—</span>}</td><td>{t.ownerUserId ? <PersonChip id={t.ownerUserId} /> : <Dpill level="warn">None</Dpill>}</td><td>{t.dueOn ? fd(t.dueOn) : <Dpill level="warn">None</Dpill>}</td><td>{canEdit(t.companyId) && <span className="mut">Edit ›</span>}</td>
      </tr>)}</tbody></table></div></div>;
  if (!s.session.companies.some((co) => scope.companyIds.has(co.id) && s.can('finance.view', co.id))) return <div className="view"><Head title="Finance" /><Empty>Your role does not include financial information.</Empty></div>;
  return (
    <div className="view">
      <Head title="Finance"><Kpi icon="!" value={moneyList(sum(urgent).totals)} label={`Urgent unpaid · ${urgent.length} lines`} /><Kpi icon="◎" value={moneyList(sum(bulky).totals)} label="Large commitments" /><Kpi icon="✓" value={moneyList(confirmed.totals)} label="Cash received (confirmed)" good /></Head>
      <p className="mut" style={{ fontSize: 11.5, marginBottom: 12, maxWidth: 820 }}>From the 30 Oct obligations schedule (unverified). The schedule gave amounts only: each line needs a payee, an owner and a due date. Marking a line paid requires a reason or payment reference, and is recorded against your name. This is management reporting, not the accounting system.</p>
      {table('Urgent obligations', urgent)}{table('Large commitments', bulky)}
      {flags.length > 0 && <div className="panel"><div className="eyebrow" style={{ color: '#e2b35a', marginBottom: 6 }}>Data to confirm</div>{flags.map((f) => <div key={f.id} className="mut" style={{ fontSize: 12, padding: '3px 0' }}>· {f.note}</div>)}</div>}
    </div>
  );
}

// ───────────── team + people & access ─────────────
interface AdminData { users: { id: string; email: string | null; name: string; status: string; isDemo: number; lastSeenAt: string | null }[]; memberships: { id: string; userId: string; companyId: string | null; roleId: string }[] }
export function Team() {
  const s = useStore(), { data, scope } = s, isAdmin = s.session.roles.some((r) => r.roleId === 'sysadmin');
  const [admin, setAdmin] = useState<AdminData | null>(null);
  useEffect(() => { if (isAdmin) void api.get<AdminData>('/admin/users').then(setAdmin).catch(() => setAdmin(null)); }, [isAdmin, data.cursor]);
  const people = data.people.filter((p) => p.groupWide || p.companyIds.some((id) => scope.companyIds.has(id)));
  return (
    <div className="view">
      <Head title="Team"><Kpi icon="◎" value={people.filter((p) => p.status === 'active').length} label="With an account" /><Kpi icon="?" value={people.filter((p) => p.status === 'placeholder').length} label="Named in reports, no account yet" />{isAdmin && <><div className="grow" /><button className="btn" onClick={() => s.openModal(<InviteForm />)}>＋ Give someone access</button></>}</Head>
      <div className="tgrid">{people.map((p, i) => { const st = personStats(data, scope, p.id, p.capacity);
        return <div key={p.id} className="pcard" style={{ animationDelay: `${i * 40}ms` }}>
          <div className="top"><Avatar initials={p.initials} /><div style={{ minWidth: 0, flex: 1 }}><div className="iv" style={{ fontWeight: 600 }}>{p.name}</div><div className="mut" style={{ fontSize: 11 }}>{p.jobTitle}{p.status === 'placeholder' && <span style={{ color: 'var(--warn)' }}> · no account yet</span>}</div></div></div>
          <div className="mut" style={{ fontSize: 10.5, margin: '6px 0' }}>{p.roleIds.map(roleName).join(' · ')}{p.groupWide ? ' · whole group' : ''}</div>
          <div className="lr"><b>{st.open.length}</b><span>open bids</span></div><div className="lr"><b>{st.matters.length}</b><span>open matters</span></div>
          <div className="pbar" style={{ marginTop: 8 }}><span style={{ width: `${Math.min(100, st.loadPct * 100)}%`, background: loadColor(st.loadPct) }} /></div>
          <div className="mut" style={{ fontSize: 10, marginTop: 4 }}>Workload {Math.round(st.loadPct * 100)}% of capacity</div>
          {st.matters.slice(0, 3).map((t) => <div key={t.id} className="mut cl" style={{ fontSize: 11, marginTop: 4 }} onClick={() => s.openModal(<TaskForm task={t} />)}>· {t.title}</div>)}
        </div>; })}</div>
      {isAdmin && admin && <div className="panel" style={{ marginTop: 14, padding: '10px 12px' }}>
        <div className="ph"><h3>People &amp; access</h3><span className="mut" style={{ fontSize: 11 }}>Administrators manage accounts and roles. That does not give them the roles they hand out: financial figures stay with Finance and the Chairman.</span></div>
        <div style={{ overflowX: 'auto' }}><table className="dt2" style={{ minWidth: 760 }}><thead><tr><th>Person</th><th>Sign-in e-mail</th><th>Roles</th><th>Status</th><th>Last seen</th><th /></tr></thead><tbody>
          {admin.users.map((u) => <tr key={u.id}><td className="iv">{u.name}{u.isDemo ? <span className="rchip n" style={{ marginLeft: 6 }}>demo</span> : null}</td><td className="mono">{u.email ?? <span className="mut">—</span>}</td>
            <td style={{ fontSize: 11 }}>{admin.memberships.filter((m) => m.userId === u.id).map((m) => `${roleName(m.roleId)} (${m.companyId ? s.companyOf(m.companyId).mark : 'group'})`).join(', ')}</td>
            <td><span className="stp" style={c(u.status === 'active' ? HC.ok : u.status === 'deactivated' ? HC.crit : '#8b8d92')}>{u.status}</span></td><td className="mono mut">{u.lastSeenAt ? fd(u.lastSeenAt) : '—'}</td>
            <td>{u.id !== s.session.user.id && u.status !== 'placeholder' && <button className="btn sm g" onClick={() => void s.run(() => api.patch(`/admin/users/${u.id}`, { status: u.status === 'deactivated' ? 'active' : 'deactivated' }), u.status === 'deactivated' ? 'Reactivated' : 'Deactivated: their next request is refused')}>{u.status === 'deactivated' ? 'Reactivate' : 'Deactivate'}</button>}</td></tr>)}
        </tbody></table></div></div>}
    </div>
  );
}

// ───────────── calendar ─────────────
export function Calendar() {
  const s = useStore(), { data, scope } = s, [month, setMonth] = useState(today().slice(0, 7));
  const [y, m] = month.split('-').map(Number), first = new Date(Date.UTC(y, m - 1, 1)), lead = (first.getUTCDay() + 6) % 7, days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const ev: Record<string, { t: string; col: string; on: () => void }[]> = {}, add = (d: string | null, t: string, col: string, on: () => void) => { if (d && d.startsWith(month)) (ev[d] ??= []).push({ t, col, on }); };
  data.opportunities.filter((o) => inScope(scope, o)).forEach((o) => { const go = () => s.open(s.company ? s.company.id : o.companyId, 'command', o.id); add(o.deadlineOn, `${o.entityName} closes`, stageOf(o.stageId).color, go); add(o.prebidOn, `${o.entityName} pre-bid`, '#7fb0ff', go); });
  data.tasks.filter((t) => inScope(scope, t) && t.status !== 'closed').forEach((t) => add(t.dueOn, t.title, '#e2b35a', () => s.openModal(<TaskForm task={t} />)));
  data.approvals.filter((a) => inScope(scope, a) && a.status === 'submitted').forEach((a) => add(a.dueOn, `Decision: ${a.title}`, '#8f7cf7', () => s.go('brief')));
  const shift = (k: number) => { const d = new Date(Date.UTC(y, m - 1 + k, 1)); setMonth(d.toISOString().slice(0, 7)); };
  const label = first.toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (
    <div className="view">
      <Head title="Calendar"><button className="runb" aria-label="Previous month" onClick={() => shift(-1)}>‹</button><span className="iv" style={{ minWidth: 130, textAlign: 'center' }}>{label}</span><button className="runb" aria-label="Next month" onClick={() => shift(1)}>›</button><button className="btn sm g" onClick={() => setMonth(today().slice(0, 7))}>Today</button></Head>
      <div className="cal">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="dh">{d}</div>)}
        {Array.from({ length: lead }, (_, i) => <div key={'x' + i} className="dc o" />)}
        {Array.from({ length: days }, (_, i) => { const d = `${month}-${String(i + 1).padStart(2, '0')}`; return <div key={d} className={`dc ${d === today() ? 't' : ''}`}><span className="dn">{i + 1}</span>{(ev[d] ?? []).map((e, j) => <button key={j} className="ce" style={c(e.col)} onClick={e.on} title={e.t}>{e.t}</button>)}</div>; })}
      </div>
      <p className="mut" style={{ fontSize: 11, marginTop: 8 }}>Tender closing dates, pre-bid meetings, matter due dates and decision deadlines, all in Kampala time. Outlook calendar sync is optional and waits on Microsoft 365 permissions.</p>
    </div>
  );
}

// ───────────── weekly reports ─────────────
export function Updates() {
  const s = useStore(), { data, scope } = s, U = data.updates.filter((u) => inScope(scope, u)), canSubmit = s.session.companies.some((co) => scope.companyIds.has(co.id) && s.can('update.submit', co.id));
  return (
    <div className="view">
      <Head title="Weekly reports"><Kpi icon="▤" value={U.length} label="On file" /><div className="grow" />{canSubmit && <button className="btn" onClick={() => s.openModal(<UpdateForm />)}>＋ Submit this week’s update</button>}</Head>
      {U.map((u, i) => <div key={u.id} className="panel" style={{ marginBottom: 12, animationDelay: `${i * 50}ms` }}>
        <div className="ph"><h3>{u.periodLabel}</h3><span className="mut" style={{ fontSize: 11 }}>{s.companyOf(u.companyId).mark} · {u.authorLabel} · {fd(u.periodEnd)}{u.source === 'report' ? ' · loaded from the e-mailed report' : ''}</span></div>
        <div className="trow" style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr))' }}>{([['Progress', u.progress, HC.ok], ['Issues', u.issues, HC.warn], ['Coming up', u.nextSteps, '#7fb0ff']] as const).map(([h, t, col]) => <div key={h}><div className="eyebrow" style={{ color: col, marginBottom: 6 }}>{h}</div><p style={{ fontSize: 12.5, lineHeight: 1.55 }}>{t || <span className="mut">—</span>}</p></div>)}</div>
      </div>)}
      {!U.length && <Empty>No weekly reports yet.</Empty>}
    </div>
  );
}
export { health, numbers };
