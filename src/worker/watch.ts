import { isIsoDate } from '../shared/rules';
import { today, nowIso, type Env } from './core';

export interface Notice { title:string; entityName:string; source:string; sourceUrl:string; deadlineOn:string; procurementType:string }
export function parseNotices(payload:unknown, day:string) {
  const feed = payload as {success:boolean;data:Record<string,unknown>[]};
  if (!feed?.success || !Array.isArray(feed.data)) throw Error('Invalid PPDA response');
  const found = new Map<number, Notice>();
  for (const item of feed.data) {
    const {id,title,entity,deadline,procurement_type} = item;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || typeof title !== 'string' || !title.trim() || typeof entity !== 'string' || !entity.trim() || typeof deadline !== 'string') continue;
    const date = deadline.slice(0,10);
    if (!isIsoDate(date) || date < day) continue;
    found.set(id,{title,entityName:entity,deadlineOn:date,source:'PPDA',sourceUrl:'https://gpp.ppda.go.ug/public/bid-invitations/tender-notice/'+id,
      procurementType: ({Works:'works',Supplies:'supplies','Non-Consultancy Services':'services','Consultancy Services':'consult'} as Record<string,string>)[String(procurement_type)] ?? ''});
  }
  return [...found.values()].sort((a,b)=>a.deadlineOn.localeCompare(b.deadlineOn));
}

export async function notices(env:Env) {
  const day=today(), year=Number(day.slice(0,4))-(Number(day.slice(5,7))<7 ? 1 : 0);
  const cached=await env.DB.prepare("SELECT * FROM notice_cache WHERE source='ppda'").first<{checked_at:string;payload:string}>();
  const last=()=>({checkedAt:cached!.checked_at,items:(JSON.parse(cached!.payload) as Notice[]).filter(x=>x.deadlineOn>=day)});
  if(cached && Date.now()-Date.parse(cached.checked_at)<3600000) return {...last(),stale:false};
  try {
    const res=await fetch('https://cdn.ppda.go.ug/api/tender/notices?fy='+year+'-'+(year+1), {signal:AbortSignal.timeout(15000),redirect:'manual'});
    if(!res.ok) throw Error('PPDA unavailable');
    const items=parseNotices(await res.json(),day),checkedAt=nowIso();
    await env.DB.prepare("INSERT OR REPLACE INTO notice_cache VALUES ('ppda',?,?)").bind(checkedAt,JSON.stringify(items)).run();
    return {items,checkedAt,stale:false};
  } catch (error) {
    if(cached) return {...last(),stale:true};
    throw error;
  }
}

// The key includes recipient and deadline so a revised deadline can trigger a new reminder.
export async function reminders(env:Env, day=today()) {
  const db=env.DB;
  const insert=db.prepare(`WITH due AS (
    SELECT id,company_id,title,deadline_on AS due_on,owner_user_id AS owner,'opportunity' AS kind,'requirement.verify' AS perm
    FROM opportunities WHERE discovery_status='active' AND stage_id IN ('opp','prep')
    UNION ALL SELECT r.id,r.company_id,n.title,r.due,r.reviewer,'watch','watch.review' FROM watch_reviews r JOIN watch_notices n ON n.id=r.notice_id WHERE r.status IN ('assigned','returned')
    UNION ALL SELECT id,company_id,title,due_on,NULL,'approval','approval.decide' FROM approvals WHERE status IN ('submitted','under_review')
  )
  INSERT OR IGNORE INTO notifications(id,user_id,company_id,kind,title,body,related_type,related_id,email_status)
  SELECT 'due:'||d.kind||':'||d.id||':'||d.due_on||':'||u.id||':'||?1,u.id,d.company_id,'deadline.'||d.kind,
    CASE d.kind WHEN 'watch' THEN 'Review due · ' WHEN 'approval' THEN 'Decision due · ' ELSE 'Bid closing · ' END||d.title,d.due_on,d.kind,d.id,'skipped'
  FROM due d JOIN memberships m ON (m.company_id=d.company_id OR m.company_id IS NULL)
  JOIN users u ON m.user_id=u.id AND u.status='active'
  JOIN role_permissions rp ON rp.role_id=m.role_id
  WHERE d.due_on IN (?1,date(?1,'+1 day'),date(?1,'+3 days'),date(?1,'+7 days'))
  AND (rp.permission_id=d.perm OR (d.owner=u.id AND rp.permission_id='opportunity.view'))`).bind(day);
  await db.batch([insert,db.prepare("INSERT INTO audit_logs (id,action,entity_type,entity_id,origin) SELECT ?, 'deadline.notify','automation',?,'automation' WHERE changes()>0").bind(crypto.randomUUID(),day)]);
}
