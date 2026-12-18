import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, type Session } from './api';
import { Avatar, Icon } from './components/ui';
import { Install } from './Install';
import { issues } from './lib/derive';
import { COMPANY_VIEWS, GROUP_VIEWS, StoreProvider, VIEW_LABEL, useStore, type View } from './store';
import { Command, RightCol, Side, SyncBadge } from './views/Command';
import { FollowThrough } from './views/FollowThrough';
import { CompanyFile } from './views/CompanyFile';
import { Calendar, Contracts, Deals, Documents, Finance, Market, Team, Updates } from './views/Other';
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

function Shell() {
  const s = useStore(), { company, view, session } = s, grp = !company;
  const required:Partial<Record<View,string>>={finance:'finance.view',contracts:'contract.view',documents:'document.view',market:'opportunity.view',deals:'opportunity.view',pipeline:'opportunity.view',brief:'task.view',updates:'update.view',calendar:'task.view'};
  const views=(grp?GROUP_VIEWS:COMPANY_VIEWS).filter(v=>!required[v]||s.can(required[v]!,company?.id));
  const current: View = views.includes(view) ? view : 'command';
  const nIssues = issues(s.data, s.scope, session.companies).length, unread = s.data.notifications.filter((n) => !n.readAt).length;
  const [notifOpen, setNotifOpen] = useState(false);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setNotifOpen(false); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  useEffect(()=>{
    const target=s.selected && current==='command' ? document.getElementById('bottom') : null;
    if(target) {target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({block:'start'});}
    else {document.getElementById('main')?.scrollTo(0,0);window.scrollTo(0,0);}
    document.querySelector('.tabs .on')?.scrollIntoView({inline:'nearest',block:'nearest'});
  },[current,s.page,s.selected]);
  const body = { command: <Command />, file: <CompanyFile />, brief: <FollowThrough />, pipeline: <Pipeline />, contracts: <Contracts />, documents: <Documents />, market: <Market />, deals: <Deals />, finance: <Finance />, team: <Team />, calendar: <Calendar />, updates: <Updates /> }[current];
  return (
    <div id="app" className={`on ${current === 'command' ? '' : 'wide'}`}>
      <nav className="rail" id="rail" aria-label="Sections">
        <div className="logo">{company?.mark ?? 'HSF'}</div>
        {s.isGroupUser && <button className={`ic ${grp && current === 'command' ? 'on' : ''}`} title="All companies" aria-label="All companies" onClick={() => s.open('group')}><Icon name="home" /></button>}
        {views.filter((v) => !(grp && v === 'command')).map((v) => <button key={v} className={`ic ${v === current ? 'on' : ''}`} title={VIEW_LABEL[v]} aria-label={VIEW_LABEL[v]} aria-current={v === current ? 'page' : undefined} onClick={() => s.go(v)}><Icon name={v} />{v === 'command' && nIssues > 0 && <span className="bdg">{nIssues}</span>}</button>)}
        <div className="gap" />
        <button className="ic" title="Notifications" aria-label={`Notifications, ${unread} unread`} onClick={() => setNotifOpen(!notifOpen)}><Icon name="bell" />{unread > 0 && <span className="bdg">{unread}</span>}</button>
        <button className="ic" title="Sign out" aria-label="Sign out" onClick={s.signOut}><Icon name="out" /></button>
        <span title={`${session.user.name} · ${session.user.jobTitle}`}><Avatar initials={session.user.initials} small style={{ width: 28, height: 28, marginTop: 6, fontSize: 10 }} /></span>
      </nav>
      {current === 'command' && <Side />}
      <main className="center">
        <div className="bar" id="bar">
          {grp ? <><h1>Group overview</h1><span className="pchip">{session.companies.length} companies</span></> : <>{s.isGroupUser && <span className="crumb"><button onClick={() => s.open('group')}>‹ {session.organization.name || 'Group'}</button> /</span>}<h1>{company.name}</h1><span className="pchip">{company.descriptor}</span></>}
          <SyncBadge />
          {s.isGroupUser && <select className="switchCo" aria-label="Switch company" value={s.page} onChange={e=>s.open(e.target.value,GROUP_VIEWS.includes(current)?current:"command")}><option value="group">All companies</option>{session.companies.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>}
          <Install/>
          {session.environment !== 'production' && <span className="demoFlag">Demo data</span>}
          <div className="tabs" aria-label="Workspace views">{views.map((v) => <button key={v} aria-pressed={v === current} className={v === current ? 'on' : ''} onClick={() => s.go(v)}>{grp && v === 'command' ? 'Overview' : VIEW_LABEL[v]}</button>)}</div>
        </div>
        <div id="main">{body}</div>
      </main>
      {current === 'command' && <RightCol />}
      {notifOpen && <div className="gl notices" role="dialog" aria-label="Notifications" style={{ position: 'fixed', left: 64, bottom: 16, width: 340, maxHeight: '60vh', overflow: 'auto', zIndex: 40, padding: 14, borderRadius: 14 }}>
        <div className="ph" style={{ marginBottom: 8 }}><h3>Notifications</h3><div className="grow" />{unread > 0 && <button className="runb" onClick={() => void s.run(() => api.post('/notifications/read'), 'Marked as read')}>Mark all read</button>}</div>
        {s.data.notifications.map((n) => <div key={n.id} className="fe" style={{ opacity: n.readAt ? 0.55 : 1 }}>{n.relatedType==='watch'?<button className="jump" onClick={()=>{setNotifOpen(false);s.open(s.isGroupUser?'group':s.page,'market',n.relatedId)}}>{n.title}</button>:<b>{n.title}</b>}{n.body && <> · {n.body}</>}<small>{new Date(n.createdAt).toLocaleString('en-GB', { timeZone: 'Africa/Kampala', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small></div>)}
        {!s.data.notifications.length && <p className="mut">Nothing yet. You are told here when work is assigned to you, a decision is needed, or one of your requests is decided.</p>}
        <p className="mut" style={{ fontSize: 10.5, marginTop: 8 }}>E-mail alerts are not connected yet; notifications appear here only.</p>
      </div>}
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

      {session === 'out' && <SignIn onSignedIn={() => void load()} />}
      {session && session !== 'out' && <StoreProvider session={session} onSignOut={signOut}><Shell /></StoreProvider>}
    </>
  );
}
