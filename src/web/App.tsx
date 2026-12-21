import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, type Session } from './api';
import { logoOf } from './components/CoLogo';
import { Avatar, Icon } from './components/ui';
import { Install } from './Install';
import { issues } from './lib/derive';
import { COMPANY_VIEWS, GROUP_VIEWS, StoreProvider, VIEW_LABEL, useStore, type View } from './store';
import { Command, RightCol, Side, SyncBadge } from './views/Command';
import { FollowThrough } from './views/FollowThrough';
import { CompanyFile } from './views/CompanyFile';
import { Calendar, Contracts, Documents, Finance, Market, Team, Updates } from './views/Other';
import { Connections } from './views/Connections';
import { Buyers } from './views/Buyers';
import { Contacts } from './views/Contacts';
import { NotificationPanel, useNotificationAnnouncer } from './components/Notifications';
import { Deals } from './views/Deals';
import { Starfield } from './components/Starfield';
import { Pipeline } from './views/Pipeline';

interface DemoUser { id: string; name: string; initials: string; jobTitle: string; roles: string; companies: number; groupWide: number }

function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [users, setUsers] = useState<DemoUser[] | null>(null), [error, setError] = useState('');
  useEffect(() => { api.get<{ users: DemoUser[] }>('/dev/users').then((r) => setUsers(r.users)).catch(() => setUsers([])); }, []);
  return (
    <div id="login"><div className="lbox">
      <div className="logo" style={{ marginBottom: 20, background: 'var(--brand)' }}>HSF</div>
      <h1>HSF Group</h1><Install/>
      {users === null ? <p className="mut" style={{ margin: '8px 0 18px' }}>Checking sign-in…</p> : users.length ? <>
        <p className="mut" style={{ margin: '8px 0 18px' }}>Choose a demo account to preview departmental access.</p>
        {users.map((u) => <button key={u.id} className="who" onClick={async () => { try { await api.post('/dev/login', { userId: u.id }); onSignedIn(); } catch (e) { setError((e as Error).message); } }}>
          <Avatar initials={u.initials} /><span><b className="iv">{u.name}</b><br /><small className="mut">{u.roles} · {u.groupWide ? 'whole group' : `${u.companies} compan${u.companies === 1 ? 'y' : 'ies'}`}</small></span></button>)}
      </> : <p className="mut" style={{ margin: '8px 0 18px' }}>Your session has ended. Reload the page to sign in again through your organisation’s sign-in page.</p>}
      {error && <p style={{ color: 'var(--crit)', fontSize: 12, marginTop: 10 }}>{error}</p>}
    </div></div>
  );
}

/** A panel the user opens or closes, remembered on this device. Closed by default: the overview starts uncluttered. */
function usePanel(key: string) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(key) === '1'; } catch { return false; } });
  return [open, (v: boolean) => { setOpen(v); try { localStorage.setItem(key, v ? '1' : '0'); } catch { /* private mode */ } }] as const;
}

