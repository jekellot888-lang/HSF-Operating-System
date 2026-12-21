import { useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, api, type Approval, type Contract, type Opportunity, type RequestItem, type Task, type Transaction } from './api';
import { Actions, F, Modal, Row2 } from './components/ui';
import { fd, lastUpdate, today } from './lib/derive';
import { formatFull } from '../shared/money';
import { FUNDING, METHODS, PROCUREMENT_TYPES, TASK_CATEGORIES, TASK_PRIORITY, TASK_STATUS, stageOf } from '../shared/rules';
import { useStore } from './store';
import map from './data/uganda-map.json';

const TOWNS = Object.keys((map as { T: Record<string, number[]> }).T).sort();
export const values = (e: FormEvent<HTMLFormElement>) => Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string, string>;
export const orNull = (v: string | undefined) => (v === undefined || v === '' ? null : v);

export function useSubmit() {
  const s = useStore(); const [busy, setBusy] = useState(false);
  return { busy, submit: async (fn: () => Promise<unknown>, done: string) => { setBusy(true); const ok = await s.run(fn, done); setBusy(false); if (ok) s.closeModal(); } };
}
export const Buttons = ({ busy, label = 'Save', extra }: { busy: boolean; label?: string; extra?: ReactNode }) => {
  const { closeModal } = useStore();
  return <Actions>{extra}<button type="button" className="btn g" onClick={closeModal}>Cancel</button><button className="btn" disabled={busy}>{busy ? 'Saving…' : label}</button></Actions>;
};
export function OwnerSelect({ companyId, value, name = 'ownerUserId' }: { companyId: string; value?: string | null; name?: string }) {
  const { data } = useStore();
  return <select name={name} defaultValue={value ?? ''}><option value="">Unassigned</option>{data.people.filter((p) => p.groupWide || p.companyIds.includes(companyId)).sort((a, b) => a.name.localeCompare(b.name)).map((p) => <option key={p.id} value={p.id}>{p.name}{p.status === 'placeholder' ? ' (no account yet)' : ''}</option>)}</select>;
}

