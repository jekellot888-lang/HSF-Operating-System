import type React from 'react';
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { ApiError, api, type Connection } from '../api';
import { Empty, F, Modal, Row2 } from '../components/ui';
import { Buttons, useSubmit, values } from '../forms';
import { useStore } from '../store';

const KIND_LABEL: Record<string, string> = { agent: 'AI agent', data: 'Data', mail: 'Mail', messaging: 'Messaging', procurement: 'Procurement', service: 'Service' };

/** Starting points only: each fills the form, and nothing is connected until its key is stored as a Worker secret. */
const PRESETS = [
  { name: 'Claude', provider: 'Anthropic', baseUrl: 'https://api.anthropic.com', secretName: 'ANTHROPIC_API_KEY' },
  { name: 'OpenAI', provider: 'OpenAI', baseUrl: 'https://api.openai.com', secretName: 'OPENAI_API_KEY' },
  { name: 'Gemini', provider: 'Google', baseUrl: 'https://generativelanguage.googleapis.com', secretName: 'GEMINI_API_KEY' },
  { name: 'Custom agent', provider: '', baseUrl: '', secretName: 'AGENT_API_KEY' },
];

type Filter = 'all' | 'agent' | 'service' | 'needs';
const FILTERS: { key: Filter; label: string }[] = [{ key: 'all', label: 'All' }, { key: 'agent', label: 'AI agents' }, { key: 'service', label: 'Services' }, { key: 'needs', label: 'Needs a key' }];

export function Connections() {
  const s = useStore();
  const [list, setList] = useState<Connection[] | null>(null), [error, setError] = useState(''), [q, setQ] = useState(''), [f, setF] = useState<Filter>('all');
  const load = useCallback(() => api.get<{ connections: Connection[] }>('/connections').then((r) => { setList(r.connections); setError(''); }).catch((e) => setError(e instanceof ApiError ? e.message : 'Could not load connections.')), []);
  useEffect(() => { void load(); }, [load]);
  const act = async (fn: () => Promise<unknown>, done: string) => { if (await s.run(fn, done)) void load(); };
  const connect = (p?: (typeof PRESETS)[number]) => s.openModal(<ConnectionForm onDone={load} preset={p} />);

  const needle = q.trim().toLowerCase(), hit = (...xs: string[]) => !needle || xs.some((x) => x.toLowerCase().includes(needle));
  const needsKey = (c: Connection) => c.status !== 'disabled' && !!c.secretName && !c.secretPresent;
  const shown = (list ?? []).filter((c) => hit(c.name, c.provider, c.notes, c.secretName, KIND_LABEL[c.kind] ?? c.kind) && (f === 'all' || (f === 'agent' ? c.kind === 'agent' : f === 'service' ? c.kind !== 'agent' : needsKey(c))));
  const agents = shown.filter((c) => c.kind === 'agent'), others = shown.filter((c) => c.kind !== 'agent');
  const recorded = new Set((list ?? []).map((c) => c.secretName));
  const ready = f === 'all' || f === 'agent' ? PRESETS.filter((p) => !recorded.has(p.secretName) && hit(p.name, p.provider)) : [];

  return (
    <div className="view">
      <div className="head" style={{ marginBottom: 6 }}>
        <h2>Connections</h2>
        <div className="grow" />
        <button className="btn" onClick={() => connect()}>＋ Connect an agent</button>
      </div>
      <p className="lede">AI agents and outside services the group uses. Each key is stored as a Worker secret and never in this app: this page records only the secret’s name and shows whether it is set.</p>

      <div className="cbar">
        <div className="finder"><input type="search" aria-label="Search connections" placeholder="Search agents and services" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="seg3" role="group" aria-label="Show">{FILTERS.map((x) => <button key={x.key} type="button" className={f === x.key ? 'on' : ''} aria-pressed={f === x.key} onClick={() => setF(x.key)}>{x.label}</button>)}</div>
      </div>

      {error && <Empty>{error}</Empty>}
      {!list && !error && <Empty>Loading connections…</Empty>}
      {list && <>
        {(f === 'all' || f === 'agent' || agents.length > 0) && <Section title="AI agents" count={agents.length} sub="The models and agents the group can call">
          {agents.map((c, i) => <Card key={c.id} c={c} act={act} i={i} />)}
          {!agents.length && !ready.length && <p className="mut cempty">{needle ? 'No agent matches.' : 'No agents connected yet.'}</p>}
        </Section>}
        {ready.length > 0 && <Section title="Ready to connect" count={ready.length} sub="Start from one of these. Nothing connects until its key is stored">
          {ready.map((p, i) => (
            <div key={p.name} className="conn ready" style={{ '--i': i } as CSSProperties}>
              <div className="ct">
                <span className="cmark" aria-hidden="true">{p.name.slice(0, 1)}</span>
                <div className="grow"><b>{p.name}</b><small>{p.provider || 'Any API you run'}</small></div>
                <button className="cgo" onClick={() => connect(p)}>Connect<span aria-hidden="true">›</span></button>
              </div>
              <p className="cnote">{p.baseUrl ? <>Key goes in <code>{p.secretName}</code></> : 'Your own agent: give its address and the secret that holds its key.'}</p>
            </div>))}
        </Section>}
        {(f !== 'agent') && <Section title="Services" count={others.length} sub="Mail, data and procurement services">
          {others.map((c, i) => <Card key={c.id} c={c} act={act} i={i} />)}
          {!others.length && <p className="mut cempty">{needle || f === 'needs' ? 'No service matches.' : 'No services recorded.'}</p>}
        </Section>}
      </>}
    </div>
  );
}

