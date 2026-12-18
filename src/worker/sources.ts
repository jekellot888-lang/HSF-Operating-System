import type { Env } from './core';
import { today } from './core';
import { isIsoDate } from '../shared/rules';
import { notices } from './watch';

export type Item = {key:string;title:string;buyer:string;url:string;deadline:string|null;published:string|null;category:string;company?:string};
type Result = {items:Item[];scanned:number;partial?:boolean};
export const papers={'Daily Monitor':'monitor.co.ug','New Vision':'newvision.co.ug'};
export const supplier='eGP 2.0';
export const sources=['PPDA',...Object.keys(papers),supplier];
const decode=(s:string)=>s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/&(?:amp|lt|gt|quot|apos|#39|#x27|#8217|#160);/gi,x=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&#39;':"'",'&#x27;':"'",'&#8217;':'’','&#160;':' '}[x]??x)).trim();
const belongs=(host:string,domain:string)=>host===domain||host.endsWith('.'+domain);
const clean=(s:string)=>decode(s).replace(/\s+/g,' ').trim();
const signal=/\b(?:invitation (?:for|to) (?:sealed |open |submit )?(?:bids?|tenders?|proposals?|prequalif\w*)|bid notice|tender notice|request for (?:expressions? of interest|quotations?|proposals?)|call for (?:bids?|applications?|proposals?|tenders?)|invites? (?:sealed |eligible |interested )?(?:bids?|bidders|tenders?|suppliers)|pre-?qualification (?:of|notice)|supply (?:and installation )?of|procurement of|seeks (?:bids|suppliers|contractors)|tenders? for|bids? for)\b/i;
export function headlines(xml:string,paper:keyof typeof papers,now=Date.now()):Result {
  if(!xml.includes('<channel>')||!xml.includes('</rss>'))throw Error('Invalid RSS');
  const rows=xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/g)??[];
  const items:Item[]=[];
  for(const row of rows){
    try {
      const field=(tag:string)=>decode(row.match(new RegExp('<'+tag+'[^>]*>([\\s\\S]*?)</'+tag+'>'))?.[1]??'');
      const host=new URL(row.match(/<source\s+url="([^"]+)"/)?.[1]??'').hostname;
      const link=new URL(field('link')),date=Date.parse(field('pubDate'));
      const title=clean(field('title')).replace(/ - (Daily Monitor|New Vision|NewVision.co.ug)( - NewVision.co.ug)?$/i,'');
      if(!belongs(host,papers[paper])||link.origin!=='https://news.google.com'||!link.pathname.startsWith('/rss/articles/')||!Number.isFinite(date)||date<now-30*86400000||date>now+86400000||!signal.test(title))continue;
      if(/\b(?:award(?:ed)?|cancelled|canceled|closed|fraud|scam|probe|suspended)\b/i.test(title))continue;
      items.push({key:link.pathname,title:title.slice(0,240),buyer:'',url:link.href,deadline:null,published:new Date(date).toISOString().slice(0,10),category:''});
    }catch{continue}
  }
  return {items,scanned:rows.length};
}
async function get(url:string,init:RequestInit={}){
 const response=await fetch(url,{...init,redirect:'manual',signal:AbortSignal.timeout(14000)});
 if(!response.ok)throw Error('Source unavailable');
 return response;
}
export async function paperFeed(paper:keyof typeof papers){
 const q='site:'+papers[paper]+' ("invitation to bid" OR "bid notice" OR "tenders" OR "invitation for bids" OR "prequalification" OR "request for proposals" OR "procurement of" OR "supply of") when:30d';
 const response=await get('https://news.google.com/rss/search?'+new URLSearchParams({q,hl:'en-UG',gl:'UG',ceid:'UG:en'}));
 return headlines(await response.text(),paper);
}
export function configured(env:Env){
 return !!(env.GMAIL_CLIENT_ID&&env.GMAIL_CLIENT_SECRET&&env.GMAIL_REFRESH_TOKEN&&env.EGP_COMPANY&&env.EGP_SENDERS);
}
type Part={headers?:{name:string;value:string}[];parts?:Part[];mimeType?:string;body?:{data?:string}};
type Message={id:string;internalDate:string;payload:Part};
function content(p:Part):string {
 if(p.parts)return p.parts.map(content).join('\n');
 if(!p.body?.data||!['text/plain','text/html'].includes(p.mimeType??''))return '';
 const raw=p.body.data.replace(/-/g,'+').replace(/_/g,'/');
 return new TextDecoder().decode(Uint8Array.from(atob(raw),c=>c.charCodeAt(0))).slice(0,80000);
}
// Never persist an email body, an attachment or a personalised sign-in link.
export function supplierNotice(msg:Message,senders:string[],company:string):Item|null{
 const header=(key:string)=>msg.payload.headers?.find(h=>h.name.toLowerCase()===key)?.value??'';
 const from=header('from').toLowerCase().trim();
 const sender=from.match(/<([^<>]+)>/)?.[1]??from;
 const domain=sender.split('@')[1];
 const auth=header('authentication-results').toLowerCase();
 if(!senders.includes(sender)||!domain||!/^mx\.google\.com;/.test(auth)||!/\bdmarc=pass\b/.test(auth)||auth.match(/header\.from=([a-z0-9.-]+)/)?.[1]!==domain)return null;
 const subject=clean(header('subject'));
 const body=decode(content(msg.payload).replace(/<[^>]+>/g,' ')).replace(/[ \t]+/g,' ');
 if(!/\b(?:bid notice|invitation|tender|procurement opportunity|new opportunity|bidding opportunity|request for proposals|expression of interest)\b/i.test(subject+' '+body.slice(0,700))||/password|otp|verification code|award notice|best evaluated|withdrawn|cancell?ed/i.test(subject))return null;
 const title=clean(body.match(/(?:subject of procurement|tender title|procurement title|bid title)\s*:\s*([^\r\n]+)/i)?.[1]??subject).slice(0,240);
 const buyer=clean(body.match(/(?:procuring entity|pde|buyer)\s*:\s*([^\r\n]+)/i)?.[1]??'').slice(0,160);
 const closing=body.match(/(?:deadline|closing date|bid submission date)\s*:\s*(\d{4}-\d\d-\d\d)/i)?.[1];
 const ref=body.match(/(?:procurement reference(?: number| no\.?)?|reference number)\s*:\s*([a-z0-9/_-]{6,120})/i)?.[1];
 if(!title)return null;
 return {key:company+':'+(ref?.toLowerCase()??msg.id),title,buyer,url:'https://egp.go.ug/egp/notices/bid-notices',deadline:closing&&isIsoDate(closing)?closing:null,published:new Date(Number(msg.internalDate)).toISOString().slice(0,10),category:'',company};
}
async function mailbox(env:Env):Promise<Result>{
 const senders=env.EGP_SENDERS!.toLowerCase().split(',').map(s=>s.trim());
 if(senders.some(s=>!/^[\w.+-]+@[\w.-]+$/.test(s)))throw Error('Sender configuration');
 const token=await (await get('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({client_id:env.GMAIL_CLIENT_ID!,client_secret:env.GMAIL_CLIENT_SECRET!,refresh_token:env.GMAIL_REFRESH_TOKEN!,grant_type:'refresh_token'})})).json<{access_token:string}>();
 const gmail=async <T>(path:string)=>(await get('https://gmail.googleapis.com/gmail/v1/users/me/messages'+path,{headers:{Authorization:'Bearer '+token.access_token}})).json<T>();
 const q='newer_than:14d {'+senders.map(s=>'from:'+s).join(' ')+'}';
 const list=await gmail<{messages?:{id:string}[];nextPageToken?:string}>('?'+new URLSearchParams({q,maxResults:'30'}));
 const items:Item[]=[];
 for(const m of (list.messages??[]).reverse()){
   const msg=await gmail<Message>('/'+encodeURIComponent(m.id)+'?format=full');
   const item=supplierNotice(msg,senders,env.EGP_COMPANY!);
   if(item)items.push(item);
 }
 return {scanned:list.messages?.length??0,items,partial:!!list.nextPageToken};
}
export async function collect(source:string,env:Env):Promise<Result>{
 if(source===supplier)return mailbox(env);
 if(source in papers)return paperFeed(source as keyof typeof papers);
 const data=await notices(env);
 if(data.stale||data.checkedAt.slice(0,10)>today())throw Error('PPDA stale');
 return {scanned:data.items.length,items:data.items.map(i=>({key:i.sourceUrl,url:i.sourceUrl,title:i.title,buyer:i.entityName,deadline:i.deadlineOn,published:null,category:i.procurementType}))};
}
