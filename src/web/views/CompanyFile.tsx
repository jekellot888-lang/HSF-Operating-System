// Company file: who each company is, how to reach it, and whether it can bid.
// Read from company_profiles / company_compliance, which are generated from the Insein Holdings group register
// (tools/build-portfolio.mjs). Blank is a real state here: nothing is shown as on file without named evidence.
import type React from 'react';
import type { Company, CompanyProfile, ComplianceItem, ComplianceLine } from '../api';
import { CoLogoFull, CoMark } from '../components/CoLogo';
import { Empty, Flag, Kpi } from '../components/ui';
import { HC } from '../lib/derive';
import { useStore } from '../store';

type St = ComplianceLine['status'];
const ST_LABEL: Record<St, string> = { on_file: 'On file', in_progress: 'In progress', not_on_file: 'Not on file', not_required: 'Not required' };
const ST_COLOR: Record<St, string> = { on_file: HC.ok, in_progress: HC.warn, not_on_file: 'rgba(255,255,255,.14)', not_required: 'rgba(255,255,255,.05)' };
const STAGE_LABEL: Record<CompanyProfile['stage'], string> = { operating: 'Operating', establishing: 'Establishing', proposed: 'Proposed' };
const STAGE_RANK: Record<CompanyProfile['stage'], number> = { operating: 0, establishing: 1, proposed: 2 };

const Cell = ({ st, title }: { st: St; title: string }) => (
  <span title={title} aria-label={title} style={{ display: 'inline-block', width: 14, height: 14, borderRadius: 3, background: st === 'in_progress' ? 'transparent' : ST_COLOR[st], border: st === 'in_progress' ? `2px solid ${HC.warn}` : '1px solid rgba(255,255,255,.12)' }} />
);
const Legend = () => (
  <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', fontSize: 11, marginTop: 10 }} className="mut">
    {(['on_file', 'in_progress', 'not_on_file'] as St[]).map((k) => <span key={k} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Cell st={k} title={ST_LABEL[k]} />{ST_LABEL[k]}</span>)}
    <span>An item counts as on file only when its evidence is named.</span>
  </div>
);
const Blank = ({ children = 'Not on file' }: { children?: React.ReactNode }) => (
  <span className="mut" style={{ fontSize: 11, padding: '1px 6px', borderRadius: 3, background: 'repeating-linear-gradient(45deg, rgba(255,255,255,.06) 0 5px, transparent 5px 10px)' }}>{children}</span>
);

function useFile() {
  const s = useStore(), d = s.data;
  const items: ComplianceItem[] = d.complianceItems ?? [];
  const lines = d.compliance ?? [], profiles = d.profiles ?? [];
  const line = (co: string, item: string): ComplianceLine | undefined => lines.find((l) => l.companyId === co && l.itemId === item);
  const status = (co: string, item: string): St => line(co, item)?.status ?? 'not_on_file';
  const profile = (co: string) => profiles.find((p) => p.companyId === co);
  const onFile = (co: string) => items.filter((i) => status(co, i.id) === 'on_file').length;
  const canKit = (co: string) => s.can('document.view', co);
  return { s, items, line, status, profile, onFile, canKit };
}

export function CompanyFile() {
  const s = useStore();
  return s.company ? <OneCompany co={s.company} /> : <Portfolio />;
}