// ───────────── opportunities ─────────────
export function BidForm({ opp, draft, reviewId }: { opp?: Opportunity; draft?: Partial<Opportunity>; reviewId?:string }) {
  const s = useStore(), { busy, submit } = useSubmit();
  const allowed = s.session.companies.filter((c) => (s.session.permissions[c.id] ?? []).includes('opportunity.create'));
  const [companyId, setCompanyId] = useState(opp?.companyId ?? draft?.companyId ?? (s.company && allowed.some((c) => c.id === s.company!.id) ? s.company.id : allowed[0]?.id ?? ''));
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const v = values(e);
    const body = { reviewId, source:v.source, sourceUrl:v.sourceUrl, publishedOn:orNull(v.publishedOn), title: v.title, entityName: v.entityName, procurementRef: v.procurementRef, estimatedValueMinor: orNull(v.estimatedValueMinor), currency: v.currency, deadlineOn: orNull(v.deadlineOn), prebidOn: orNull(v.prebidOn),
      location: v.location, ownerUserId: orNull(v.ownerUserId), procurementType: v.procurementType, method: v.method, funding: v.funding, evaluationDays: Number(v.evaluationDays) || 20, notes: v.notes, nextAction: v.nextAction };
    void submit(() => (opp ? api.patch(`/opportunities/${opp.id}`, { ...body, version: opp.version }) : api.post('/opportunities', { ...body, companyId, stageId: v.stageId })), opp ? 'Saved' : 'Opportunity added');
  };
  return (
    <Modal title={opp ? 'Edit opportunity' : 'New opportunity'} sub={opp ? `${opp.code} · stage changes are made with the Move buttons, so each one is checked and recorded` : 'A reference number and the standard document checklist are created automatically.'}>
      <form onSubmit={onSubmit}>
        {draft?.sourceUrl && <p className="support">Check the original notice, deadline and procurement type before saving.</p>}
        <Row2><F label="Source"><input readOnly={!!reviewId} list="sources" name="source" maxLength={200} defaultValue={opp?.source ?? draft?.source ?? ''}/><datalist id="sources">{['PPDA','eGP 2.0','Daily Monitor','New Vision','Referral'].map(x=><option key={x}>{x}</option>)}</datalist></F>
        <F label="Published"><input name="publishedOn" type="date" defaultValue={opp?.publishedOn ?? draft?.publishedOn ?? ''}/></F></Row2>
        <F label="Notice link"><input readOnly={!!reviewId} name="sourceUrl" type="url" placeholder="https://" maxLength={500} defaultValue={opp?.sourceUrl ?? draft?.sourceUrl ?? ''}/></F>
        <F label="Tender title"><input name="title" defaultValue={opp?.title ?? draft?.title} required maxLength={240} placeholder="e.g. Supply of laboratory equipment" /></F>
        <Row2><F label="Procuring entity"><input readOnly={!!reviewId} name="entityName" defaultValue={opp?.entityName ?? draft?.entityName} required /></F><F label="Procurement reference"><input name="procurementRef" defaultValue={opp?.procurementRef} /></F></Row2>
        <Row2>
          <F label="Estimated value (leave blank if not known)"><input name="estimatedValueMinor" inputMode="numeric" pattern="[0-9,]*" defaultValue={opp?.estimatedValueMinor ?? ''} placeholder="e.g. 1,500,000,000" /></F>
          <F label="Currency"><select name="currency" defaultValue={opp?.currency ?? 'UGX'}>{['UGX', 'USD', 'EUR'].map((x) => <option key={x}>{x}</option>)}</select></F>
        </Row2>
        <Row2><F label="Submission deadline"><input readOnly={!!reviewId} name="deadlineOn" type="date" defaultValue={opp?.deadlineOn ?? draft?.deadlineOn ?? ''} /></F><F label="Pre-bid meeting"><input name="prebidOn" type="date" defaultValue={opp?.prebidOn ?? ''} /></F></Row2>
        {!opp && <Row2>
          <F label="Company"><select disabled={!!reviewId} value={companyId} onChange={(e) => setCompanyId(e.target.value)}>{allowed.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></F>
          <F label="Stage"><select name="stageId" defaultValue="opp"><option value="opp">Opportunity</option><option value="prep">Bid preparation</option></select></F>
        </Row2>}
        <Row2><F label="Site / location"><select name="location" defaultValue={opp?.location ?? 'Kampala'}>{TOWNS.map((t) => <option key={t}>{t}</option>)}</select></F><F label="Responsible person"><OwnerSelect companyId={companyId} value={opp?.ownerUserId ?? draft?.ownerUserId} /></F></Row2>
        <Row2>
          <F label="Contract type (sets the document checklist)"><select name="procurementType" defaultValue={opp?.procurementType ?? draft?.procurementType ?? 'supplies'} disabled={!!opp} required><option value="">Choose a category</option>{Object.entries(PROCUREMENT_TYPES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></F>
          <F label="Procurement method"><select name="method" defaultValue={opp?.method ?? 'UNK'}>{Object.entries(METHODS).map(([k, m]) => <option key={k} value={k}>{m[0]}</option>)}</select></F>
        </Row2>
        <Row2><F label="Funding"><select name="funding" defaultValue={opp?.funding ?? 'GoU'}>{Object.entries(FUNDING).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></F><F label="Evaluation period (working days)"><input name="evaluationDays" type="number" min={1} max={365} defaultValue={opp?.evaluationDays ?? 20} /></F></Row2>
        <F label="Next action"><input name="nextAction" defaultValue={opp?.nextAction} /></F>
        <F label="Notes or blockers"><textarea name="notes" rows={2} defaultValue={opp?.notes} /></F>
        <Buttons busy={busy} />
      </form>
    </Modal>
  );
}

/** Asks the server to move a bid. The server decides; this only collects what it asks for (a reason, an acknowledgement). */
export function useStageMove() {
  const s = useStore();
  return async (opp: Opportunity, to: string) => {
    if (to === opp.stageId) return;
    if (to === 'lost') return s.openModal(<LostForm opp={opp} />);
    try {
      await api.post(`/opportunities/${opp.id}/stage`, { to, version: opp.version });
      await s.refresh(); s.toast(`Moved to ${stageOf(to).name}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'requirements_outstanding') return s.openModal(<AcknowledgeForm opp={opp} outstanding={(e.extra.outstanding as string[]) ?? []} />);
      if (e instanceof ApiError && e.code === 'stale') await s.refresh();
      s.toast(e instanceof ApiError ? e.message : 'Could not move the bid.');
    }
  };
}
function LostForm({ opp }: { opp: Opportunity }) {
  const { busy, submit } = useSubmit();
  return <Modal title="Record as lost or not pursued" sub={`${opp.title} · ${opp.entityName}`}>
    <form onSubmit={(e) => { e.preventDefault(); void submit(() => api.post(`/opportunities/${opp.id}/stage`, { to: 'lost', version: opp.version, reason: values(e).reason }), 'Recorded as lost'); }}>
      <F label="Reason (stage eliminated at and the reason given, or why it was not submitted)"><textarea name="reason" rows={3} required /></F>
      <Buttons busy={busy} label="Record" />
    </form></Modal>;
}
function AcknowledgeForm({ opp, outstanding }: { opp: Opportunity; outstanding: string[] }) {
  const { busy, submit } = useSubmit();
  return <Modal title="Checklist not complete" sub={`${opp.title}: ${outstanding.length} document${outstanding.length === 1 ? ' is' : 's are'} not verified.`}>
    <div className="dt" style={{ marginBottom: 12 }}>{outstanding.map((n) => <div key={n} className="dtile" style={{ '--c': '#e5484d' } as never}><b>{n}</b><small>Not verified</small></div>)}</div>
    <p className="mut" style={{ fontSize: 12, marginBottom: 8 }}>Marking the bid submitted does not tick these for you. If the bid really was lodged, record it and update the checklist afterwards.</p>
    <form onSubmit={(e) => { e.preventDefault(); void submit(() => api.post(`/opportunities/${opp.id}/stage`, { to: 'sub', version: opp.version, acknowledgeIncomplete: true }), 'Recorded as submitted'); }}>
      <Buttons busy={busy} label="It was submitted: record it" />
    </form></Modal>;
}

// ───────────── tasks / action register ─────────────
export function TaskForm({ task }: { task?: Task }) {
  const s = useStore(), { busy, submit } = useSubmit();
  const allowed = s.session.companies.filter((c) => (s.session.permissions[c.id] ?? []).includes('task.create'));
  const [companyId, setCompanyId] = useState(task?.companyId ?? (s.company?.id && allowed.some((c) => c.id === s.company!.id) ? s.company.id : allowed[0]?.id ?? ''));
  const hist = task ? s.data.taskComments.filter((c) => c.entityId === task.id).slice().reverse() : [];
  const canEdit = task ? s.can('task.edit', task.companyId) : true, canAssign = task ? s.can('task.create', task.companyId) : true;
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const v = values(e);
    if (!task) return void submit(() => api.post('/tasks', { companyId, title: v.title, category: v.category, counterpart: v.counterpart, ownerUserId: orNull(v.ownerUserId), dueOn: orNull(v.dueOn), priority: v.priority, note: v.note }), 'Matter added');
    const body: Record<string, unknown> = { version: task.version, note: v.note };
    if (canAssign && (orNull(v.ownerUserId) ?? null) !== task.ownerUserId) body.ownerUserId = orNull(v.ownerUserId);
    if ((orNull(v.dueOn) ?? null) !== task.dueOn) body.dueOn = orNull(v.dueOn);
    if (v.status !== task.status) body.status = v.status;
    if (v.priority !== task.priority) body.priority = v.priority;
    void submit(() => api.patch(`/tasks/${task.id}`, body), 'Saved');
  };
  return (
    <Modal title={task ? task.title : 'New matter'} sub={task ? `${task.category} · ${task.counterpart || '—'} · opened ${fd(task.openedOn)}` : 'Every matter gets an owner, a date and a status history until it is closed.'}>
      <form onSubmit={onSubmit}>
        {!task && <><F label="Matter"><input name="title" required maxLength={240} /></F>
          <Row2><F label="Type"><select name="category" defaultValue="Approval">{TASK_CATEGORIES.map((x) => <option key={x}>{x}</option>)}</select></F><F label="Client / counterpart"><input name="counterpart" /></F></Row2>
          {allowed.length > 1 && <F label="Company"><select value={companyId} onChange={(e) => setCompanyId(e.target.value)}>{allowed.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></F>}</>}
        <Row2><F label="Owner">{canAssign ? <OwnerSelect companyId={companyId} value={task?.ownerUserId} /> : <input disabled value={s.person(task?.ownerUserId)?.name ?? task?.ownerLabel ?? 'Unassigned'} />}</F><F label="Due"><input name="dueOn" type="date" defaultValue={task?.dueOn ?? ''} disabled={!canEdit} /></F></Row2>
        <Row2>
          {task && <F label="Status"><select name="status" defaultValue={task.status} disabled={!canEdit}>{Object.entries(TASK_STATUS).map(([k, x]) => <option key={k} value={k}>{x[0]}</option>)}</select></F>}
          <F label="Severity"><select name="priority" defaultValue={task?.priority ?? 'watch'} disabled={!canEdit}>{Object.entries(TASK_PRIORITY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        </Row2>
        <F label="Status update"><textarea name="note" rows={3} placeholder="What changed, who responded, what is outstanding, next step" disabled={!canEdit} /></F>
        {task?.gapNote && <p style={{ fontSize: 12, borderLeft: '2px solid var(--warn)', paddingLeft: 9, margin: '4px 0 10px' }}>{task.gapNote}</p>}
        {hist.length > 0 && <><div className="eyebrow" style={{ margin: '6px 0' }}>History</div><div className="hist">{hist.map((h) => <div key={h.id}><span className="mono">{fd(h.onDate)}</span><span>{h.body}{h.authorLabel && <em className="mut"> · {h.authorLabel}</em>}</span></div>)}</div></>}
        {canEdit ? <Buttons busy={busy} /> : <Actions><button type="button" className="btn" onClick={s.closeModal}>Close</button></Actions>}
      </form>
    </Modal>
  );
}

export function MessageBox({ title, text }: { title: string; text: string }) {
  const s = useStore();
  return <Modal title={title} sub="Copy and send by e-mail or WhatsApp. When the reply comes in, record it on the matter so the register stays current.">
    <div className="f"><textarea id="msgt" rows={11} defaultValue={text} aria-label="Message" /></div>
    <Actions><button className="btn g" onClick={s.closeModal}>Close</button><button className="btn" onClick={() => { void navigator.clipboard?.writeText((document.getElementById('msgt') as HTMLTextAreaElement).value); s.toast('Copied'); }}>Copy</button></Actions>
  </Modal>;
}
export function chaseText(s: ReturnType<typeof useStore>, t: Task) {
  const who = s.person(t.ownerUserId)?.shortName ?? (t.ownerLabel || 'team');
  return `Hi ${who},\n\nPlease send a status update on: ${t.title} (${t.counterpart}).\n\n1. Current status\n2. Responses received\n3. Outstanding requirements\n4. Next step and date\n\nOpen since ${fd(t.openedOn)}; last update ${fd(lastUpdate(s.data, t))}.${t.dueOn ? ` Due ${fd(t.dueOn)}.` : ' Please also give a date for closure.'}\n\nThanks,\n${s.session.user.shortName || s.session.user.name}`;
}

// ───────────── approvals ─────────────
export function DecisionForm({ approval, decision }: { approval: Approval; decision: 'approved' | 'rejected' | 'returned' }) {
  const { busy, submit } = useSubmit(); const [key] = useState(() => crypto.randomUUID()); // the same key is reused if the click is repeated
  const label = { approved: 'Approve', rejected: 'Reject', returned: 'Return for revision' }[decision];
  return <Modal title={`${label}: ${approval.title}`} sub={`${approval.requesterLabel || 'Requested'}${approval.raisedOn ? ` · raised ${fd(approval.raisedOn)}` : ''}. The decision is recorded against your name and cannot be changed afterwards.`}>
    <form onSubmit={(e) => { e.preventDefault(); void submit(() => api.post(`/approvals/${approval.id}/decision`, { decision, comment: values(e).comment, idempotencyKey: key }), `${label}d`.replace('Return for revisiond', 'Returned').replace('Approved', 'Approved').replace('Rejectd', 'Rejected')); }}>
      <F label={decision === 'approved' ? 'Comment (optional)' : 'Reason (required)'}><textarea name="comment" rows={3} required={decision !== 'approved'} /></F>
      <p className="mut" style={{ fontSize: 11 }}>Approving records the decision only. It does not pay money or submit anything.</p>
      <Buttons busy={busy} label={label} />
    </form></Modal>;
}
export function ApprovalRequestForm({bid}: {bid?: Opportunity} = {}) {
  const s = useStore(), { busy, submit } = useSubmit();
  const allowed = s.session.companies.filter((c) => (s.session.permissions[c.id] ?? []).includes('approval.request'));
  return <Modal title="Ask for a decision" sub="Goes to the people authorised to approve for that company.">
    <form onSubmit={(e) => { e.preventDefault(); const v = values(e); void submit(() => api.post('/approvals', { companyId: bid?.companyId ?? v.companyId, relatedType: bid ? 'opportunity' : '', relatedId: bid?.id ?? '', title: v.title, decisionType: v.decisionType, supportingInfo: v.supportingInfo, dueOn: orNull(v.dueOn) }), 'Request sent'); }}>
      <F label="What needs deciding"><input name="title" defaultValue={bid ? ("Bid decision · "+bid.title).slice(0,240) : ""} required maxLength={240} /></F>
      <Row2><F label="Company"><select name="companyId" disabled={!!bid} defaultValue={bid?.companyId ?? s.company?.id ?? allowed[0]?.id}>{allowed.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></F>
        <F label="Type"><select name="decisionType" defaultValue={bid ? "bid_no_bid" : "operational"}>{[['bid_no_bid', 'Bid / no bid'], ['proposal_submission', 'Proposal submission'], ['budget', 'Budget'], ['expenditure', 'Expenditure'], ['contract_change', 'Contract change'], ['milestone', 'Milestone acceptance'], ['operational', 'Operational']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F></Row2>
      <F label="Supporting information"><textarea name="supportingInfo" defaultValue={bid ? [bid.code,bid.entityName,bid.nextAction,bid.sourceUrl].filter(Boolean).join(" · ") : ""} rows={3} /></F>
      <F label="Decision needed by"><input name="dueOn" type="date" /></F>
      <Buttons busy={busy} label="Send request" />
    </form></Modal>;
}

// ───────────── weekly update ─────────────
export function UpdateForm() {
  const s = useStore(), { busy, submit } = useSubmit();
  const allowed = s.session.companies.filter((c) => (s.session.permissions[c.id] ?? []).includes('update.submit'));
  return <Modal title="Weekly update" sub="Replaces the weekly e-mail, so each update feeds the dashboard.">
    <form onSubmit={(e) => { e.preventDefault(); const v = values(e); void submit(() => api.post('/updates', { companyId: v.companyId, periodLabel: v.periodLabel, periodEnd: v.periodEnd, progress: v.progress, issues: v.issues, nextSteps: v.nextSteps }), 'Update submitted'); }}>
      <Row2><F label="Company"><select name="companyId" defaultValue={s.company?.id ?? allowed[0]?.id}>{allowed.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></F><F label="Week ending"><input name="periodEnd" type="date" defaultValue={today()} required /></F></Row2>
      <F label="Period label"><input name="periodLabel" required placeholder="e.g. 6–13 Nov" /></F>
      <F label="Progress: outcomes delivered this week"><textarea name="progress" rows={3} required /></F>
      <F label="Issues or blockers"><textarea name="issues" rows={2} /></F>
      <F label="Coming up"><textarea name="nextSteps" rows={2} /></F>
      <Buttons busy={busy} label="Submit" />
    </form></Modal>;
}

// ───────────── executive request dossier ─────────────
export function DossierForm({ item, answered }: { item: RequestItem; answered: boolean }) {
  const s = useStore(), { busy, submit } = useSubmit();
  const companyId = s.data.requests.find((r) => r.id === item.requestId)!.companyId;
  return <Modal title={`${item.counterpart}: update`}>
    <form onSubmit={(e) => { e.preventDefault(); const v = values(e); void submit(() => api.patch(`/request-items/${item.id}`, { submission: v.submission, currentStatus: v.currentStatus, responses: v.responses, outstanding: v.outstanding, nextSteps: v.nextSteps, ownerUserId: orNull(v.ownerUserId), answered: v.answered === 'on' }), 'Saved'); }}>
      {([['submission', 'Submission', item.submission], ['currentStatus', 'Current status', item.currentStatus], ['responses', 'Responses received', item.responses], ['outstanding', 'Outstanding requirements', item.outstanding], ['nextSteps', 'Expected next steps', item.nextSteps]] as const).map(([k, l, val]) => <F key={k} label={l}><textarea name={k} rows={2} defaultValue={val} /></F>)}
      <F label="Owner"><OwnerSelect companyId={companyId} value={item.ownerUserId} /></F>
      <div className="f"><label><input type="checkbox" name="answered" defaultChecked={answered} style={{ width: 'auto', marginRight: 6 }} />The Chairman’s request has been fully answered</label></div>
      <Buttons busy={busy} />
    </form></Modal>;
}

// ───────────── contracts & finance ─────────────
export function ContractForm() {
  const s = useStore(), { busy, submit } = useSubmit();
  const allowed = s.session.companies.filter((c) => (s.session.permissions[c.id] ?? []).includes('contract.edit'));
  const [companyId, setCompanyId] = useState(s.company?.id && allowed.some((c) => c.id === s.company!.id) ? s.company.id : allowed[0]?.id ?? '');
  const canValue = (s.session.permissions[companyId] ?? []).includes('finance.edit');
  const won = s.data.opportunities.filter((o) => o.companyId === companyId && o.stageId === 'won');
  return <Modal title="Record a contract" sub="Enter the signed figures from the contract document. Nothing here is generated or estimated.">
    <form onSubmit={(e) => { e.preventDefault(); const v = values(e); void submit(() => api.post('/contracts', { companyId, title: v.title, clientName: v.clientName, reference: v.reference, opportunityId: orNull(v.opportunityId), valueMinor: canValue ? orNull(v.valueMinor) : null, currency: v.currency, startOn: orNull(v.startOn), endOn: orNull(v.endOn) }), 'Contract recorded'); }}>
      <F label="Contract title"><input name="title" required /></F>
      <Row2><F label="Client / procuring entity"><input name="clientName" required /></F><F label="Contract reference"><input name="reference" /></F></Row2>
      <Row2><F label="Company"><select value={companyId} onChange={(e) => setCompanyId(e.target.value)}>{allowed.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></F>
        <F label="Awarded bid (optional)"><select name="opportunityId" defaultValue=""><option value="">—</option>{won.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}</select></F></Row2>
      <Row2><F label={canValue ? 'Signed contract value' : 'Signed value (Finance enters this)'}><input name="valueMinor" inputMode="numeric" pattern="[0-9,.]*" disabled={!canValue} /></F><F label="Currency"><select name="currency" defaultValue="UGX">{['UGX', 'USD', 'EUR'].map((x) => <option key={x}>{x}</option>)}</select></F></Row2>
      <Row2><F label="Start date"><input name="startOn" type="date" /></F><F label="End date"><input name="endOn" type="date" /></F></Row2>
      <Buttons busy={busy} />
    </form></Modal>;
}
export function PaymentForm({ contract }: { contract: Contract }) {
  const { busy, submit } = useSubmit();
  return <Modal title="Record a payment received" sub={`${contract.title} · ${contract.clientName} · ${formatFull(contract.valueMinor, contract.currency)}`}>
    <form onSubmit={(e) => { e.preventDefault(); const v = values(e); void submit(() => api.post(`/contracts/${contract.id}/payments`, { amountMinor: v.amountMinor, currency: contract.currency, receivedOn: v.receivedOn, evidenceRef: v.evidenceRef, note: v.note }), 'Payment recorded: awaiting confirmation'); }}>
      <Row2><F label={`Amount received (${contract.currency})`}><input name="amountMinor" inputMode="numeric" pattern="[0-9,.]*" required /></F><F label="Date received"><input name="receivedOn" type="date" defaultValue={today()} required /></F></Row2>
      <F label="Evidence: bank or receipt reference"><input name="evidenceRef" required placeholder="e.g. bank transfer reference" /></F>
      <F label="Note"><input name="note" /></F>
      <p className="mut" style={{ fontSize: 11 }}>The payment counts as received only after Finance confirms it against the bank record.</p>
      <Buttons busy={busy} label="Record" />
    </form></Modal>;
}
export function ObligationForm({ txn }: { txn: Transaction }) {
  const { busy, submit } = useSubmit();
  return <Modal title={txn.description} sub={`${formatFull(txn.amountMinor, txn.currency)} · ${txn.category}`}>
    <form onSubmit={(e) => { e.preventDefault(); const v = values(e); void submit(() => api.patch(`/transactions/${txn.id}`, { payee: v.payee, ownerUserId: orNull(v.ownerUserId), dueOn: orNull(v.dueOn), status: v.status, reason: v.reason }), 'Saved'); }}>
      <Row2><F label="Payee"><input name="payee" defaultValue={txn.payee} /></F><F label="Owner"><OwnerSelect companyId={txn.companyId} value={txn.ownerUserId} /></F></Row2>
      <Row2><F label="Due"><input name="dueOn" type="date" defaultValue={txn.dueOn ?? ''} /></F><F label="Status"><select name="status" defaultValue={txn.status}><option value="unpaid">Unpaid</option><option value="paid">Paid</option><option value="void">Void (entered in error)</option></select></F></Row2>
      <F label="Reason or payment reference (required when the status changes)"><input name="reason" /></F>
      {txn.note && <p style={{ fontSize: 12, borderLeft: '2px solid var(--warn)', paddingLeft: 9, margin: '4px 0 10px' }}>{txn.note}</p>}
      <Buttons busy={busy} />
    </form></Modal>;
}

// ───────────── people & access (system administrator) ─────────────
const ROLE_NAMES: Record<string, string> = { oversight: 'Portfolio oversight', chairman: 'Chairman / Executive', sysadmin: 'System Administrator', finance: 'Finance', bizdev: 'Business Development', procurement: 'Procurement', operations: 'Operations / Projects', staff: 'General Staff' };
export const roleName = (id: string) => ROLE_NAMES[id] ?? id;
export function InviteForm() {
  const s = useStore(), { busy, submit } = useSubmit();
  return <Modal title="Give someone access" sub="Creates the account and its first role. Then add the same e-mail to the Cloudflare Access policy: that is what lets them sign in.">
    <form onSubmit={(e) => { e.preventDefault(); const v = values(e); void submit(() => api.post('/admin/users', { name: v.name, email: v.email, jobTitle: v.jobTitle, roleId: v.roleId, companyId: orNull(v.companyId) }), 'Account created'); }}>
      <Row2><F label="Full name"><input name="name" required /></F><F label="Work e-mail"><input name="email" type="email" required /></F></Row2>
      <F label="Job title"><input name="jobTitle" /></F>
      <Row2><F label="Role"><select name="roleId" defaultValue="staff">{Object.entries(ROLE_NAMES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></F>
        <F label="Company (blank = whole group: Chairman, Oversight or Administrator)"><select name="companyId" defaultValue={s.company?.id ?? ''}><option value="">Whole group</option>{s.session.companies.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></F></Row2>
      <Buttons busy={busy} label="Create account" />
    </form></Modal>;
}
