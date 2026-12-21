import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type FormEvent } from 'react';
import { ApiError, api, type Directory, type MailProvider, type Mailbox, type Party, type PartyKind, type PartyPerson } from '../api';
import { Empty, F, Modal, Row2 } from '../components/ui';
import { Buttons, useSubmit, values } from '../forms';
import { ago } from '../lib/derive';
import { useStore } from '../store';

// The contacts pad: suppliers, partners, distributors and the rest, each with a profile, the people we deal
// with there, the portfolio companies that work with them, and their catalogue. Below it, the register of the
// portfolio companies' own mailboxes (Microsoft 365 / Exchange; domains on cPanel).

export const KIND_LABEL: Record<PartyKind, string> = { supplier: 'Supplier', partner: 'Partner', distributor: 'Distributor', client: 'Client', advisor: 'Adviser', other: 'Other' };
const KINDS = Object.keys(KIND_LABEL) as PartyKind[];
const PROVIDER_LABEL: Record<MailProvider, string> = { exchange: 'Microsoft 365', cpanel: 'cPanel mail', google: 'Google Workspace', other: 'Other' };
const ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.csv,.xlsx,.xls,.docx,.doc,.pptx';

// One shared copy of the directory, so the page and the panel opened over it stay in step.
let dir: Directory | null = null, dirError = '';
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
export async function loadDirectory() {
  try { dir = await api.get<Directory>('/directory'); dirError = ''; } catch (e) { dirError = e instanceof ApiError ? e.message : 'Could not load contacts.'; }
  emit();
}
function useDirectory() {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => dir, () => dir);
}