function Portfolio() {
  const { s, items, status, profile, onFile, canKit } = useFile();
  const cos = [...s.session.companies].sort((a, b) => STAGE_RANK[profile(a.id)?.stage ?? 'operating'] - STAGE_RANK[profile(b.id)?.stage ?? 'operating'] || 0);
  const live = cos.filter((co) => profile(co.id)?.stage !== 'proposed');
  const ready = live.filter((co) => onFile(co.id) === items.length).length;
  const groups: { grp: string; n: number }[] = [];
  items.forEach((i) => (groups.at(-1)?.grp === i.grp ? groups.at(-1)!.n++ : groups.push({ grp: i.grp, n: 1 })));
  const lines = live.flatMap((co) => items.map((i) => status(co.id, i.id)));
  return (
    <div className="view">
      <div className="head" style={{ marginBottom: 12 }}>
        <h2>{s.session.organization.name || 'Group'} · company files</h2>
        <Kpi icon="◎" value={live.length} label="Operating & establishing" />
        <Kpi icon="✓" value={ready} label="Bid-ready (all items on file)" good={ready > 0} />
        <Kpi icon="▤" value={`${lines.filter((x) => x === 'on_file').length}/${lines.length}`} label="Kit items on file" />
        <Kpi icon="+" value={cos.length - live.length} label="Proposed companies" />
      </div>
      <p className="mut" style={{ fontSize: 11.5, marginBottom: 12, maxWidth: 860 }}>
        Every company needs these items before it can bid. Legal and tax rows stay blank until the documents are scanned into the company’s file. Click a company to open its file.
      </p>
      <div className="panel" style={{ padding: '6px 6px 2px', overflowX: 'auto' }}>
        <table className="dt2" style={{ minWidth: 980 }}>
          <thead>
            <tr><th /><th />{groups.map((g) => <th key={g.grp} colSpan={g.n} style={{ textAlign: 'center', borderBottom: '2px solid rgba(255,255,255,.25)' }}>{g.grp}</th>)}<th /></tr>
            <tr><th>Company</th><th>Stage</th>{items.map((i) => <th key={i.id} title={i.label} style={{ textAlign: 'center', fontSize: 10 }}>{i.shortLabel}</th>)}<th className="r">On file</th></tr>
          </thead>
          <tbody>
            {cos.map((co) => { const p = profile(co.id), kit = canKit(co.id);
              return (
                <tr key={co.id} className="cl" onClick={() => s.open(co.id, 'file')}>
                  <td><div className="iv" style={{ whiteSpace: 'nowrap' }}><span style={{ marginRight: 9 }}><CoMark co={co} size={20} /></span>{co.name}</div></td>
                  <td className="mut" style={{ fontSize: 11 }}>{p ? STAGE_LABEL[p.stage] : '—'}</td>
                  {items.map((i) => <td key={i.id} style={{ textAlign: 'center' }}>{kit ? <Cell st={status(co.id, i.id)} title={`${co.name} · ${i.label}: ${ST_LABEL[status(co.id, i.id)]}`} /> : <span className="mut">·</span>}</td>)}
                  <td className="r mono">{kit ? `${onFile(co.id)}/${items.length}` : '—'}</td>
                </tr>); })}
          </tbody>
        </table>
        {!cos.length && <Empty>No companies visible to your role.</Empty>}
      </div>
      <Legend />
    </div>
  );
}