function Shell() {
  const s = useStore(), { company, view, session } = s, grp = !company;
  const required:Partial<Record<View,string>>={finance:'finance.view',contracts:'contract.view',documents:'document.view',market:'opportunity.view',deals:'opportunity.view',contacts:'opportunity.view',buyers:'opportunity.view',connect:'system.admin',pipeline:'opportunity.view',brief:'task.view',updates:'update.view',calendar:'task.view'};
  const views=(grp?GROUP_VIEWS:COMPANY_VIEWS).filter(v=>!required[v]||s.can(required[v]!,company?.id));
  const current: View = views.includes(view) ? view : 'command';
  const nIssues = issues(s.data, s.scope, session.companies).length, unread = s.data.notifications.filter((n) => !n.readAt).length;
  const [notifOpen, setNotifOpen] = useState(false);
  useNotificationAnnouncer(() => setNotifOpen(true));
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setNotifOpen(false); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  useEffect(()=>{
    const target=s.selected && current==='command' ? document.getElementById('bottom') : null;
    if(target) {target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({block:'start'});}
    else {document.getElementById('main')?.scrollTo(0,0);window.scrollTo(0,0);}
    document.querySelector('.dock .on')?.scrollIntoView({inline:'nearest',block:'nearest'});
  },[current,s.page,s.selected]);
  const body = { command: <Command />, file: <CompanyFile />, brief: <FollowThrough />, pipeline: <Pipeline />, contracts: <Contracts />, documents: <Documents />, market: <Market />, deals: <Deals />, contacts: <Contacts />, buyers: <Buyers />, finance: <Finance />, team: <Team />, calendar: <Calendar />, updates: <Updates />, connect: <Connections /> }[current];
  const [side, setSide] = usePanel('hsf.side'), [today, setToday] = usePanel('hsf.today');
  const waiting = s.data.approvals.filter((a) => s.scope.companyIds.has(a.companyId) && ['submitted', 'under_review'].includes(a.status)).length + s.data.deals.filter((d) => s.scope.companyIds.has(d.companyId) && d.chairmanCall === 'waiting').length;
  const home = current === 'command';
  return (
    <div id="app" className={`on orbit ${home && side ? 'has-side' : ''} ${home && today ? 'has-today' : ''}`}>
      <header className="topbar">
        <button className="brand" onClick={() => (s.isGroupUser ? s.open('group') : s.go('command'))} aria-label="Home">
          {logoOf(company) ? <span className="logo has-logo"><img src={logoOf(company)!.mark} alt="" /></span> : <span className="logo">{company?.mark ?? 'HSF'}</span>}<span className="bname">{session.organization.name || 'HSF Group'}</span>
        </button>
        <nav className="dock" id="rail" aria-label="Sections">
          {views.map((v) => { const label = grp && v === 'command' ? 'Overview' : VIEW_LABEL[v], on = v === current;
            return <button key={v} className={on ? 'on' : ''} title={label} aria-label={label} aria-current={on ? 'page' : undefined} onClick={() => s.go(v)}>
              <Icon name={grp && v === 'command' ? 'home' : v} />{on && <span className="dl">{label}</span>}{v === 'command' && nIssues > 0 && !on && <span className="bdg">{nIssues}</span>}
            </button>; })}
        </nav>
        <div className="tools">
          {s.isGroupUser && <select className="switchCo" aria-label="Switch company" value={s.page} onChange={e=>s.open(e.target.value,GROUP_VIEWS.includes(current)?current:"command")}><option value="group">All companies</option>{session.companies.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>}
          <button className="tool" title="Notifications" aria-label={`Notifications, ${unread} unread`} aria-expanded={notifOpen} onClick={() => setNotifOpen(!notifOpen)}><Icon name="bell" />{unread > 0 && <span className="bdg">{unread}</span>}</button>
          <button className="tool" title="Sign out" aria-label="Sign out" onClick={s.signOut}><Icon name="out" /></button>
          <span className="me" title={`${session.user.name} · ${session.user.jobTitle}`}><Avatar initials={session.user.initials} small /></span>
        </div>
      </header>
      <div className="bar" id="bar">
        {grp ? <>{home && <h1>Group overview</h1>}<span className="pchip">{home ? `${session.companies.length} companies` : `All ${session.companies.length} companies`}</span></> : <>{s.isGroupUser && <span className="crumb"><button onClick={() => s.open('group')}>‹ {session.organization.name || 'Group'}</button> /</span>}<h1>{company.name}</h1><span className="pchip">{company.descriptor}</span></>}
        <SyncBadge />
        <Install/>
        {session.viewOnlyUntil ? <span className="demoFlag" title="Anyone with the link can look; nothing can be changed.">View only · open until {new Date(session.viewOnlyUntil + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span> : session.environment !== 'production' && <span className="demoFlag">Demo data</span>}
        {home && <div className="toggles">
          <button className={`pill ${side ? 'on' : ''}`} aria-pressed={side} onClick={() => setSide(!side)}><Icon name="list" />{grp ? 'Companies' : 'Open work'}</button>
          <button className={`pill ${today ? 'on' : ''}`} aria-pressed={today} onClick={() => setToday(!today)}><Icon name="sun" />Today{waiting > 0 && <em>{waiting}</em>}</button>
        </div>}
      </div>
      <div className="body">
        {home && side && <Side />}
        <main className="center"><div id="main">{body}</div></main>
        {home && today && <RightCol />}
      </div>
      {notifOpen && <NotificationPanel onClose={() => setNotifOpen(false)} />}
      {s.modal}
    </div>
  );
}

export function App() {
  const [session, setSession] = useState<Session | null | 'out'>(null);
  const load = useCallback(async () => {
    try { setSession(await api.get<Session>('/session')); }
    catch (e) { setSession(e instanceof ApiError && (e.status === 401 || e.status === 403) ? 'out' : 'out'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const signOut = useCallback(async () => {
    await api.post('/dev/logout').catch(() => undefined);
    setSession('out');
    // Behind Cloudflare Access the real sign-out is its logout endpoint.
    if (!(await api.get<{ users: unknown[] }>('/dev/users').catch(() => null))) location.href = '/cdn-cgi/access/logout';
  }, []);
  return (
    <>
      <Starfield />
      {session === 'out' && <SignIn onSignedIn={() => void load()} />}
      {session && session !== 'out' && <StoreProvider session={session} onSignOut={signOut}><Shell /></StoreProvider>}
    </>
  );
}
