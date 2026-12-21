import { useState } from 'react';
import { api, type Deal, type DealCall, type DealStage } from '../api';
import { Empty, F, Kpi, Modal, PersonChip, Row2 } from '../components/ui';
import { Buttons, OwnerSelect, orNull, useSubmit, values } from '../forms';
import { fd, fm, moneyList, today } from '../lib/derive';
import { CURRENCIES, formatFull, sumByCurrency } from '../../shared/money';
import { useStore } from '../store';
import { Desk } from './Desk';

/** Logging a deal: bid creators, and whoever makes the Chairman's call. Mirrors the server rule. */
const canCreate = (s: ReturnType<typeof useStore>, companyId: string) => s.can('opportunity.create', companyId) || s.can('approval.decide', companyId);

export const STAGE_LABEL: Record<DealStage, string> = { new: 'New', talks: 'In talks', due_diligence: 'Due diligence', agreed: 'Agreed', closed: 'Closed', dropped: 'Dropped' };
export const CALL_LABEL: Record<DealCall, string> = { waiting: 'Waiting on the Chairman', taken: 'Taken on', hold: 'On hold', declined: 'Declined' };
const CALL_SHORT: Record<DealCall, string> = { waiting: 'Waiting', taken: 'Taken on', hold: 'On hold', declined: 'Declined' };
const FILTERS: (DealCall | 'all')[] = ['all', 'waiting', 'taken', 'hold', 'declined'];
/** A stored amount back into the figure a person types, e.g. 150050 USD cents → "1500.50". */
const toMajor = (d?: Deal) => {
  if (!d || d.valueMinor === null) return '';
  const exp = CURRENCIES[d.currency as keyof typeof CURRENCIES] ?? 0;
  return exp ? (d.valueMinor / 10 ** exp).toFixed(exp) : String(d.valueMinor);
};

export function Deals() {
  const s = useStore(), { data, scope } = s;
  const [filter, setFilter] = useState<DealCall | 'all'>('all');
  const D = data.deals.filter((d) => scope.companyIds.has(d.companyId));
  const shown = D.filter((d) => filter === 'all' || d.chairmanCall === filter);
  const count = (c: DealCall) => D.filter((d) => d.chairmanCall === c).length;
  const taken = sumByCurrency(D.filter((d) => d.chairmanCall === 'taken').map((d) => ({ amountMinor: d.valueMinor, currency: d.currency })));
  const canLog = s.session.companies.some((co) => scope.companyIds.has(co.id) && canCreate(s, co.id));
  const P = data.projects.filter((p) => (!p.companyId && scope.group) || (p.companyId && scope.companyIds.has(p.companyId)));
  const oversight = s.session.roles.some((r) => r.roleId === 'oversight');
  const desk = <Desk key={scope.group ? 'group' : [...scope.companyIds].join()} />;

  return (
    <div className="view">
      {oversight && desk}
      <div className="head" style={{ marginBottom: 6 }}>
        <h2>Deals</h2>
        <Kpi icon="↘" value={D.length} label="Came in" />
        <Kpi icon="◷" value={count('waiting')} label="Waiting on the Chairman" />
        <Kpi icon="✓" value={count('taken')} label="Taken on" good />
        <Kpi icon="◎" value={moneyList(taken.totals)} label={taken.unrecorded ? `Value taken on · ${taken.unrecorded} without a value` : 'Value taken on'} />
        <div className="grow" />
        {canLog && <button className="btn" onClick={() => s.openModal(<DealForm />)}>＋ Log a deal</button>}
      </div>
      <p className="lede">Every deal across {scope.group ? 'the group' : s.company?.name}: where it came from, where it stands, and the Chairman’s call on it.</p>

      <div className="seg3 dealseg" role="group" aria-label="Filter by the Chairman’s call">
        {FILTERS.map((f) => <button key={f} className={filter === f ? 'on' : ''} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f === 'all' ? 'All' : CALL_SHORT[f]}<em>{f === 'all' ? D.length : count(f)}</em></button>)}
      </div>

      {shown.length ? (
        <div className="panel dealbox">
          <table className="dt2 deals">
            <thead><tr><th>Deal</th>{scope.group && <th>Company</th>}<th>Came in</th><th>Stage</th><th className="r">Value</th><th>Chairman’s call</th><th>Next step</th></tr></thead>
            <tbody>{shown.map((d) => <DealRow key={d.id} d={d} />)}</tbody>
          </table>
        </div>
      ) : <Empty>{D.length ? 'No deals with this call.' : <>No deals logged yet.{canLog ? ' Use “Log a deal” to record the first one: who brought it, what it is worth and what happens next.' : ''}</>}</Empty>}

      {P.length > 0 && <>
        <div className="head" style={{ margin: '22px 0 10px' }}><h2>Strategic initiatives</h2></div>
        <div className="board" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))' }}>
          {P.map((p) => <div key={p.id} className="card" style={{ cursor: 'default' }}><p>{p.title}</p><small>{p.why}</small><div className="ft"><span className="pchip">{p.stage}</span>{p.leadUserId && <PersonChip id={p.leadUserId} />}</div></div>)}
        </div>
      </>}
    </div>
  );
}

