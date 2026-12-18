import { useState } from 'react';
import type { Opportunity } from '../api';
import { Avatar, Dpill, Kpi, RiskBar, Unverified, c } from '../components/ui';
import { BidForm, useStageMove } from '../forms';
import { HC, HL, PSTEPS, RANK, checklist, clocks, fd, fm, health, inScope, isOpen, moneyList, numbers, processIndex, riskLabel, riskOf } from '../lib/derive';
import { sumByCurrency } from '../../shared/money';
import { METHODS, STAGES, TYPE_SHORT, canTransition, stageOf } from '../../shared/rules';
import { useStore } from '../store';

const REQ_BAR: Record<string, string> = { verified: '#3ecf8e', not_required: 'rgba(255,255,255,.2)', uploaded: '#7fb0ff', under_review: '#7fb0ff', required: 'rgba(255,255,255,.14)', missing: '#e5484d', rejected: '#e5484d', expired: '#e5484d' };

export function Pipeline() {
  const s = useStore(), move = useStageMove(), { data, scope } = s;
  const [q, setQ] = useState(''), [mode, setMode] = useState<'board' | 'process'>('board'), [over, setOver] = useState<string | null>(null), [dragging, setDragging] = useState<Opportunity | null>(null);
  const n = numbers(data, scope), canCreate = s.session.companies.some((co) => scope.companyIds.has(co.id) && s.can('opportunity.create', co.id));
  const match = (o: Opportunity) => inScope(scope, o) && (!q || (o.title + o.entityName + o.procurementRef + o.location + o.code).toLowerCase().includes(q.toLowerCase()));
  const bids = data.opportunities.filter(match);
  const openDetail = (o: Opportunity) => s.open(s.company ? s.company.id : o.companyId, 'command', o.id);
  return (
    <div className="view">
      <div className="head" style={{ marginBottom: 12 }}>
        <h2>Bids pipeline</h2>
        <div className="seg3"><button className={mode === 'board' ? 'on' : ''} onClick={() => setMode('board')}>Board</button><button className={mode === 'process' ? 'on' : ''} onClick={() => setMode('process')}>PPDA process</button></div>
        <Kpi icon="◎" value={moneyList(n.pipeline.totals)} label={n.pipeline.unrecorded ? `Open pipeline · ${n.pipeline.unrecorded} without a value` : 'Open pipeline'} good />
        <Kpi icon="↗" value={moneyList(n.weighted.totals)} label="Weighted forecast" />
        <Kpi icon="▦" value={n.due30} label="Closing in 30 days" />
        <Kpi icon="?" value={n.statusUnknown} label="Deadline passed, status unknown" />
        <div className="grow" />
        <div className="f" style={{ margin: 0 }}><input aria-label="Filter bids" placeholder="Filter bids…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {canCreate && <button className="btn" onClick={() => s.openModal(<BidForm />)}>＋ New opportunity</button>}
      </div>
      {mode === 'board' ? <>
        <p className="mut" style={{ marginBottom: 10, fontSize: 11.5 }}>Drag a card to the next stage, or click it for the detail. Each move is checked by the server and recorded with your name. The strip on a card is its document checklist: it changes only when someone updates a document.</p>
        <div className="board">
          {STAGES.map((st) => { const B = bids.filter((o) => o.stageId === st.id), tot = sumByCurrency(B.map((o) => ({ amountMinor: o.estimatedValueMinor, currency: o.currency })));
            const allowed = dragging ? canTransition(dragging.stageId, st.id) : false;
            return (
              <div key={st.id} className={`col ${over === st.id && allowed ? 'over' : ''}`} style={dragging && !allowed && dragging.stageId !== st.id ? { opacity: 0.45 } : undefined}
                onDragOver={(e) => { if (allowed) { e.preventDefault(); setOver(st.id); } }} onDragLeave={() => setOver(null)}
                onDrop={(e) => { e.preventDefault(); setOver(null); const o = dragging; setDragging(null); if (o && allowed) void move(o, st.id); }}>
                <h4><span className="bar3" style={c(st.color)} />{st.name}<em>{B.length}</em></h4>
                <div className="sum">{moneyList(tot.totals)}{st.weightBp > 0 && st.weightBp < 10000 ? ` · ${st.weightBp / 100}% odds` : ''}</div>
                {B.map((o, i) => { const h = health(o), ck = checklist(data, o), movable = s.can('opportunity.move', o.companyId) && isOpen(o);
                  return (
                    <div key={o.id} className="card" draggable={movable} style={c(st.color, { animationDelay: `${i * 50}ms`, cursor: movable ? 'grab' : 'pointer' })} onDragStart={() => setDragging(o)} onDragEnd={() => { setDragging(null); setOver(null); }}
                      onClick={() => openDetail(o)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && openDetail(o)}>
                      <small>▦ {fd(o.deadlineOn)} · {TYPE_SHORT[o.procurementType]} · {o.code}</small><p>{o.title}</p><small>{o.entityName}{scope.group ? ` · ${s.companyOf(o.companyId).mark}` : ''}</small>
                      {isOpen(o) && ck.all.length > 0 && <div style={{ display: 'flex', gap: 2, marginTop: 8 }} title={ck.reported ? `${ck.done} of ${ck.needed.length} documents verified` : 'Checklist not started'}>{ck.all.map((r) => <span key={r.id} style={{ flex: 1, height: 4, borderRadius: 1, background: REQ_BAR[r.status] }} />)}</div>}
                      <div className="ft"><b>{o.estimatedValueMinor === null ? <span className="mut" style={{ fontWeight: 400 }}>No value</span> : fm(o.estimatedValueMinor, o.currency)}</b><span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>{h !== 'ok' && <span className={`rchip ${h === 'warn' ? 'w' : ''}`}>{HL[h]}</span>}{s.person(o.ownerUserId) ? <Avatar initials={s.person(o.ownerUserId)!.initials} small /> : <span className="dpill dn" style={{ fontSize: 9.5 }}>no owner</span>}</span></div>
                    </div>); })}
              </div>); })}
        </div>
      </> : (
        <div className="panel" style={{ padding: '6px 6px 2px', overflowX: 'auto' }}>
          <table className="dt2" style={{ minWidth: 900 }}><thead><tr><th>Tender</th><th>Method</th><th style={{ minWidth: 300 }}><div style={{ display: 'grid', gridTemplateColumns: 'repeat(10,1fr)' }}>{PSTEPS.map((p) => <span key={p[0]} style={{ textAlign: 'center' }}>{p[1]}</span>)}</div></th><th>Next clock</th><th style={{ width: 120 }}>Risk</th></tr></thead><tbody>
            {bids.slice().sort((a, b) => processIndex(b) - processIndex(a) || (a.deadlineOn ?? '9').localeCompare(b.deadlineOn ?? '9')).map((o, j) => { const k = processIndex(o), lost = o.stageId === 'lost', ck = clocks(o).sort((a, b) => RANK[b.level] - RANK[a.level])[0], r = riskOf(data, o);
              return (
                <tr key={o.id} className="cl" style={{ animation: `up .4s ${j * 30}ms backwards` }} onClick={() => openDetail(o)}>
                  <td style={{ maxWidth: 280 }}><div className="iv" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{o.title}</div><div className="mut" style={{ fontSize: 10.8 }}>{o.entityName} · <span style={{ color: stageOf(o.stageId).color }}>{stageOf(o.stageId).name}</span> <Unverified status={o.dataStatus} /></div></td>
                  <td><span className="pchip mono" title={(METHODS[o.method] ?? METHODS.UNK)[0]}>{o.method}</span></td>
                  <td><div className="subm" style={c(s.companyOf(o.companyId).accent, { padding: '0 4%' })}>{PSTEPS.map((p, i) => <span key={p[0]} style={{ display: 'contents' }}><i className={lost && i === k ? 'x' : i < k ? 'd' : i === k ? 'cur' : ''} />{i < 9 && <s className={i < k ? 'd' : ''} />}</span>)}</div></td>
                  <td style={{ maxWidth: 220 }}>{ck ? <><Dpill level={ck.level}>{ck.value}</Dpill> <span className="mut" style={{ fontSize: 11 }}>{ck.title}</span></> : <span className="mut">—</span>}</td>
                  <td>{r !== null ? <><RiskBar r={r} small /><div className="mut mono" style={{ fontSize: 9.5, marginTop: 4 }}>{r} · {riskLabel(r)}</div></> : <span className="mut">closed</span>}</td>
                </tr>); })}
          </tbody></table>
          {!bids.length && <div className="empty">No bids match.</div>}
        </div>)}
      <p className="note" style={{ marginTop: 10, color: HC.warn }}>{n.statusUnknown > 0 && `${n.statusUnknown} bid${n.statusUnknown === 1 ? ' is' : 's are'} past the closing date with no submitted / not submitted status. Move each one to Submitted, or record it as lost with the reason.`}</p>
    </div>
  );
}