const size = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const initials = (name: string) => name.replace(/\b(ltd|limited|co|company|inc|the|and|&)\b/gi, '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || name.slice(0, 2).toUpperCase();
const realContact = (p?: { website: string; email: string; phone: string }) => (p ? [/^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+\/?$/i.test(p.website) ? p.website.replace(/^https?:\/\//, '') : '', /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email) ? p.email : '', /^[+\d][\d\s()-]{6,}$/.test(p.phone) ? p.phone : ''].filter(Boolean) : []);
const site = (w: string) => (/^https?:\/\//.test(w) ? w : `https://${w}`);

export function Contacts() {
  const s = useStore(), { scope } = s, d = useDirectory();
  const [q, setQ] = useState(''), [kind, setKind] = useState<PartyKind | 'all'>('all'), [archived, setArchived] = useState(false);
  useEffect(() => { void loadDirectory(); }, []);
  const cos = s.session.companies.filter((co) => scope.companyIds.has(co.id));
  const inScope = (p: Party) => p.companyIds.some((co) => scope.companyIds.has(co));
  const all = (d?.parties ?? []).filter(inScope), live = all.filter((p) => p.status === 'active');
  const needle = q.trim().toLowerCase();
  const hit = (p: Party) => !needle || [p.name, p.summary, p.offers, p.location, p.email, p.phone, ...p.people.flatMap((x) => [x.name, x.role, x.email, x.phone])].some((x) => x.toLowerCase().includes(needle));
  const shown = (archived ? all.filter((p) => p.status === 'archived') : live).filter((p) => (kind === 'all' || p.kind === kind) && hit(p));
  const canAdd = (d?.editCompanyIds ?? []).some((co) => scope.companyIds.has(co));
  const mailboxes = (d?.mailboxes ?? []).filter((m) => scope.companyIds.has(m.companyId));
  const canMail = (d?.mailCompanyIds ?? []).some((co) => scope.companyIds.has(co));

  return (
    <div className="view">
      <div className="head" style={{ marginBottom: 6 }}>
        <h2>Contacts</h2>
        <div className="grow" />
        {canAdd && <button className="btn" onClick={() => s.openModal(<PartyForm />)}>＋ Add an organisation</button>}
      </div>
      <p className="lede">Suppliers, partners and distributors across the portfolio, with the people we deal with, the companies that work with them, and their catalogues.</p>

      <div className="cbar">
        <div className="finder"><input type="search" aria-label="Search contacts" placeholder="Search names, products, people, emails or numbers" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="seg3" role="group" aria-label="Show">
          {(['all', ...KINDS] as const).filter((k) => k === 'all' || live.some((p) => p.kind === k) || k === 'supplier' || k === 'partner' || k === 'distributor').map((k) => {
            const n = k === 'all' ? live.length : live.filter((p) => p.kind === k).length;
            return <button key={k} type="button" className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}>{k === 'all' ? 'All' : `${KIND_LABEL[k]}s`}<em className="segn">{n}</em></button>;
          })}
        </div>
      </div>

      {dirError && <Empty>{dirError}</Empty>}
      {!d && !dirError && <Empty>Loading contacts…</Empty>}
      {d && <>
        {shown.length ? <div className="pgrid">{shown.map((p, i) => <PartyCard key={p.id} p={p} i={i} />)}</div>
          : <div className="conn ghost pempty">
            <p>{needle || kind !== 'all' ? 'Nothing matches.' : archived ? 'Nothing archived.' : 'No contacts yet.'}</p>
            <small>{canAdd && !needle && !archived ? 'Add the suppliers, partners and distributors each company works with. Each gets a profile, its people and a space for its catalogue.' : ' '}</small>
            {canAdd && !needle && !archived && <button className="cgo" onClick={() => s.openModal(<PartyForm />)}>Add the first one<span aria-hidden="true">›</span></button>}
          </div>}
        {all.some((p) => p.status === 'archived') && <button className="linkb" onClick={() => setArchived(!archived)}>{archived ? '← Back to current contacts' : `Show archived (${all.filter((p) => p.status === 'archived').length})`}</button>}

        <section className="csec" style={{ marginTop: 26 }}>
          <h3 className="grouphd">Company mailboxes <em>{mailboxes.length}</em><span>Each company’s addresses, and whether Microsoft 365 answers for them</span></h3>
          <ExchangeCard ready={d.exchange.ready} missing={d.exchange.missing} />
          <div className="mbx">
            {cos.map((co) => {
              const M = mailboxes.filter((m) => m.companyId === co.id), pub = realContact(s.data.profiles.find((x) => x.companyId === co.id)), manage = d.mailCompanyIds.includes(co.id);
              return (
                <div key={co.id} className="mbx-co">
                  <div className="mbx-hd">
                    <span className="mbx-dot" style={{ background: co.accent }} />
                    <b>{co.name}</b>
                    {pub.length > 0 && <span className="mbx-pub">{pub.join(' · ')}</span>}
                    {manage && <button className="runb" onClick={() => s.openModal(<MailboxForm companyId={co.id} />)}>＋ Mailbox</button>}
                  </div>
                  {M.length ? M.map((m) => <MailboxRow key={m.id} m={m} manage={manage} ready={d.exchange.ready} />) : <p className="mut mbx-none">No mailbox recorded.</p>}
                </div>);
            })}
          </div>
          {!canMail && <p className="lede sm" style={{ marginTop: 8 }}>The Chairman or a system administrator adds and checks mailboxes.</p>}
        </section>
      </>}
    </div>
  );
}

function CompanyChips({ ids }: { ids: string[] }) {
  const s = useStore();
  return <span className="pcos">{ids.map((id) => { const co = s.session.companies.find((c) => c.id === id); return co ? <span key={id} className="pco" title={co.name}><i style={{ background: co.accent }} />{co.mark || co.name}</span> : null; })}</span>;
}

function PartyCard({ p, i }: { p: Party; i: number }) {
  const s = useStore();
  return (
    <button type="button" className={`pcard2 conn ${p.status === 'archived' ? 'is-off' : ''}`} style={{ '--i': i } as CSSProperties} onClick={() => s.openModal(<PartyPanel id={p.id} />)}>
      <div className="ct">
        <span className="cmark" aria-hidden="true">{initials(p.name)}</span>
        <div className="grow"><b>{p.name}<span className={`pkind k-${p.kind}`}>{KIND_LABEL[p.kind]}</span></b><small>{p.location || 'Location not recorded'}</small></div>
      </div>
      <p className="cnote pclamp">{p.summary || p.offers || 'No profile written yet.'}</p>
      <div className="pmeta">
        <span>{p.people.length} {p.people.length === 1 ? 'person' : 'people'}</span>
        <span>{p.files.length ? `${p.files.length} catalogue file${p.files.length === 1 ? '' : 's'}` : 'No catalogue'}</span>
        <CompanyChips ids={p.companyIds} />
      </div>
    </button>
  );
}

// ── the panel for one organisation ──
function PartyPanel({ id }: { id: string }) {
  const s = useStore(), d = useDirectory(), p = d?.parties.find((x) => x.id === id);
  const [adding, setAdding] = useState(false), [uploading, setUploading] = useState(''), file = useRef<HTMLInputElement>(null);
  if (!p) return <Modal title="Contact"><Empty>This contact is no longer available.</Empty></Modal>;
  const act = async (fn: () => Promise<unknown>, done: string) => { const ok = await s.run(fn, done); if (ok) await loadDirectory(); return ok; };
  const upload = async (files: FileList | null) => {
    for (const f of Array.from(files ?? [])) {
      setUploading(f.name);
      await act(() => api.upload(`/directory/parties/${p.id}/files?name=${encodeURIComponent(f.name)}`, f), `${f.name} added to the catalogue`);
    }
    setUploading(''); if (file.current) file.current.value = '';
  };
  return (
    <Modal wide title={<span className="pp-title"><span className="cmark" aria-hidden="true">{initials(p.name)}</span>{p.name}<span className={`pkind k-${p.kind}`}>{KIND_LABEL[p.kind]}</span></span>} sub={[p.location, p.status === 'archived' ? 'Archived' : ''].filter(Boolean).join(' · ') || undefined}>
      <div className="pp">
        <section className="pp-prof">
          <h4>Profile</h4>
          {p.summary ? <p>{p.summary}</p> : <p className="mut">No profile written yet.</p>}
          {p.offers && <><h5>What they supply</h5><p>{p.offers}</p></>}
          <dl className="pp-dl">
            {p.website && <><dt>Website</dt><dd><a href={site(p.website)} target="_blank" rel="noopener noreferrer">{p.website.replace(/^https?:\/\//, '')}</a></dd></>}
            {p.email && <><dt>Email</dt><dd><a href={`mailto:${p.email}`}>{p.email}</a></dd></>}
            {p.phone && <><dt>Phone</dt><dd><a href={`tel:${p.phone.replace(/[^\d+]/g, '')}`}>{p.phone}</a></dd></>}
            <dt>Works with</dt><dd><CompanyChips ids={p.companyIds} /></dd>
          </dl>
          {p.notes && <><h5>Notes</h5><p className="mut">{p.notes}</p></>}
        </section>

        <section>
          <h4>People <em>{p.people.length}</em>{p.canEdit && !adding && <button className="runb" onClick={() => setAdding(true)}>＋ Person</button>}</h4>
          {p.people.map((x) => <PersonRow key={x.id} x={x} canEdit={p.canEdit} act={act} />)}
          {adding && <PersonForm onCancel={() => setAdding(false)} onSave={async (v) => { if (await act(() => api.post(`/directory/parties/${p.id}/people`, v), `${v.name} added`)) setAdding(false); }} />}
          {!p.people.length && !adding && <p className="mut pp-none">No one recorded yet.</p>}
        </section>

        <section>
          <h4>Catalogue <em>{p.files.length}</em>
            {p.canEdit && <label className="runb pp-up">{uploading ? `Uploading ${uploading}…` : '＋ Upload'}<input ref={file} type="file" accept={ACCEPT} multiple hidden disabled={!!uploading} onChange={(e) => void upload(e.target.files)} /></label>}
          </h4>
          {p.files.map((f) => (
            <div key={f.id} className="pp-file">
              <span className="pp-ext">{(f.name.split('.').pop() ?? '').slice(0, 4).toUpperCase()}</span>
              <div className="grow"><a href={`/api/directory/files/${f.id}`} target="_blank" rel="noopener">{f.name}</a><small>{size(f.sizeBytes)} · added {ago(f.createdAt)}</small></div>
              <a className="runb" href={`/api/directory/files/${f.id}?download=1`}>Download</a>
              {p.canEdit && <button className="runb" onClick={() => void act(() => api.del(`/directory/files/${f.id}`), `${f.name} removed`)}>Remove</button>}
            </div>))}
          {!p.files.length && <p className="mut pp-none">{p.canEdit ? 'Upload price lists, brochures or product sheets: PDF, pictures, Word, Excel, PowerPoint or CSV, up to 25 MB each.' : 'No catalogue on file.'}</p>}
        </section>
      </div>
      <div className="act">
        {p.canEdit && <button type="button" className="btn g" onClick={() => void act(() => api.patch(`/directory/parties/${p.id}`, { status: p.status === 'active' ? 'archived' : 'active' }), p.status === 'active' ? 'Archived' : 'Restored')}>{p.status === 'active' ? 'Archive' : 'Restore'}</button>}
        <div className="grow" />
        <button type="button" className="btn g" onClick={s.closeModal}>Close</button>
        {p.canEdit && <button type="button" className="btn" onClick={() => s.openModal(<PartyForm p={p} />)}>Edit profile</button>}
      </div>
    </Modal>
  );
}

function PersonRow({ x, canEdit, act }: { x: PartyPerson; canEdit: boolean; act: (fn: () => Promise<unknown>, done: string) => Promise<boolean> }) {
  const [edit, setEdit] = useState(false);
  if (edit) return <PersonForm x={x} onCancel={() => setEdit(false)} onSave={async (v) => { if (await act(() => api.patch(`/directory/people/${x.id}`, v), 'Saved')) setEdit(false); }} />;
  return (
    <div className="pp-person">
      <span className="av s">{x.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()}</span>
      <div className="grow"><b>{x.name}</b><small>{x.role || 'Role not recorded'}</small></div>
      <div className="pp-reach">{x.email && <a href={`mailto:${x.email}`}>{x.email}</a>}{x.phone && <a href={`tel:${x.phone.replace(/[^\d+]/g, '')}`}>{x.phone}</a>}</div>
      {canEdit && <span className="pp-acts"><button className="runb" onClick={() => setEdit(true)}>Edit</button><button className="runb" onClick={() => void act(() => api.del(`/directory/people/${x.id}`), `${x.name} removed`)}>Remove</button></span>}
    </div>
  );
}

function PersonForm({ x, onSave, onCancel }: { x?: PartyPerson; onSave: (v: Record<string, string>) => Promise<void>; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <form className="pp-pform" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onSave(values(e)); setBusy(false); }}>
      <Row2><F label="Name"><input name="name" defaultValue={x?.name} required maxLength={120} autoFocus /></F><F label="Role"><input name="role" defaultValue={x?.role} maxLength={120} placeholder="e.g. Sales manager" /></F></Row2>
      <Row2><F label="Email"><input name="email" type="email" defaultValue={x?.email} maxLength={160} /></F><F label="Phone"><input name="phone" type="tel" defaultValue={x?.phone} maxLength={40} placeholder="+256 …" /></F></Row2>
      <div className="act"><button type="button" className="btn g" onClick={onCancel}>Cancel</button><button className="btn" disabled={busy}>{busy ? 'Saving…' : x ? 'Save' : 'Add person'}</button></div>
    </form>
  );
}

// ── adding and editing an organisation ──
function PartyForm({ p }: { p?: Party }) {
  const s = useStore(), d = useDirectory(), [busy, setBusy] = useState(false);
  const editable = s.session.companies.filter((co) => d?.editCompanyIds.includes(co.id));
  const fixed = p ? p.companyIds.filter((id) => !d?.editCompanyIds.includes(id)) : [];
  const [cos, setCos] = useState<string[]>(p?.companyIds ?? (s.scope.group ? [] : [...s.scope.companyIds].filter((id) => d?.editCompanyIds.includes(id))));
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!cos.length) { s.toast('Choose at least one company that works with them.'); return; }
    const v = values(e), body = { ...v, companyIds: cos };
    setBusy(true);
    let newId = '';
    const ok = await s.run(async () => { if (p) await api.patch(`/directory/parties/${p.id}`, body); else newId = (await api.post<{ id: string }>('/directory/parties', body)).id; }, p ? 'Profile saved' : `${v.name} added to contacts`);
    setBusy(false);
    if (ok) { await loadDirectory(); s.openModal(<PartyPanel id={p?.id ?? newId} />); }
  };
  return (
    <Modal wide title={p ? `Edit ${p.name}` : 'Add an organisation'} sub="A supplier, partner, distributor or anyone else the companies deal with.">
      <form onSubmit={submit}>
        <Row2>
          <F label="Name"><input name="name" defaultValue={p?.name} required maxLength={160} placeholder="e.g. Kampala Cables Ltd" /></F>
          <F label="Type"><select name="kind" defaultValue={p?.kind ?? 'supplier'}>{KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></F>
        </Row2>
        <div className="f"><span className="flab">Works with</span>
          <div className="pcos-pick">{editable.map((co) => { const on = cos.includes(co.id); return <button type="button" key={co.id} className={on ? 'on' : ''} aria-pressed={on} onClick={() => setCos(on ? cos.filter((x) => x !== co.id) : [...cos, co.id])}><i style={{ background: co.accent }} />{co.name}</button>; })}</div>
          {fixed.length > 0 && <small className="mut">Also linked to {fixed.length} compan{fixed.length === 1 ? 'y' : 'ies'} you cannot change.</small>}
        </div>
        <F label="Profile: who they are and what they do"><textarea name="summary" rows={3} defaultValue={p?.summary} maxLength={2000} /></F>
        <F label="What they supply (products, brands, services)"><textarea name="offers" rows={2} defaultValue={p?.offers} maxLength={2000} /></F>
        <Row2>
          <F label="Location"><input name="location" defaultValue={p?.location} maxLength={160} placeholder="e.g. Industrial Area, Kampala" /></F>
          <F label="Website"><input name="website" defaultValue={p?.website} maxLength={200} placeholder="example.co.ug" /></F>
        </Row2>
        <Row2>
          <F label="Main email"><input name="email" type="email" defaultValue={p?.email} maxLength={160} /></F>
          <F label="Main phone"><input name="phone" type="tel" defaultValue={p?.phone} maxLength={40} placeholder="+256 …" /></F>
        </Row2>
        <F label="Notes (optional)"><textarea name="notes" rows={2} defaultValue={p?.notes} maxLength={2000} /></F>
        <Buttons busy={busy} label={p ? 'Save profile' : 'Add organisation'} extra={p ? <button type="button" className="btn g" onClick={() => s.openModal(<PartyPanel id={p.id} />)}>Back</button> : undefined} />
      </form>
    </Modal>
  );
}

// ── mailboxes ──
function ExchangeCard({ ready, missing }: { ready: boolean; missing: string[] }) {
  const [open, setOpen] = useState(false);
  if (ready) return <div className="xcard ok"><span className="cstate ok"><i aria-hidden="true" />Connected</span><p>Microsoft 365 is connected. Check any Exchange mailbox below to confirm it answers.</p></div>;
  return (
    <div className="xcard">
      <div className="xcard-hd"><span className="cstate warn"><i aria-hidden="true" />Not connected</span><b>Connect Microsoft 365 mail</b><button className="runb" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide steps' : 'Show steps'}</button></div>
      {open && <ol className="xsteps">
        <li>In the Microsoft Entra admin centre, register an app for HSF Group OS (single tenant).</li>
        <li>Under API permissions, add the Microsoft Graph <b>application</b> permission <code>Mail.ReadBasic.All</code>, then grant admin consent. To keep it to these mailboxes only, add an Exchange application access policy for them.</li>
        <li>Create a client secret, then store the three values as Worker secrets. Nothing is pasted into this app.
          {missing.map((k) => <Cmd key={k} cmd={`npx wrangler secret put ${k}`} />)}
        </li>
        <li>The domains stay on cPanel. As long as each domain’s MX record points at Microsoft 365, nothing there needs to change.</li>
      </ol>}
      <p className="lede sm" style={{ margin: '8px 0 0' }}>A check confirms the mailbox answers and counts unread mail. It does not read any message.</p>
    </div>
  );
}

function Cmd({ cmd }: { cmd: string }) {
  const [copied, setCopied] = useState(false);
  return <div className="ccmd"><code>{cmd}</code><button className="runb" onClick={() => { void navigator.clipboard?.writeText(cmd).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }); }}>{copied ? 'Copied' : 'Copy'}</button></div>;
}

function MailboxRow({ m, manage, ready }: { m: Mailbox; manage: boolean; ready: boolean }) {
  const s = useStore(), [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>, done: string) => { setBusy(true); if (await s.run(fn, done)) await loadDirectory(); setBusy(false); };
  const state = m.provider !== 'exchange' ? null : !m.lastCheckedAt ? { cls: 'idle', label: 'Not checked' } : m.lastStatus === 'ok' ? { cls: 'ok', label: m.unreadCount === null ? 'Answering' : `${m.unreadCount} unread` } : { cls: 'warn', label: 'Not reached' };
  return (
    <div className="mbx-row">
      <a className="mbx-addr" href={`mailto:${m.address}`}>{m.address}</a>
      <span className="mbx-purpose">{m.purpose || '—'}</span>
      <span className="pkind">{PROVIDER_LABEL[m.provider]}</span>
      {state ? <span className={`cstate ${state.cls}`} title={m.lastStatus && m.lastStatus !== 'ok' ? m.lastStatus : m.lastCheckedAt ? `Checked ${ago(m.lastCheckedAt)}` : undefined}><i aria-hidden="true" />{state.label}</span> : <span className="mut mbx-na">Checked in cPanel</span>}
      {manage && <span className="mbx-acts">
        {m.provider === 'exchange' && <button className="runb" disabled={busy || !ready} title={ready ? undefined : 'Connect Microsoft 365 first'} onClick={() => void act(() => api.post(`/mailboxes/${m.id}/check`), 'Mailbox checked')}>{busy ? 'Checking…' : 'Check'}</button>}
        <button className="runb" disabled={busy} onClick={() => void act(() => api.del(`/mailboxes/${m.id}`), `${m.address} removed`)}>Remove</button>
      </span>}
    </div>
  );
}

function MailboxForm({ companyId }: { companyId: string }) {
  const s = useStore(), { busy, submit } = useSubmit(), co = s.session.companies.find((c) => c.id === companyId);
  return (
    <Modal title={`Add a mailbox for ${co?.name ?? 'the company'}`} sub="Record the address only. Passwords are never entered here.">
      <form onSubmit={(e) => { e.preventDefault(); const v = values(e); void submit(async () => { await api.post('/mailboxes', { ...v, companyId }); await loadDirectory(); }, `${v.address} added`); }}>
        <F label="Address"><input name="address" type="email" required maxLength={160} placeholder={`e.g. info@${(s.data.profiles.find((p) => p.companyId === companyId)?.website || 'company.co.ug').replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '')}`} /></F>
        <Row2>
          <F label="Used for"><input name="purpose" maxLength={160} placeholder="e.g. Tenders, General enquiries" /></F>
          <F label="Mail runs on"><select name="provider" defaultValue="exchange">{(Object.keys(PROVIDER_LABEL) as MailProvider[]).map((k) => <option key={k} value={k}>{PROVIDER_LABEL[k]}</option>)}</select></F>
        </Row2>
        <Buttons busy={busy} label="Add mailbox" />
      </form>
    </Modal>
  );
}

