import { useEffect, useState, type CSSProperties } from 'react';
import { ApiError, api, type Feed, type Opportunity } from '../api';
import { ago, daysTo, today } from '../lib/derive';
import { financialYear, longDate } from '../lib/fy';
import { useStore } from '../store';
import { BuyerMark, buyerKey, useBuyers } from './BuyerMark';
import { CLOCK_COL, ChartTabs } from './Charts';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthName = (ym: string) => `${MON[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;

// ── the financial year: where today sits in it, and when this year's bids fall due ──
export function FyPanel({ bids, i = 0 }: { bids: Opportunity[]; i?: number }) {
  const fy = financialYear(today()), [hover, setHover] = useState<number | null>(null);
  const inYear = bids.filter((o) => o.deadlineOn && o.deadlineOn.slice(0, 10) >= fy.start && o.deadlineOn.slice(0, 10) <= fy.end);
  const cols = fy.months.map((ym) => { const L = inYear.filter((o) => o.deadlineOn!.startsWith(ym)); return { ym, won: L.filter((o) => o.stageId === 'won').length, lost: L.filter((o) => o.stageId === 'lost').length, open: L.filter((o) => o.stageId !== 'won' && o.stageId !== 'lost').length, n: L.length }; });
  const max = Math.max(1, ...cols.map((c) => c.n)), won = cols.reduce((a, c) => a + c.won, 0), lost = cols.reduce((a, c) => a + c.lost, 0);
  const pct = Math.min(100, (100 * fy.day) / fy.days), cur = fy.months.indexOf(today().slice(0, 7)), h = hover ?? cur;
  const nextQ = fy.quarter < 4 ? fy.months[fy.quarter * 3] : null;
  return (
    <div className="panel ins full fyp" style={{ '--i': i } as CSSProperties}>
      <div className="fyp-head">
        <div>
          <div className="eyebrow">Government of Uganda financial year</div>
          <h3>{fy.label} <span className="pchip">Q{fy.quarter}</span></h3>
          <p className="lede sm" style={{ margin: '4px 0 0' }}>Opened {longDate(fy.start)} · closes {longDate(fy.end)}. Entities spend this year’s budget before it closes; the next budget is read in June.</p>
        </div>
        <div className="fyp-stats">
          <div><b>{fy.day}</b><span>day of {fy.days}</span></div>
          <div><b>{fy.left}</b><span>days to close</span></div>
          <div><b>{inYear.length}</b><span>bids due this year</span></div>
          <div><b>{won}<em> · {lost}</em></b><span>won · lost</span></div>
        </div>
      </div>
      <div className="fyp-chart" onMouseLeave={() => setHover(null)} role="img" aria-label={`${fy.label}: ${inYear.length} bids fall due; ${won} won, ${lost} lost. Today is day ${fy.day} of ${fy.days}.`}>
        <div className="fyp-bars">
          {cols.map((c, k) => (
            <div key={c.ym} className={`fyp-col ${k === cur ? 'now' : ''} ${k < cur ? 'past' : ''} ${hover === k ? 'hov' : ''}`} onMouseEnter={() => setHover(k)}>
              <div className="fyp-stack" style={{ height: `${(100 * c.n) / max}%` }}>
                {c.won > 0 && <i style={{ flex: c.won, background: CLOCK_COL.won }} />}
                {c.lost > 0 && <i style={{ flex: c.lost, background: CLOCK_COL.lost }} />}
                {c.open > 0 && <i style={{ flex: c.open, background: CLOCK_COL.open }} />}
              </div>
              <span className="fyp-m">{MON[+c.ym.slice(5, 7) - 1]}</span>
            </div>))}
        </div>
        <div className="fyp-track"><i style={{ transform: `scaleX(${pct / 100})` }} /><b style={{ left: `${pct}%` }} /></div>
        <div className="fyp-q">{[1, 2, 3, 4].map((q) => <span key={q} className={q === fy.quarter ? 'on' : ''}>Q{q}<small>{['Jul–Sep', 'Oct–Dec', 'Jan–Mar', 'Apr–Jun'][q - 1]}</small></span>)}</div>
      </div>
      <div className="fyp-foot">
        <span className="fyp-read" aria-live="polite">{h >= 0 && h < 12 ? <>{monthName(cols[h].ym)} · <b>{cols[h].n}</b> due{cols[h].won ? ` · ${cols[h].won} won` : ''}{cols[h].lost ? ` · ${cols[h].lost} lost` : ''}{cols[h].open ? ` · ${cols[h].open} open` : ''}</> : ' '}</span>
        <span className="dmx-legend"><span><i style={{ background: CLOCK_COL.open }} />Open or not decided</span><span><i style={{ background: CLOCK_COL.won }} />Awarded</span><span><i style={{ background: CLOCK_COL.lost }} />Lost</span></span>
        {nextQ && <span className="mut">Q{fy.quarter + 1} starts 1 {MON[+nextQ.slice(5, 7) - 1]}</span>}
      </div>
      <div className="sr-only"><table><caption>Bids due by month, {fy.label}</caption><thead><tr><th>Month</th><th>Due</th><th>Won</th><th>Lost</th><th>Open</th></tr></thead>
        <tbody>{cols.map((c) => <tr key={c.ym}><td>{monthName(c.ym)}</td><td>{c.n}</td><td>{c.won}</td><td>{c.lost}</td><td>{c.open}</td></tr>)}</tbody></table></div>
    </div>
  );
}

// ── the bids feed: what the sources brought in over the last fortnight ──
const FEED_TABS = [{ key: 'all', label: 'All new' }, { key: 'match', label: 'Matched' }, { key: 'soon', label: 'Closing soon' }];
const SOURCE_NOTE: Record<string, string> = { PPDA: 'Public bid notices', 'eGP 2.0': 'Supplier alerts by email', 'Daily Monitor': 'Newspaper headlines', 'New Vision': 'Newspaper headlines' };

export function FeedPanels({ i = 0 }: { i?: number }) {
  const s = useStore(), { byKey } = useBuyers(), [feed, setFeed] = useState<Feed | null>(null), [error, setError] = useState(''), [tab, setTab] = useState('all'), [busy, setBusy] = useState(false);
  useEffect(() => { let on = true; api.get<Feed>('/feed').then((f) => on && (setFeed(f), setError('')), (e) => on && setError(e instanceof ApiError ? e.message : 'Could not load the feed.')); return () => { on = false; }; }, [s.data.cursor]);
  const canCheck = ['opportunity.create', 'approval.decide', 'system.admin'].some((p) => s.session.companies.some((co) => s.can(p, co.id)));
  const N = (feed?.notices ?? []).filter((n) => !n.matches.length || n.matches.some((m) => s.scope.companyIds.has(m.companyId)) || s.scope.group);
  const shown = (tab === 'match' ? N.filter((n) => n.matches.some((m) => s.scope.companyIds.has(m.companyId))) : tab === 'soon' ? N.filter((n) => n.deadline && daysTo(n.deadline) <= 14).sort((a, b) => a.deadline!.localeCompare(b.deadline!)) : N).slice(0, 8);
  const check = async () => { setBusy(true); await s.run(() => api.post('/intake/scan'), 'Sources checked'); setBusy(false); };
  return <>
    <div className="panel ins wide feedp" style={{ '--i': i } as CSSProperties} id="feed">
      <div className="ph"><div><div className="eyebrow">Bids coming out · last 14 days</div><h3>New tender notices</h3></div><span className="pchip">{N.length}</span></div>
      <ChartTabs label="Show" tabs={FEED_TABS} value={tab} onChange={setTab} />
      {error && <p className="mut" style={{ fontSize: 12 }}>{error}</p>}
      {!feed && !error && <p className="mut" style={{ fontSize: 12, padding: '20px 0' }}>Loading the feed…</p>}
      {feed && (shown.length ? <ul className="fdl">{shown.map((n) => {
        const d = n.deadline ? daysTo(n.deadline) : null, mine = n.matches.filter((m) => s.scope.companyIds.has(m.companyId));
        return <li key={n.id} className="fdi">
          {n.buyer ? <BuyerMark name={n.buyer} buyer={byKey.get(buyerKey(n.buyer))} /> : <span className="bmark unknown" title="Buyer to verify" aria-hidden="true">?</span>}
          <div className="fdi-main">
            <a href={n.url} target="_blank" rel="noopener noreferrer">{n.title}</a>
            <small>{n.buyer || 'Buyer to verify'} · {n.source} · {n.published ? `published ${n.published}` : `found ${ago(n.seen)}`}</small>
            {mine.length > 0 && <span className="fdi-m">{mine.map((m) => { const co = s.companyOf(m.companyId); return <span key={m.companyId} className="pco" title={m.reason}><i style={{ background: co?.accent }} />{co?.mark}</span>; })}</span>}
          </div>
          <span className={`fdi-d ${d !== null && d <= 7 ? 'soon' : ''}`}>{n.deadline ? <><b>{d}d</b>{n.deadline.slice(5).replace('-', '/')}</> : <small>Date to verify</small>}</span>
        </li>; })}</ul>
        : <p className="mut" style={{ fontSize: 12, padding: '20px 0' }}>{tab === 'all' ? 'No new notices in the last fortnight. The morning sweep checks every source at 06:00.' : tab === 'match' ? 'No new notice matched your companies’ keywords.' : 'Nothing new closes in the next two weeks.'}</p>)}
      <div className="fdl-foot"><button className="cgo" onClick={() => s.go('market')}>Open tender watch<span aria-hidden="true">›</span></button></div>
    </div>
    <div className="panel ins srcp" style={{ '--i': i + 1 } as CSSProperties}>
      <div className="ph"><div><div className="eyebrow">Every morning at 06:00</div><h3>Source sweep</h3></div></div>
      <ul className="srcl">{(feed?.sources.length ? feed.sources : Object.keys(SOURCE_NOTE).map((source) => ({ source, checked: null, state: 'waiting', scanned: 0, accepted: 0, detail: '' }))).map((x) => {
        const stale = x.checked && Date.now() - Date.parse(x.checked) > 26 * 3600e3, ok = ['ok', 'partial'].includes(x.state) && !stale;
        const label = x.state === 'waiting' ? 'Not run yet' : x.state === 'disconnected' ? 'Not connected' : stale ? 'Stale' : ok ? `${x.accepted} kept of ${x.scanned}` : 'Check failed';
        return <li key={x.source}><span className={`cstate ${ok ? 'ok' : x.state === 'waiting' ? 'idle' : 'warn'}`}><i aria-hidden="true" /></span><div><b>{x.source}</b><small>{x.detail || SOURCE_NOTE[x.source] || 'Notices'}</small></div><span className="srcl-r">{label}{x.checked && <small>{ago(x.checked)}</small>}</span></li>; })}</ul>
      <p className="lede sm" style={{ margin: '10px 0 0' }}>{feed?.morningAt ? `Last morning brief ${ago(feed.morningAt)}.` : 'No morning brief yet.'} Sources are also checked every hour once the system is live.</p>
      {canCheck && <button className="runb" style={{ marginTop: 10 }} disabled={busy} onClick={() => void check()}>{busy ? 'Checking every source…' : 'Check every source now'}</button>}
    </div>
  </>;
}
