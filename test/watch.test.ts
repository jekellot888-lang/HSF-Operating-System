import {beforeAll,it,expect} from 'vitest';
import {call,env,seedFixtures,newOpportunity,all} from './helpers';
import {parseNotices,reminders} from '../src/worker/watch';
beforeAll(seedFixtures);
it('oversight sees both companies without money, approval or edit rights',async()=>{
 await env.DB.prepare("INSERT INTO users (id,name,short_name,initials,status,is_demo) VALUES ('watch','Watcher','Watch','WA','active',1)").run();
 await env.DB.prepare("INSERT INTO memberships(id,user_id,company_id,role_id) VALUES ('mw','watch',NULL,'oversight')").run();
 const bid=await newOpportunity();
 const session=await call('watch','GET','/session');
 expect(session.json.companies).toHaveLength(2);
 expect(session.json.permissions['co-b']).toContain('opportunity.view');
 expect(session.json.permissions['co-a']).not.toContain('approval.decide');
 const data=(await call('watch','GET','/bootstrap')).json;
 expect(data.opportunities.find((x:{id:string})=>x.id===bid.id).estimatedValueMinor).toBeNull();
 expect((await call('watch','PATCH','/opportunities/'+bid.id,{title:'Edit',version:1})).status).toBe(403);
 expect((await call('watch','POST','/approvals',{companyId:'co-a',title:'Ask'})).status).toBe(403);
});
it('checks bid against requesting company and keeps a decision linked',async()=>{
 const bid=await newOpportunity();
 const req={companyId:'co-a',title:'Go ahead?',relatedType:'opportunity',relatedId:bid.id,decisionType:'bid_no_bid'};
 expect((await call('staff-b','POST','/approvals',{...req,companyId:'co-b'})).status).toBe(404);
 const r=await call('bd-a','POST','/approvals',req);
 expect(r.status).toBe(201);
 expect((await call('chair','GET','/bootstrap')).json.approvals.find((x:{id:string})=>x.id===r.json.id).relatedId).toBe(bid.id);
});
it('reminds procurement, owner and approver only once per milestone',async()=>{
 const bid=await newOpportunity('bd-a','co-a',{deadlineOn:'2027-03-09',ownerUserId:'bd-a'});
 const approval=await call('bd-a','POST','/approvals',{companyId:'co-a',title:'Review',dueOn:'2027-03-03'});
 for(let i=0;i<2;i++)await reminders(env,'2027-03-02');
 const rows=await all("SELECT user_id FROM notifications WHERE kind LIKE 'deadline.%' AND related_id IN (?,?)",bid.id,approval.json.id);
 expect(rows.map(x=>x.user_id).sort()).toEqual(['bd-a','chair','proc-a']);
});
it('normalises public notices, drops duplicate and expired items and blocks repeat tracking',async()=>{
 const entry={id:57,title:'Test',entity:'Buyer',deadline:'2027-03-01 00:00:00',procurement_type:'Works'};
 const list=parseNotices({success:true,data:[entry,entry,{...entry,id:59,deadline:'2026-01-01'}]},'2027-02-01');
 expect(list).toHaveLength(1);
 expect(list[0].procurementType).toBe('works');
 await newOpportunity('bd-a','co-a',{...list[0]});
 expect((await call('bd-a','POST','/opportunities',{...list[0],companyId:'co-a'})).status).toBe(409);
});
