import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError, api, type Company, type Data, type Person, type Session } from './api';
import type { Scope } from './lib/derive';

export type View = 'command' | 'file' | 'brief' | 'pipeline' | 'contracts' | 'documents' | 'market' | 'deals' | 'contacts' | 'buyers' | 'finance' | 'team' | 'calendar' | 'updates' | 'connect';
export const VIEW_LABEL: Record<View, string> = { command: 'Command', file: 'Company file', brief: 'Follow-through', pipeline: 'Pipeline', contracts: 'Contracts', documents: 'Documents', market: 'Tender watch', deals: 'Deals', contacts: 'Contacts', buyers: 'Buyers', finance: 'Finance', team: 'Team', calendar: 'Calendar', updates: 'Weekly reports', connect: 'Connections' };
export const GROUP_VIEWS: View[] = ['command', 'file', 'deals', 'contacts', 'buyers', 'brief', 'market', 'team', 'connect'];
export const COMPANY_VIEWS: View[] = ['command', 'file', 'deals', 'contacts', 'buyers', 'brief', 'pipeline', 'contracts', 'documents', 'market', 'finance', 'team', 'calendar', 'updates'];

type SyncState = { status: 'ok' | 'syncing' | 'offline'; at: number | null; error?: string };

interface Store {
  session: Session; data: Data; sync: SyncState;
  /** 'group' or a company id */
  page: string; view: View; selected: string | null; companyFilter: Record<string, boolean>;
  company: Company | null; scope: Scope; isGroupUser: boolean;
  open: (page: string, view?: View, selected?: string | null) => void;
  go: (view: View) => void; select: (id: string | null) => void; toggleCompany: (id: string, on: boolean) => void;
  can: (permission: string, companyId?: string) => boolean;
  person: (id: string | null | undefined) => Person | undefined; companyOf: (id: string) => Company;
  /** Runs a write, then reloads so every figure on screen comes back from the server. Returns true on success. */
  run: (fn: () => Promise<unknown>, done?: string) => Promise<boolean>;
  refresh: () => Promise<void>; toast: (text: string) => void;
  modal: ReactNode; openModal: (m: ReactNode) => void; closeModal: () => void;
  signOut: () => void;
}
const Ctx = createContext<Store | null>(null);
export const useStore = () => useContext(Ctx)!;

const POLL_MS = 15_000;

export function StoreProvider({ session, onSignOut, children }: { session: Session; onSignOut: () => void; children: ReactNode }) {
  const [data, setData] = useState<Data | null>(null);
  const [sync, setSync] = useState<SyncState>({ status: 'syncing', at: null });
  const isGroupUser = session.companies.length > 1;
  const [nav, setNav] = useState<{ page: string; view: View; selected: string | null }>({ page: isGroupUser ? 'group' : session.companies[0]?.id ?? 'group', view: session.roles.some(r => r.roleId === 'oversight') ? 'deals' : 'command', selected: null });
  const [companyFilter, setCompanyFilter] = useState<Record<string, boolean>>({});
  const [modal, setModal] = useState<ReactNode>(null);
  const [toastText, setToastText] = useState('');
  const toastTimer = useRef<number>(undefined);
  const cursor = useRef(0);

  const toast = useCallback((text: string) => { setToastText(text); window.clearTimeout(toastTimer.current); toastTimer.current = window.setTimeout(() => setToastText(''), 2600); }, []);

  const refresh = useCallback(async () => {
    setSync((s) => ({ ...s, status: 'syncing' }));
    try {
      const d = await api.get<Data>('/bootstrap');
      cursor.current = d.cursor; setData(d); setSync({ status: 'ok', at: Date.now() });
    } catch (e) {
      if (e instanceof ApiError && [401,403].includes(e.status)) return onSignOut();
      setSync((s) => ({ status: 'offline', at: s.at, error: (e as Error).message }));
    }
  }, [onSignOut]);

  // Other people's changes: ask the server for its change cursor every few seconds and reload when it moves.
  useEffect(() => {
    void refresh();
    const tick = async () => {
      if (document.hidden) return;
      try {
        const s = await api.get<{ cursor: number }>('/sync');
        if (s.cursor !== cursor.current) await refresh(); else setSync({ status: 'ok', at: Date.now() });
      } catch (e) {
        if (e instanceof ApiError && [401,403].includes(e.status)) return onSignOut();
        setSync((s) => ({ status: 'offline', at: s.at, error: (e as Error).message }));
      }
    };
    const timer = window.setInterval(tick, POLL_MS);
    const onFocus = () => void tick();
    window.addEventListener('focus', onFocus); document.addEventListener('visibilitychange', onFocus);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onFocus); };
  }, [refresh, onSignOut]);

  const run = useCallback(async (fn: () => Promise<unknown>, done?: string) => {
    try { await fn(); await refresh(); if (done) toast(done); return true; }
    catch (e) {
      if (e instanceof ApiError && e.code === 'stale') await refresh();
      toast(e instanceof ApiError ? e.message : 'Something went wrong.');
      return false;
    }
  }, [refresh, toast]);

  const company = nav.page === 'group' ? null : session.companies.find((c) => c.id === nav.page) ?? null;
  const scope = useMemo<Scope>(() => ({ group: !company, companyIds: new Set(company ? [company.id] : session.companies.filter((c) => companyFilter[c.id] !== false).map((c) => c.id)) }), [company, session.companies, companyFilter]);

  useEffect(() => { document.documentElement.style.setProperty('--accent', company?.accent ?? '#e8843c'); }, [company]);

  const closeModal = useCallback(() => setModal(null), []);
  const value = useMemo<Store | null>(() => data && {
    session, data, sync, ...nav, companyFilter, company, scope, isGroupUser,
    open: (page, view = 'command', selected = null) => setNav({ page, view, selected }),
    go: (view) => setNav((n) => ({ ...n, view, selected: view === 'command' ? n.selected : null })),
    select: (selected) => setNav((n) => ({ ...n, selected })),
    toggleCompany: (id, on) => setCompanyFilter((f) => ({ ...f, [id]: on })),
    can: (permission, companyId) => (companyId ? (session.permissions[companyId] ?? []).includes(permission) : [...scope.companyIds].some((id) => (session.permissions[id] ?? []).includes(permission))),
    person: (id) => (id ? data.people.find((p) => p.id === id) : undefined),
    companyOf: (id) => session.companies.find((c) => c.id === id) ?? { id, slug: '', name: 'Unknown', mark: '?', descriptor: '', accent: '#888', relationship: '', status: '' },
    run, refresh, toast, modal, openModal: setModal, closeModal, signOut: onSignOut,
  }, [session, data, sync, nav, companyFilter, company, scope, isGroupUser, run, refresh, toast, modal, onSignOut]);

  if (!value) {
    return <div id="login" style={{ zIndex: 5 }}><div className="lbox" style={{ textAlign: 'center' }} role="status">
      <div className="logo" style={{ margin: '0 auto 18px', background: 'var(--brand)' }}>HSF</div>
      {sync.status === 'offline' ? <><p className="iv">Cannot load the dashboard</p><p className="mut" style={{ margin: '8px 0 16px' }}>{sync.error}</p><button className="btn" onClick={() => void refresh()}>Try again</button></> : <p className="mut">Loading records…</p>}
    </div></div>;
  }
  return <Ctx.Provider value={value}>{children}<div id="toast" className={toastText ? 'on' : ''} role="status" aria-live="polite">{toastText}</div></Ctx.Provider>;
}