function DealRow({ d }: { d: Deal }) {
  const s = useStore(), co = s.companyOf(d.companyId);
  const canEdit = s.can('opportunity.edit', d.companyId), canCall = s.can('approval.decide', d.companyId);
  const edit = () => canEdit && s.openModal(<DealForm deal={d} />);
  return (
    <tr className={canEdit ? 'cl' : ''} onClick={edit} onKeyDown={(e) => e.key === 'Enter' && edit()} tabIndex={canEdit ? 0 : undefined}>
      <td><div className="iv">{d.title}</div>{d.counterpart && <div className="mut sm">{d.counterpart}</div>}</td>
      {s.scope.group && <td><span className="cochip" style={{ ['--c' as string]: co.accent }}>{co.mark}</span></td>}
      <td><div>{fd(d.cameInOn)}</div>{d.source && <div className="mut sm">{d.source}</div>}</td>
      <td><span className={`stg ${d.stage}`}>{STAGE_LABEL[d.stage]}</span></td>
      <td className="r mono" title={d.valueMinor === null ? undefined : formatFull(d.valueMinor, d.currency)}>{d.valueMinor === null ? <span className="mut">—</span> : fm(d.valueMinor, d.currency)}</td>
      <td onClick={(e) => e.stopPropagation()}>
        <span className={`call ${d.chairmanCall}`}>{CALL_SHORT[d.chairmanCall]}</span>
        {d.calledOn && <span className="mut sm"> · {fd(d.calledOn)}</span>}
        {d.chairmanNote && <div className="mut sm callnote">{d.chairmanNote}</div>}
        {canCall && <button className="runb callbtn" onClick={() => s.openModal(<CallForm deal={d} />)}>{d.chairmanCall === 'waiting' ? 'Make the call' : 'Change'}</button>}
      </td>
      <td>{d.nextStep ? <div>{d.nextStep}</div> : <span className="mut">—</span>}{d.ownerUserId && <div className="sm"><PersonChip id={d.ownerUserId} /></div>}</td>
    </tr>
  );
}

export function DealForm({ deal }: { deal?: Deal }) {
  const s = useStore(), { busy, submit } = useSubmit();
  const options = s.session.companies.filter((co) => s.scope.companyIds.has(co.id) && (deal ? s.can('opportunity.edit', co.id) : canCreate(s, co.id)));
  const [companyId, setCompanyId] = useState(deal?.companyId ?? s.company?.id ?? options[0]?.id ?? '');
  const save = (v: Record<string, string>) => {
    const body = { title: v.title, counterpart: v.counterpart, source: v.source, cameInOn: orNull(v.cameInOn), value: orNull(v.value), currency: v.currency, stage: v.stage, nextStep: v.nextStep, ownerUserId: orNull(v.ownerUserId) };
    return deal ? api.patch(`/deals/${deal.id}`, body) : api.post('/deals', { ...body, companyId });
  };
  return <Modal title={deal ? deal.title : 'Log a deal'} sub={deal ? 'Edit what is known. The Chairman’s call is recorded separately.' : 'Record what came in. It waits on the Chairman until he makes the call.'}>
    <form onSubmit={(e) => { e.preventDefault(); void submit(() => save(values(e)), deal ? 'Deal updated' : 'Deal logged'); }}>
      {!deal && <F label="Company"><select value={companyId} onChange={(e) => setCompanyId(e.target.value)} required>{options.map((co) => <option key={co.id} value={co.id}>{co.name}</option>)}</select></F>}
      <F label="What is the deal?"><input name="title" defaultValue={deal?.title} required maxLength={200} placeholder="Supply of …, partnership with …" /></F>
      <Row2>
        <F label="With whom"><input name="counterpart" defaultValue={deal?.counterpart} maxLength={160} /></F>
        <F label="Who brought it in"><input name="source" defaultValue={deal?.source} maxLength={200} placeholder="A person, a referral, a tender" /></F>
      </Row2>
      <Row2>
        <F label="Came in on"><input type="date" name="cameInOn" defaultValue={deal?.cameInOn ?? today()} /></F>
        <F label="Stage"><select name="stage" defaultValue={deal?.stage ?? 'new'}>{Object.entries(STAGE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
      </Row2>
      <Row2>
        <F label="Value (leave blank if unknown)"><input name="value" inputMode="decimal" defaultValue={toMajor(deal)} placeholder="e.g. 250,000,000" /></F>
        <F label="Currency"><select name="currency" defaultValue={deal?.currency ?? 'UGX'}>{Object.keys(CURRENCIES).map((c) => <option key={c}>{c}</option>)}</select></F>
      </Row2>
      <Row2>
        <F label="Next step"><input name="nextStep" defaultValue={deal?.nextStep} maxLength={400} /></F>
        <F label="Owner">{companyId ? <OwnerSelect companyId={companyId} value={deal?.ownerUserId} /> : <select disabled />}</F>
      </Row2>
      <Buttons busy={busy} label={deal ? 'Save' : 'Log the deal'} />
    </form>
  </Modal>;
}

function CallForm({ deal }: { deal: Deal }) {
  const { busy, submit } = useSubmit();
  const [call, setCall] = useState<DealCall>(deal.chairmanCall === 'waiting' ? 'taken' : deal.chairmanCall);
  return <Modal title={`The Chairman’s call: ${deal.title}`} sub="Recorded against your name and dated today. The deal’s owner is told.">
    <form onSubmit={(e) => { e.preventDefault(); void submit(() => api.patch(`/deals/${deal.id}`, { call, callNote: values(e).callNote }), CALL_LABEL[call]); }}>
      <div className="seg3 callpick" role="radiogroup" aria-label="Call">
        {(['taken', 'hold', 'declined', 'waiting'] as DealCall[]).map((c) => <button type="button" key={c} role="radio" aria-checked={call === c} className={call === c ? 'on' : ''} onClick={() => setCall(c)}>{c === 'waiting' ? 'Back to waiting' : CALL_SHORT[c]}</button>)}
      </div>
      <F label={call === 'declined' ? 'Reason' : 'Note (optional)'}><textarea name="callNote" rows={3} maxLength={1000} required={call === 'declined'} defaultValue={deal.chairmanNote} /></F>
      <Buttons busy={busy} label="Record the call" />
    </form>
  </Modal>;
}
