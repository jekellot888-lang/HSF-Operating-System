import {Hono} from 'hono';
import {Input, auditStmt, camel, fail, newId, nowIso, notifyStmt, placeholders, today, usersWith, type Env,type Vars} from '../core';
import {departments,monitor,rules,ingest} from '../monitor';
import {digest,eatHour} from '../digest';
import {supplier,type Item} from '../sources';
import {changedGuard,runGuarded} from './opportunities';

export const intake=new Hono<{Bindings:Env;Variables:Vars}>();
intake.get('/',async c=>{
 const a=c.get('access'),db=c.env.DB,ids=a.companyIds('opportunity.view');
 if(!ids.length)fail(403,'forbidden','No tender access.');
 const marks=placeholders(ids.length);
 const [sources,notices,reviews,people]=await db.batch([
  db.prepare('SELECT * FROM watch_sources'),
  db.prepare(`SELECT id,title,buyer,source,url,category,deadline,published,seen,changed,private_company FROM watch_notices WHERE (private_company IS NULL OR private_company IN (${marks})) AND ((deadline IS NULL AND seen>=datetime('now','-30 days')) OR deadline>=? OR id IN (SELECT notice_id FROM watch_reviews WHERE company_id IN (${marks}))) ORDER BY deadline IS NULL,deadline,seen DESC`).bind(...ids,today(),...ids),
  db.prepare(`SELECT * FROM watch_reviews WHERE company_id IN (${marks}) ORDER BY updated DESC`).bind(...ids),
  db.prepare(`SELECT DISTINCT u.id,u.name,m.company_id,m.role_id FROM users u JOIN memberships m ON u.id=m.user_id WHERE u.status='active' AND m.company_id IN (${marks}) AND m.role_id IN ('procurement','bizdev','finance','operations') ORDER BY u.name`).bind(...ids)
 ]);
 const convert=(res:D1Result)=>res.results.map(x=>camel(x as Record<string,unknown>));
 return c.json({notices:convert(notices),reviews:convert(reviews),people:convert(people),sources:convert(sources).map(x=>x.source===supplier&&!ids.includes(c.env.EGP_COMPANY??'')?{source:supplier,state:'disconnected',detail:'No mailbox for this company'}:x),rules:(await rules(c.env)).filter(r=>ids.includes(r.id))});
});
intake.post('/scan',async c=>{
 const a=c.get('access');
 if(!a.canAnywhere('opportunity.create')&&!a.canAnywhere('approval.decide')&&!a.canAnywhere('system.admin'))fail(403,'forbidden','Procurement access required.');
 const ran=await monitor(c.env,true);
 // A manual check after 06:00 also leaves today's morning brief, if the scheduled one has not run.
 if(ran&&eatHour()>=6)await digest(c.env);
 return c.json({ran});
});
intake.post('/rules',async c=>{
 const a=c.get('access'),db=c.env.DB,v=await Input.from(c);
 const id=v.id('companyId',{required:true})!;
 a.requireVisible('opportunity.view',id);a.require('opportunity.create',id);
 const department=v.oneOf('department',departments),phrases=v.text('phrases',{max:600});
 const profile={id,department,phrases};
 await db.batch([db.prepare('INSERT OR REPLACE INTO watch_rules VALUES(?,?,?)').bind(id,phrases,department),auditStmt(c,{companyId:id,action:'watch.rules',entityType:'watch',entityId:id,after:profile})]);
 const open=await db.prepare(`SELECT source,source_key AS key,title,buyer,url,deadline,published,category,private_company AS company FROM watch_notices WHERE (private_company IS NULL OR private_company=?) AND (deadline>=? OR (deadline IS NULL AND seen>=datetime('now','-30 days')))`).bind(id,today()).all<Item&{source:string}>();
 for(const item of open.results)await ingest(c.env,item.source,[item],[profile]);
 return c.json({ok:true});
});
type Review={id:string;reviewer:string;department:string;status:string;version:number;company_id:string;notice_id:string;due:string};
intake.post('/assign',async c=>{
 const a=c.get('access'),db=c.env.DB,v=await Input.from(c),companyId=v.id('companyId',{required:true})!;
 a.requireVisible('opportunity.view',companyId);a.require('opportunity.create',companyId);
 const notice=v.id('noticeId',{required:true})!,department=v.oneOf('department',departments),reviewer=v.id('reviewer',{required:true})!,due=v.date('due',{required:true})!;
 const n=await db.prepare('SELECT * FROM watch_notices WHERE id=? AND (private_company IS NULL OR private_company=?)').bind(notice,companyId).first<{title:string;deadline:string|null}>();
 if(!n)fail(404,'not_found','Notice unavailable.');
 if(due<today()||(n.deadline&&due>n.deadline))fail(422,'date','Review is due between today and closing.');
 if(!await db.prepare("SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id WHERE u.status='active' AND m.role_id=? AND m.company_id=? AND u.id=?").bind(department,companyId,reviewer).first())fail(422,'reviewer','Choose an active reviewer in this department.');
 const old=await db.prepare('SELECT * FROM watch_reviews WHERE company_id=? AND notice_id=?').bind(companyId,notice).first<Review>();
 const id=old?.id??newId(),version=v.int('version',{required:true}),notes=v.text('notes',{max:900});
 if((old?.version??0)!==version)fail(409,'stale','The assignment changed. Refresh the queue.');
 const change=old?db.prepare("UPDATE watch_reviews SET department=?,reviewer=?,due=?,notes=?,status='assigned',version=version+1,updated=? WHERE id=? AND version=? AND status IN ('matched','assigned','returned','dismissed')").bind(department,reviewer,due,notes,nowIso(),id,version):
 db.prepare("INSERT OR IGNORE INTO watch_reviews(id,notice_id,company_id,department,reviewer,due,reason,notes,status,updated) VALUES(?,?,?,?,?,?,'Manual assignment',?,'assigned',?)").bind(id,notice,companyId,department,reviewer,due,notes,nowIso());
 await runGuarded(c,[change,changedGuard(c),notifyStmt(c,{companyId,userId:reviewer,kind:'watch.assign',title:'Review · '+n.title,body:'Due '+due+' · '+notes,relatedType:'watch',relatedId:id}),auditStmt(c,{companyId,action:'watch.assign',entityType:'watch',entityId:id,before:old,after:{department,reviewer,due,notes}})]);
 return c.json({id});
});
intake.post('/:id/review',async c=>{
 const a=c.get('access'),db=c.env.DB,v=await Input.from(c);
 const r=await db.prepare('SELECT r.*,n.title,n.url,n.deadline,n.source FROM watch_reviews r JOIN watch_notices n ON r.notice_id=n.id WHERE r.id=?').bind(c.req.param('id')).first<Review&{title:string;url:string;deadline:string|null;source:string}>();
 if(!r)fail(404,'not_found','Review unavailable.');
 const companyId=r.company_id;
 a.requireVisible('opportunity.view',companyId);a.require('approval.request',companyId);
 const action=v.oneOf('action',['submit','dismiss'] as const),version=v.int('version',{required:true}),notes=v.text('notes',{required:true,max:1400});
 const mine=r.reviewer===a.user.id&&a.roles.some(m=>m.companyId===companyId&&m.roleId===r.department);
 if(!mine&&!(action==='dismiss'&&a.can('opportunity.create',companyId)))fail(403,'forbidden','Only the assigned reviewer can recommend a bid.');
 const approval=action==='submit'?newId():null;
 const stmts:D1PreparedStatement[]=[];
 if(approval){
   const buyer=v.text('buyer',{required:true,max:160}),closing=v.date('deadline',{required:true})!,due=v.date('due',{required:true})!;
   if(due<today()||due>closing||(r.deadline&&r.deadline!==closing))fail(422,'deadline','Check the decision and closing dates against the notice.');
   stmts.push(db.prepare('UPDATE watch_reviews SET confirmed_buyer=?,confirmed_deadline=? WHERE id=?').bind(buyer,closing,r.id));
   const deciders=(await usersWith(c,'approval.decide',companyId)).filter(id=>id!==a.user.id);
   if(!deciders.length)fail(422,'approver','No independent approver is active for this company.');
   const title=('Bid decision · '+r.title).slice(0,240);
   stmts.push(db.prepare(`INSERT INTO approvals(id,company_id,title,decision_type,supporting_info,related_type,related_id,requester_user_id,status,raised_on,due_on,submitted_at) VALUES(?,?,?,'bid_no_bid',?,'watch',?,?,'submitted',?,?,?)`).bind(approval,companyId,title,[buyer,'Closes '+closing,r.source,r.url,notes].join('\n'),r.id,a.user.id,today(),due,nowIso()),
     ...deciders.map(userId=>notifyStmt(c,{companyId,userId,kind:'approval.requested',title,body:'Decision due '+due,relatedType:'watch',relatedId:r.id})),
     auditStmt(c,{companyId,action:'approval.submit',entityType:'approval',entityId:approval,after:{review:r.id,buyer,closing,due,notes}}));
 }
 stmts.push(db.prepare("UPDATE watch_reviews SET status=?,notes=?,approval_id=?,updated=?,version=version+1 WHERE id=? AND version=? AND status IN ('assigned','returned','matched')").bind(approval?'submitted':'dismissed',notes,approval,nowIso(),r.id,version),changedGuard(c),auditStmt(c,{companyId,action:'watch.'+action,entityType:'watch',entityId:r.id,after:{notes,approval}}));
 await runGuarded(c,stmts);
 return c.json({approval});
});