function OneCompany({ co }: { co: Company }) {
  const { items, line, status, profile, onFile, canKit } = useFile();
  const p = profile(co.id), kit = canKit(co.id);
  if (!p) return <div className="view"><div className="head"><h2>Company file</h2></div><Empty>No file has been opened for {co.name} yet.</Empty></div>;
  const contact = (label: string, value: string, item: string) => (
    <div style={{ display: 'grid', gridTemplateColumns: '78px minmax(0,1fr) 16px', gap: 10, alignItems: 'center', padding: '7px 0', borderBottom: '1px solid rgba(255,255,255,.07)', fontSize: 12 }}>
      <span className="mut" style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '.06em' }}>{label}</span>
      <span style={{ overflowWrap: 'anywhere' }}>{item === 'web' && /^https?:\/\/[^\s]+$/.test(value) ? <a href={value} target="_blank" rel="noopener noreferrer">{value.replace(/^https?:\/\//, '')} ↗</a> : value || line(co.id, item)?.note || <Blank />}</span>
      {kit ? <Cell st={status(co.id, item)} title={ST_LABEL[status(co.id, item)]} /> : <span />}
    </div>
  );
  return (
    <div className="view">
      <div className="head" style={{ marginBottom: 12 }}>
        <CoLogoFull co={co} />
        <h2>Company file</h2>
        <Flag color={co.accent}>{STAGE_LABEL[p.stage]}</Flag>
        {kit && <Kpi icon="▤" value={`${onFile(co.id)}/${items.length}`} label="Bid-ready items on file" good={onFile(co.id) === items.length} />}
        {co.relationship === 'unverified' && <span className="rchip w" title="Ownership by the holding company is not yet confirmed against a share register.">ownership unverified</span>}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,7fr) minmax(0,5fr)', gap: 16 }}>
        <div className="panel" style={{ padding: 16 }}>
          <div className="mut" style={{ fontSize: 11 }}>{p.legalName || co.name}{p.legalName ? '' : ' · legal name not on file'}</div>
          <p style={{ fontSize: 15, lineHeight: 1.5, margin: '8px 0 14px' }}>{p.summary || <Blank>No summary yet</Blank>}</p>
          <h3 style={{ fontSize: 12, marginBottom: 6 }}>On file</h3>
          {p.onFile.length ? <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.7 }}>{p.onFile.map((x) => <li key={x}>{x}</li>)}</ul> : <Blank>Nothing on file yet</Blank>}
          {p.openPoints.length > 0 && <><h3 style={{ fontSize: 12, margin: '14px 0 6px' }}>To confirm</h3><div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{p.openPoints.map((x) => <Blank key={x}>{x}</Blank>)}</div></>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginTop: 16 }}>
            <div><h3 style={{ fontSize: 12, marginBottom: 4 }}>Licence that matters</h3><div style={{ fontSize: 12 }}>{p.sectorLicence || <Blank />}</div></div>
            <div><h3 style={{ fontSize: 12, marginBottom: 4 }}>Next step</h3><div style={{ fontSize: 12 }}>{p.nextStep || <Blank />}</div></div>
          </div>
        </div>
        <div className="panel" style={{ padding: 16 }}>
          <h3 style={{ fontSize: 12, marginBottom: 4 }}>Contact kit</h3>
          {contact('Web', p.website, 'web')}{contact('Email', p.email, 'email')}{contact('Phone', p.phone, 'phone')}{contact('Office', p.office, 'office')}{contact('Social', p.socials, 'social')}
          <p className="mut" style={{ fontSize: 10.5, marginTop: 10 }}>Source: {p.source || 'not recorded'}</p>
        </div>
      </div>
      <div className="panel" style={{ padding: '6px 6px 2px', marginTop: 16, overflowX: 'auto' }}>
        {kit ? <table className="dt2" style={{ minWidth: 720 }}>
          <thead><tr><th>Group</th><th>Item</th><th>Status</th><th>Evidence / note</th></tr></thead>
          <tbody>{items.map((i) => { const l = line(co.id, i.id), st = status(co.id, i.id);
            return <tr key={i.id}><td className="mut" style={{ fontSize: 11 }}>{i.grp}</td><td className="iv">{i.label}</td>
              <td><span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 11.5 }}><Cell st={st} title={ST_LABEL[st]} />{ST_LABEL[st]}</span></td>
              <td style={{ fontSize: 11.5 }}>{l?.evidence || l?.note ? <>{l.evidence}{l.evidence && l.note ? ' · ' : ''}<span className="mut">{l.note}</span></> : <span className="mut">—</span>}</td></tr>; })}
          </tbody></table> : <Empty>Your role does not include this company’s documents.</Empty>}
      </div>
      {kit && <Legend />}
      <p className="mut" style={{ fontSize: 10.5, marginTop: 8 }}>Profile last updated {new Date(p.updatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}. Updated from the group register; editing in the app comes next.</p>
    </div>
  );
}