function Section({ title, count, sub, children }: { title: string; count: number; sub: string; children: React.ReactNode }) {
  return <section className="csec">
    <h3 className="grouphd">{title} <em>{count}</em><span>{sub}</span></h3>
    <div className="conns">{children}</div>
  </section>;
}

function Card({ c, act, i }: { c: Connection; act: (fn: () => Promise<unknown>, done: string) => Promise<void>; i: number }) {
  const off = c.status === 'disabled', cmd = c.secretName ? `npx wrangler secret put ${c.secretName}` : '';
  const state = off ? { cls: 'off', label: 'Switched off' } : !c.secretName ? { cls: 'idle', label: 'Not set up' } : c.secretPresent ? { cls: 'ok', label: 'Key set' } : { cls: 'warn', label: 'Key missing' };
  const [copied, setCopied] = useState(false);
  return (
    <div className={`conn ${off ? 'is-off' : ''}`} style={{ '--i': i } as CSSProperties}>
      <div className="ct">
        <span className="cmark" aria-hidden="true">{c.name.slice(0, 1)}</span>
        <div className="grow"><b>{c.name}<span className={`cstate ${state.cls}`}><i aria-hidden="true" />{state.label}</span></b><small>{[c.provider, KIND_LABEL[c.kind] ?? c.kind].filter(Boolean).join(' · ')}</small></div>
      </div>
      {c.notes && <p className="cnote">{c.notes}</p>}
      {(c.baseUrl || c.secretName) && <div className="cmeta">
        {c.baseUrl && <div className="crow"><span>Address</span><code>{c.baseUrl}</code></div>}
        {c.secretName && <div className="crow"><span>Secret</span><code>{c.secretName}</code></div>}
      </div>}
      {c.secretName && !c.secretPresent && !off && <div className="ccmd">
        <code>{cmd}</code>
        <button className="runb" onClick={() => { void navigator.clipboard?.writeText(cmd).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }); }}>{copied ? 'Copied' : 'Copy'}</button>
      </div>}
      {(c.secretName || !c.builtIn) && <div className="cft">
        {c.secretName && <button className="runb" onClick={() => void act(() => api.patch(`/connections/${c.id}`, { enabled: off }), off ? 'Switched on' : 'Switched off')}>{off ? 'Switch on' : 'Switch off'}</button>}
        {!c.builtIn && <button className="runb" onClick={() => void act(() => api.del(`/connections/${c.id}`), 'Connection removed')}>Remove</button>}
      </div>}
    </div>
  );
}

function ConnectionForm({ onDone, preset }: { onDone: () => void; preset?: (typeof PRESETS)[number] }) {
  const { busy, submit } = useSubmit();
  const [p, setP] = useState(preset ?? PRESETS[0]);
  return <Modal title="Connect an agent" sub="Name the agent and the Worker secret that will hold its key. Then store the key with the command shown on its card. Never paste a key here.">
    <form key={p.name} onSubmit={(e) => { e.preventDefault(); const v = values(e); void submit(async () => { await api.post('/connections', { ...v, kind: 'agent' }); onDone(); }, 'Agent connection recorded'); }}>
      <div className="seg3 presets" role="group" aria-label="Start from">{PRESETS.map((x) => <button type="button" key={x.name} className={p.name === x.name ? 'on' : ''} aria-pressed={p.name === x.name} onClick={() => setP(x)}>{x.name}</button>)}</div>
      <Row2>
        <F label="Name"><input name="name" defaultValue={p.name === 'Custom agent' ? '' : p.name} required maxLength={80} placeholder="e.g. Research agent" /></F>
        <F label="Provider"><input name="provider" defaultValue={p.provider} maxLength={80} /></F>
      </Row2>
      <F label="API address (https)"><input name="baseUrl" type="url" defaultValue={p.baseUrl} maxLength={300} placeholder="https://" pattern="https://.*" /></F>
      <F label="Secret name"><input name="secretName" defaultValue={p.secretName} required maxLength={64} pattern="[A-Z][A-Z0-9_]{2,63}" title="Capital letters, digits and underscores" className="mono" /></F>
      <F label="What it does (optional)"><textarea name="notes" rows={2} maxLength={600} placeholder="e.g. Drafts tender summaries from the intake inbox" /></F>
      <Buttons busy={busy} label="Record connection" />
    </form>
  </Modal>;
}
