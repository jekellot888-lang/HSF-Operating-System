import { useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { api, type Buyer, type BuyerKind } from '../api';
import { BuyerMark, KIND_LABEL, KIND_PLURAL, buyerKey, loadBuyers, monogram, useBuyers } from '../components/BuyerMark';
import { Empty, F, Modal, Row2 } from '../components/ui';
import { values } from '../forms';
import { ago, fd } from '../lib/derive';
import { stageOf } from '../../shared/rules';
import { useStore } from '../store';

// The buyers register: every ministry, agency, council or institution the companies have bid to or that is
// publishing notices now, with its mark. The list comes from the bids and notices themselves; people only add
// a logo, a short name, the kind of body and a website.

const KINDS: BuyerKind[] = ['ministry', 'agency', 'local', 'institution', 'other'];
const site = (w: string) => (/^https?:\/\//.test(w) ? w : `https://${w}`);

export function Buyers() {
  const s = useStore(), { data, error } = useBuyers(), [q, setQ] = useState(''), [kind, setKind] = useState<BuyerKind | 'all'>('all');
  const inScope = (b: Buyer) => b.companyIds.some((id) => s.scope.companyIds.has(id)) || (b.notices > 0 && !b.bids);
  const all = (data?.buyers ?? []).filter(inScope), needle = q.trim().toLowerCase();
  const shown = all.filter((b) => (kind === 'all' || b.kind === kind) && (!needle || [b.name, b.shortName, b.website].some((x) => x.toLowerCase().includes(needle))));
  const bidding = all.filter((b) => b.bids > 0).length;
  return (
    <div className="view">
      <div className="head" style={{ marginBottom: 6 }}><h2>Buyers</h2></div>
      <p className="lede">The ministries, agencies, councils and institutions the companies bid to, and those publishing notices now. {data ? `${bidding} have received bids; ${all.length - bidding} are only publishing.` : ''}</p>
      <div className="cbar">
        <div className="finder"><input type="search" aria-label="Search buyers" placeholder="Search ministries, agencies or councils" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="seg3" role="group" aria-label="Show">
          {(['all', ...KINDS] as const).filter((k) => k === 'all' || all.some((b) => b.kind === k)).map((k) => <button key={k} type="button" className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}>{k === 'all' ? 'All' : KIND_PLURAL[k]}<em className="segn">{k === 'all' ? all.length : all.filter((b) => b.kind === k).length}</em></button>)}
        </div>
      </div>
      {error && <Empty>{error}</Empty>}
      {!data && !error && <Empty>Loading buyers…</Empty>}
      {data && (shown.length ? <div className="pgrid">{shown.map((b, i) => (
        <button key={b.key} type="button" className="pcard2 conn byc" style={{ '--i': i } as CSSProperties} onClick={() => s.openModal(<BuyerPanel bkey={b.key} />)}>
          <div className="ct"><BuyerMark name={b.name} buyer={b} size={40} /><div className="grow"><b>{b.name}</b><small>{b.fullName ?? KIND_LABEL[b.kind]}{b.fullName ? '' : b.website ? ` · ${b.website.replace(/^https?:\/\//, '')}` : ''}</small></div></div>
          <div className="byc-n">
            <span><b>{b.bids}</b>bids</span><span><b>{b.open}</b>open</span><span><b>{b.won}</b>won</span><span><b>{b.notices}</b>notices now</span>
          </div>
          <div className="pmeta"><span>{b.latestDeadline ? `Latest deadline ${fd(b.latestDeadline)}` : b.recent[0] ? `Notice found ${ago(b.recent[0].seen)}` : ' '}</span>
            <span className="pcos">{b.companyIds.filter((id) => s.scope.companyIds.has(id)).map((id) => { const co = s.companyOf(id); return co ? <span key={id} className="pco"><i style={{ background: co.accent }} />{co.mark}</span> : null; })}</span></div>
        </button>))}</div>
        : <Empty>{needle || kind !== 'all' ? 'No buyer matches.' : 'No buyers yet. They appear here as bids are entered and notices come in.'}</Empty>)}
    </div>
  );
}

function BuyerPanel({ bkey }: { bkey: string }) {
  const s = useStore(), { data } = useBuyers(), b = data?.buyers.find((x) => x.key === bkey), file = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false);
  if (!b) return <Modal title="Buyer"><Empty>This buyer is no longer in your bids or notices.</Empty></Modal>;
  const bids = s.data.opportunities.filter((o) => buyerKey(o.entityName) === bkey && s.scope.companyIds.has(o.companyId)).sort((x, y) => (y.deadlineOn ?? '').localeCompare(x.deadlineOn ?? ''));
  const act = async (fn: () => Promise<unknown>, done: string) => { setBusy(true); const ok = await s.run(fn, done); if (ok) await loadBuyers(); setBusy(false); return ok; };
  const upload = (f?: File) => f && void act(() => api.upload(`/buyers/logo?name=${encodeURIComponent(b.name)}`, f), 'Logo saved').then(() => { if (file.current) file.current.value = ''; });
  const save = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const v = values(e); void act(() => api.patch('/buyers', { name: b.name, ...v }), 'Buyer details saved'); };
  return (
    <Modal wide title={<span className="pp-title"><BuyerMark name={b.name} buyer={b} size={36} />{b.name}</span>} sub={`${b.fullName ? b.fullName + ' · ' : ''}${KIND_LABEL[b.kind]}${b.kindSet ? '' : ' (read from the name)'}`}>
      <div className="pp">
        {data?.canEdit && <section className="byp-brand">
          <h4>Branding</h4>
          <div className="byp-logo">
            <BuyerMark name={b.name} buyer={b} size={72} />
            <div>
              <p className="mut" style={{ fontSize: 12 }}>{b.logo ? 'Logo on file. It replaces the monogram everywhere this buyer appears.' : 'No logo yet: the monogram stands in. Upload the official logo as PNG, JPEG or WebP, up to 2 MB.'}</p>
              <div className="act" style={{ justifyContent: 'flex-start', marginTop: 6 }}>
                <label className="runb pp-up">{b.logo ? 'Replace logo' : '＋ Upload logo'}<input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={busy} onChange={(e) => upload(e.target.files?.[0])} /></label>
                {b.logo && <button className="runb" disabled={busy} onClick={() => void act(() => api.del(`/buyers/logo?name=${encodeURIComponent(b.name)}`), 'Logo removed')}>Remove logo</button>}
              </div>
            </div>
          </div>
          <form onSubmit={save}>
            <Row2>
              <F label="Short name on the mark"><input name="shortName" maxLength={12} defaultValue={b.shortName} placeholder={monogram(b.name)} /></F>
              <F label="Kind of body"><select name="kind" defaultValue={b.kindSet ? b.kind : ''}><option value="">{`Read from the name (${KIND_LABEL[b.kind]})`}</option>{KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></F>
            </Row2>
            <F label="Website"><input name="website" maxLength={200} defaultValue={b.website} placeholder="e.g. health.go.ug" /></F>
            <div className="act"><button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save details'}</button></div>
          </form>
        </section>}
        {!data?.canEdit && b.website && <p><a href={site(b.website)} target="_blank" rel="noopener noreferrer">{b.website}</a></p>}

        <section>
          <h4>Bids to this buyer <em>{bids.length}</em></h4>
          {bids.map((o) => { const co = s.companyOf(o.companyId); return (
            <button key={o.id} type="button" className="pp-file byp-bid" onClick={() => { s.closeModal(); s.open(s.isGroupUser ? 'group' : s.page, 'command', o.id); }}>
              <span className="pco"><i style={{ background: co?.accent }} />{co?.mark}</span>
              <div className="grow"><b>{o.title}</b><small>{stageOf(o.stageId).name}{o.deadlineOn ? ` · deadline ${fd(o.deadlineOn)}` : ''}</small></div>
            </button>); })}
          {!bids.length && <p className="mut pp-none">No bid recorded to this buyer.</p>}
        </section>
        <section>
          <h4>Notices now <em>{b.notices}</em></h4>
          {b.recent.map((n) => <div key={n.id} className="pp-file"><div className="grow"><a href={n.url} target="_blank" rel="noopener noreferrer">{n.title}</a><small>{n.source}{n.deadline ? ` · closes ${fd(n.deadline)}` : ''} · found {ago(n.seen)}</small></div></div>)}
          {!b.recent.length && <p className="mut pp-none">No open notice from this buyer in the sources.</p>}
        </section>
      </div>
      <div className="act"><div className="grow" /><button type="button" className="btn g" onClick={s.closeModal}>Close</button></div>
    </Modal>
  );
}
