import assert from 'node:assert/strict';
import {after,before,test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
let app,url,dir,staff;
async function request(path,{method='GET',data,cookie}={}){
 const json=data!==undefined&&!(data instanceof FormData);
 const r=await fetch(url+'/api'+path,{method,headers:{...(json?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{})},body:json?JSON.stringify(data):data});
 const content=r.headers.get('content-type')??'';
 return {status:r.status,data:content.includes('application/json')?await r.json():await r.text(),cookie:r.headers.get('set-cookie')?.split(';')[0],headers:r.headers};
}
const post=(path,data,cookie)=>request(path,{method:'POST',data,cookie});
const patch=(path,data,cookie)=>request(path,{method:'PATCH',data,cookie});
const password='portal-fixture-password-44';
const payload={companyName:'Example Portal Test',role:'Example role',openings:1,salaryRange:'Competitive',phone:'2025550190'};
const pdf=new Blob([Buffer.from('%PDF-1.4\nLocal sample\n%%EOF\n')],{type:'application/pdf'});
function applicant(phone){const d=new FormData();for(const [k,v] of Object.entries({name:'Example Applicant',phone,city:'Pune',experience:'2 years',consent:'true'}))d.set(k,v);d.set('resume',pdf,'synthetic.pdf');return d;}
async function exchange(reference){
 const issued=await post('/admin/portals/issue',{reference},staff);
 assert.equal(issued.status,201);
 const client=await post('/portal/exchange',{key:issued.data.key});
 assert.equal(client.status,200);
 assert.match(client.headers.get('set-cookie'),/HttpOnly/);assert.match(client.headers.get('set-cookie'),/SameSite=Strict/);
 assert.equal((await post('/portal/exchange',{key:issued.data.key})).status,401);
 return {...client,recordId:issued.data.recordId,key:issued.data.key};
}
before(async()=>{
 dir=await mkdtemp(join(tmpdir(),'redfox-portals-test-'));
 Object.assign(process.env,{REDFOX_DATA_DIR:dir,REDFOX_DEMO_SEED:'1',REDFOX_ADMIN_EMAIL:'test-portals@example.test',REDFOX_ADMIN_PASSWORD:password,PORT:'0',NODE_ENV:'test',REDFOX_GOOGLE_CALENDAR_ENABLED:'0'});
 app=await require('../dist/main.js').bootstrap();url=await app.getUrl();
 const auth=await post('/admin/login',{email:process.env.REDFOX_ADMIN_EMAIL,password});assert.equal(auth.status,200);staff=auth.cookie;
});
after(async()=>{await app?.close();if(dir)await rm(dir,{recursive:true,force:true});});

test('one-time employer keys isolate shortlist data, feedback and revocation from another case',async()=>{
 const first=await post('/intake/vacancy',payload),second=await post('/intake/vacancy',{...payload,companyName:'Other Employer',phone:'2025550191'});
 const a=await exchange(first.data.reference),b=await exchange(second.data.reference);
 assert.equal((await request('/portal/case')).status,401);
 assert.equal((await request('/portal/case',{cookie:a.cookie})).data.companyName,payload.companyName);
 const shared=await post('/admin/portals/shortlist/'+a.recordId,{label:'Alias A',summary:'An authorized anonymized example.'},staff);
 assert.equal(shared.status,201);
 assert.equal((await request('/portal/case',{cookie:b.cookie})).data.shortlist.length,0);
 assert.equal((await post('/portal/shortlist/'+shared.data.id+'/feedback',{decision:'approve'},b.cookie)).status,404);
 assert.equal((await post('/portal/shortlist/'+shared.data.id+'/feedback',{decision:'discuss',note:'Please review'},a.cookie)).status,201);
 assert.equal((await request('/admin/portals/shortlist/'+a.recordId,{cookie:staff})).data[0].decision,'discuss');
 assert.equal((await patch('/portal/profile',{name:'Not a candidate',city:'Pune',experience:'2 years',email:''},a.cookie)).status,403);
 assert.equal((await post('/admin/portals/revoke/'+a.recordId,{},staff)).status,201);
 assert.equal((await request('/portal/case',{cookie:a.cookie})).status,401);
 assert.equal((await request('/portal/case',{cookie:b.cookie})).status,200);
});

test('candidate can update own profile and CV, save jobs, claim capacity, reschedule and export private reminders',async()=>{
 const job=(await request('/jobs/sales-executive')).data;
 const a=await exchange((await post('/jobs/sales-executive/applications',applicant('2025550192'))).data.reference);
 const b=await exchange((await post('/jobs/sales-executive/applications',applicant('2025550193'))).data.reference);
 assert.equal((await patch('/portal/profile',{name:'Updated Candidate',city:'Mumbai',experience:'4 years',email:'candidate@example.test'},a.cookie)).status,200);
 const replacement=new FormData();replacement.set('resume',pdf,'synthetic-new.pdf');
 assert.equal((await post('/portal/resume',replacement,a.cookie)).status,201);
 assert.equal((await patch('/portal/jobs/'+job.id,{saved:true},a.cookie)).status,200);
 const aView=await request('/portal/case',{cookie:a.cookie}),bView=await request('/portal/case',{cookie:b.cookie});
 assert.equal(aView.data.profile.name,'Updated Candidate');assert.equal(aView.data.saved[0].id,job.id);assert.equal(bView.data.saved.length,0);
 const slot={jobId:job.id,startsAt:new Date(Date.now()+86400000).toISOString(),minutes:30,capacity:1,mode:'onsite',location:'Conference room'};
 const first=await post('/admin/portals/slots',slot,staff),second=await post('/admin/portals/slots',{...slot,startsAt:new Date(Date.now()+172800000).toISOString()},staff);
 assert.equal(first.status,201);assert.equal(second.status,201);
 const contestants=[a,b];
 const concurrent=await Promise.all(contestants.map(c=>post('/portal/appointment',{slotId:first.data.id},c.cookie)));
 assert.deepEqual(concurrent.map(q=>q.status).sort(),[201,409]);
 const won=concurrent.findIndex(x=>x.status===201),winner=contestants[won],loser=contestants[1-won],booked=concurrent[won].data.id;
 assert.equal((await request('/portal/calendar/'+booked,{cookie:loser.cookie})).status,404);
 const calendar=await request('/portal/calendar/'+booked,{cookie:winner.cookie});
 assert.equal(calendar.status,200);assert.match(calendar.headers.get('content-type'),/text\/calendar/);assert.match(calendar.data,/TRIGGER:-PT1H/);
 assert.equal((await patch('/portal/interviews/'+booked+'/response',{response:'accept'},winner.cookie)).status,200);
 const staffView=await request('/admin/portals/calendar',{cookie:staff});
 assert.equal(staffView.data.rows.find(x=>x.id===booked).response,'accept');
 const moved=await post('/portal/appointment',{slotId:second.data.id},winner.cookie);assert.equal(moved.status,201);assert.equal(moved.data.id,booked);
 assert.equal((await post('/portal/appointment',{slotId:first.data.id},loser.cookie)).status,201);
 assert.equal((await post('/admin/portals/calendar/'+booked+'/sync',{},staff)).status,503);
});

test('Google Calendar adapter creates stable private events, retries conflict, and never adds attendees',async()=>{
 const {syncGoogleCalendar,googleCalendarConfig}=require('../dist/portals/google-calendar.js');
 assert.equal(googleCalendarConfig({}),undefined);
 const config={calendarId:'calendar@example.test',clientId:'synthetic-client',clientSecret:'synthetic-secret',refreshToken:'synthetic-refresh'};
 const event={id:'a1234567-1234-1234-abcd-a12345678901',date:'2027-02-01T09:00:00.000Z',minutes:45,cancelled:false};
 const calls=[];
 const res=await syncGoogleCalendar(config,event,async(url,init)=>{
  calls.push([url,init]);
  if(url.includes('oauth2.googleapis.com'))return Response.json({access_token:'synthetic-access'});
  if(init.method==='PUT')return new Response(null,{status:calls.length===2?404:200});
  if(init.method==='POST')return new Response(null,{status:409});
  return new Response(null,{status:500});
 });
 assert.equal(res.status,'synced');assert.equal(calls.length,4);
 const body=JSON.parse(calls[2][1].body);
 assert.equal(body.id,event.id.replace(/-/g,''));assert.equal(body.visibility,'private');assert.equal(body.attendees,undefined);assert.equal(body.end.dateTime,'2027-02-01T09:45:00.000Z');
 assert.ok(calls.slice(1).every(([url])=>url.includes('sendUpdates=none')));
});
