import { collect, configured, sources, supplier, type Item } from './sources';
import { newId, nowIso, today, type Env } from './core';

export const departments=['procurement','bizdev','operations','finance'] as const;
const defaults:Record<string,string>={
 hsf:'power, electricity, solar, substations, transformers, water, engineering, survey, construction, vehicles, pick up, IT service, equipment, infrastructure, ICT, bid notice, invitation to bid',
 pss:'security, surveillance, CCTV, alarms, access control, electrical, fire detection, guarding',
 uno:'pharmaceutical, medicines, medical, hospital, laboratory, healthcare',
 ave:'agriculture, irrigation, agro, seed, grain, farming, crops'
};
export type Rule={id:string;department:string;phrases:string};
export async function rules(env:Env):Promise<Rule[]>{
 const result=await env.DB.prepare("SELECT c.id,c.slug,r.phrases,r.department FROM companies c LEFT JOIN watch_rules r ON c.id=r.company_id WHERE c.status!='archived'").all<Rule&{slug:string}>();
 return result.results.map(c=>({id:c.id,department:c.department??'procurement',phrases:c.phrases??defaults[c.slug]??''}));
}
export const normal=(v:string)=>v.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export function matches(item:Item,r:Rule){
 const hay=' '+normal(item.title+' '+item.buyer)+' ';
 return r.phrases.split(',').map(x=>x.trim()).filter(x=>normal(x).length>=2&&hay.includes(' '+normal(x)+' '));
}
export async function ingest(env:Env,source:string,items:Item[],profiles:Rule[]){
 const db=env.DB,ts=nowIso();
 const unique=new Map(items.map(i=>[i.key,i]));
 for(const item of unique.values()){
   if(item.deadline&&item.deadline<today())continue;
   const existing=await db.prepare('SELECT id,deadline,title,buyer FROM watch_notices WHERE source=? AND source_key=?').bind(source,item.key).first<{id:string;deadline:string|null;title:string;buyer:string}>();
   const id=existing?.id??newId();
   const changed=existing&&(existing.deadline!==item.deadline||existing.title!==item.title||existing.buyer!==item.buyer);
   const stmts:D1PreparedStatement[]=[];
   if(!existing)stmts.push(db.prepare('INSERT INTO watch_notices(id,source,source_key,title,buyer,url,deadline,published,category,private_company,seen,changed) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,source,item.key,item.title,item.buyer,item.url,item.deadline,item.published,item.category,item.company??null,ts,ts));
   if(changed){
     stmts.push(db.prepare('UPDATE watch_notices SET title=?,buyer=?,deadline=?,changed=? WHERE id=?').bind(item.title,item.buyer,item.deadline,ts,id));
     stmts.push(db.prepare("UPDATE watch_reviews SET status='returned',version=version+1,updated=? WHERE notice_id=? AND status='approved'").bind(ts,id));
     stmts.push(db.prepare(`INSERT INTO notifications(id,user_id,company_id,kind,title,body,related_type,related_id,email_status)
       SELECT lower(hex(randomblob(16))),reviewer,company_id,'watch.changed','Notice changed · '||?, 'Check the deadline and review the original notice again.','watch',id,'skipped' FROM watch_reviews WHERE notice_id=? AND reviewer IS NOT NULL`).bind(item.title,id));
   }
   for(const r of profiles){
     if(item.company&&item.company!==r.id)continue;
     const hits=matches(item,r);
     if(source===supplier&&item.company===r.id&&!hits.length)hits.push('Supplier alert');
     if(!hits.length)continue;
     const rid=newId(), reason=hits.join(', ');
     stmts.push(db.prepare("INSERT OR IGNORE INTO watch_reviews(id,notice_id,company_id,department,reason,updated) VALUES(?,?,?,?,?,?)").bind(rid,id,r.id,r.department,reason,ts));
     // A new random review id exists only if this run won the unique (notice,company) insert.
     stmts.push(db.prepare(`INSERT INTO notifications(id,user_id,company_id,kind,title,body,related_type,related_id,email_status)
       SELECT lower(hex(randomblob(16))),u.id,r.company_id,'watch.match',?,?,'watch',r.id,'skipped'
       FROM watch_reviews r JOIN memberships m ON (m.company_id=r.company_id OR m.company_id IS NULL)
       JOIN users u ON u.id=m.user_id AND u.status='active'
       WHERE r.id=? AND (m.role_id=r.department OR m.role_id IN ('procurement','bizdev','oversight')) GROUP BY u.id`).bind('New match · '+item.title,source+' · '+reason,rid));
     stmts.push(db.prepare(`INSERT INTO audit_logs(id,company_id,action,entity_type,entity_id,origin,reason) SELECT ?,company_id,'watch.match','watch',id,'automation',reason FROM watch_reviews WHERE id=?`).bind(newId(),rid));
   }
   if(stmts.length)await db.batch(stmts);
 }
}
export async function monitor(env:Env,manual=false){
 const db=env.DB,ts=nowIso();
 const lease=await db.prepare('INSERT INTO watch_lease(id,started) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET started=excluded.started WHERE started<?').bind(ts,new Date(Date.now()-(manual?60000:55*60000)).toISOString()).run();
 if(!lease.meta.changes)return false;
 const profiles=await rules(env);
 for(const name of sources){
   let state='ok',detail='',scanned=0,accepted=0;
   if(name===supplier&&!configured(env)){state='disconnected';detail='Supplier mailbox not connected';}
   else try{
     const result=await collect(name,env);
     scanned=result.scanned;
     await ingest(env,name,result.items,profiles);
     accepted=result.items.length;
     if(result.partial){state='partial';detail='Only the latest 30 messages were checked.'}
   }catch(e){
     state='error';detail='Check failed. Previous notices retained.';
     console.warn('Source check failed',name,e instanceof Error?e.name:'unknown');
   }
   await db.prepare(`INSERT INTO watch_sources(source,attempted,checked,state,scanned,accepted,detail) VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(source) DO UPDATE SET attempted=excluded.attempted,checked=coalesce(excluded.checked,watch_sources.checked),state=excluded.state,scanned=excluded.scanned,accepted=excluded.accepted,detail=excluded.detail`).bind(name,ts,['ok','partial'].includes(state)?nowIso():null,state,scanned,accepted,detail).run();
 }
 await db.prepare("INSERT INTO audit_logs(id,action,entity_type,entity_id,origin) VALUES(?,'watch.scan','watch','sources','automation')").bind(newId()).run();
 return true;
}
