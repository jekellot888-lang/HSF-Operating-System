import { useEffect, useRef, useState } from 'react';
import { api, type Notification } from '../api';
import { useStore, type View } from '../store';

// The bell: what was assigned, decided, matched or is falling due, with a way to jump to it. New items that
// arrive while the app is open are announced in the page, and optionally as desktop alerts.

type Family = { label: string; icon: string; color: string };
const FAMILY: [RegExp, Family][] = [
  [/^digest/, { label: 'Morning brief', icon: 'M12 3v2M5.6 5.6l1.4 1.4M3 12h2M19 12h2M17 7l1.4-1.4M7 17a5 5 0 1 1 10 0M3 20h18', color: '#e2b35a' }],
  [/^watch\.|^opportunity\.created/, { label: 'Tender', icon: 'M4 5h16M4 10h10M4 15h7M17 14l3 3-3 3', color: '#e8843c' }],
  [/^deadline\./, { label: 'Due soon', icon: 'M12 7v5l3 2M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z', color: '#e5484d' }],
  [/^approval\./, { label: 'Decision', icon: 'M5 12l4 4 10-10', color: '#3ecf8e' }],
  [/^deal\./, { label: 'Deal', icon: 'M3 12l4-4 5 3 5-3 4 4-9 7z', color: '#f2c6a0' }],
  [/^task\./, { label: 'Task', icon: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', color: '#7fb0ff' }],
  [/^opportunity\./, { label: 'Bid', icon: 'M6 3h9l3 3v15H6zM9 12h6M9 16h6', color: '#3ecf8e' }],
];
const family = (k: string) => FAMILY.find(([re]) => re.test(k))?.[1] ?? { label: 'Update', icon: 'M12 8v4M12 16h.01M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z', color: '#a3a3a8' };
const when = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Africa/Kampala', hour: '2-digit', minute: '2-digit' });
const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Africa/Kampala' });
function bucket(iso: string) {
  const d = dayOf(iso), t = dayOf(new Date().toISOString()), y = dayOf(new Date(Date.now() - 864e5).toISOString());
  return d === t ? 'Today' : d === y ? 'Yesterday' : new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Africa/Kampala', weekday: 'long', day: 'numeric', month: 'short' });
}
const TARGET: Record<string, View> = { watch: 'market', feed: 'command', deal: 'deals', approval: 'brief', task: 'brief' };

export function NotificationPanel({ onClose }: { onClose: () => void }) {
  const s = useStore(), [tab, setTab] = useState<'unread' | 'all'>('unread'), alerts = useDesktopAlertsSetting();
  const list = s.data.notifications, unread = list.filter((n) => !n.readAt), shown = tab === 'unread' ? unread : list;
  const groups = shown.reduce<[string, Notification[]][]>((acc, n) => { const b = bucket(n.createdAt), last = acc[acc.length - 1]; if (last?.[0] === b) last[1].push(n); else acc.push([b, [n]]); return acc; }, []);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const open = (n: Notification) => {
    if (!n.readAt) void api.post(`/notifications/${encodeURIComponent(n.id)}/read`).then(() => s.refresh(), () => undefined);
    onClose();
    const page = s.isGroupUser ? 'group' : s.page;
    if (n.relatedType === 'opportunity') s.open(page, 'command', n.relatedId);
    else if (n.relatedType === 'feed') { s.open(page, 'command'); requestAnimationFrame(() => document.getElementById('feed')?.scrollIntoView({ block: 'center', behavior: 'smooth' })); }
    else if (TARGET[n.relatedType]) s.open(page, TARGET[n.relatedType], n.relatedType === 'watch' ? n.relatedId : null);
  };
  return (
    <div className="npanel" role="dialog" aria-label="Notifications" tabIndex={-1} ref={ref}>
      <div className="np-head">
        <h3>Notifications</h3>
        <div className="np-tabs" role="group" aria-label="Show">
          <button aria-pressed={tab === 'unread'} onClick={() => setTab('unread')}>Unread<em>{unread.length}</em></button>
          <button aria-pressed={tab === 'all'} onClick={() => setTab('all')}>All</button>
        </div>
        {unread.length > 0 && <button className="linkb" onClick={() => void s.run(() => api.post('/notifications/read'), 'All marked as read')}>Mark all read</button>}
      </div>
      <div className="np-list">
        {groups.map(([b, L]) => <section key={b}><h5>{b}</h5>{L.map((n) => { const f = family(n.kind); return (
          <button key={n.id} type="button" className={`np-item ${n.readAt ? 'read' : ''}`} onClick={() => open(n)}>
            <span className="np-ic" style={{ color: f.color }}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={f.icon} /></svg></span>
            <span className="np-body"><span className="np-k">{f.label}<i>{when(n.createdAt)}</i></span><b>{n.title}</b>{n.body && <small>{n.body}</small>}</span>
            {!n.readAt && <span className="np-dot" aria-label="Unread" />}
          </button>); })}</section>)}
        {!shown.length && <div className="np-empty"><b>{tab === 'unread' ? 'You are up to date.' : 'Nothing yet.'}</b><small>You are told here when a tender matches your companies, work is assigned to you, a decision is needed or decided, a bid is about to close, and each morning after the 06:00 sweep.</small></div>}
      </div>
      <div className="np-foot">
        {alerts.supported ? <label className="np-switch"><input type="checkbox" checked={alerts.on} onChange={(e) => void alerts.set(e.target.checked)} /><span>Desktop alerts while the app is open{alerts.denied ? ' (blocked in this browser)' : ''}</span></label> : <span className="mut">This browser cannot show desktop alerts.</span>}
        <span className="mut">E-mail alerts are not connected yet.</span>
      </div>
    </div>
  );
}

// ── desktop alerts: opt-in, remembered on this device ──
const KEY = 'hsf.alerts';
function useDesktopAlertsSetting() {
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const [on, setOn] = useState(() => supported && localStorage.getItem(KEY) === '1' && Notification.permission === 'granted');
  return {
    supported, on, denied: supported && Notification.permission === 'denied',
    set: async (want: boolean) => {
      if (!want) { localStorage.removeItem(KEY); setOn(false); return; }
      const p = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
      if (p === 'granted') { localStorage.setItem(KEY, '1'); setOn(true); } else setOn(false);
    },
  };
}

/** Announces notifications that arrive after the app has loaded: a toast in the page, a desktop alert if allowed. */
export function useNotificationAnnouncer(onOpen: () => void) {
  const s = useStore(), seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const list = s.data.notifications;
    if (!seen.current) { seen.current = new Set(list.map((n) => n.id)); return; }
    const fresh = list.filter((n) => !n.readAt && !seen.current!.has(n.id));
    list.forEach((n) => seen.current!.add(n.id));
    if (!fresh.length) return;
    s.toast(fresh.length === 1 ? fresh[0].title : `${fresh.length} new notifications`);
    if ('Notification' in window && Notification.permission === 'granted' && localStorage.getItem(KEY) === '1' && document.visibilityState !== 'visible') {
      for (const n of fresh.slice(0, 3)) { const a = new Notification(n.title, { body: n.body, tag: n.id, icon: '/hsf-192.png' }); a.onclick = () => { window.focus(); onOpen(); a.close(); }; }
    }
  }, [s.data.notifications]); // eslint-disable-line react-hooks/exhaustive-deps
}
