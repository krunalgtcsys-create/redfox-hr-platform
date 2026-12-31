import assert from 'node:assert/strict';
import {after,before,test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
let app,url,dir,admin,recruiter,publisher;
const identities={admin:['admin@example.test','Test-admin-pass-51'],recruiter:['recruiter@example.test','Test-recruiter-pass-52'],publisher:['publisher@example.test','Test-publisher-pass-53']};
async function req(path,{method='GET',payload,cookie,origin}={}){
 const isJson=payload&&!(payload instanceof FormData);
 const r=await fetch(url+'/api'+path,{method,headers:{...(isJson?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{}),...(origin?{Origin:origin}:{})},
  body:isJson?JSON.stringify(payload):payload});
 const data=r.headers.get('content-type')?.includes('application/json')?await r.json():Buffer.from(await r.arrayBuffer());
 return {status:r.status,data,cookie:r.headers.get('set-cookie'),headers:r.headers};
}
async function login(role){
 const [email,password]=identities[role],r=await req('/admin/login',{method:'POST',payload:{email,password}});
 assert.equal(r.status,200);assert.equal(r.data.role,role);assert.match(r.cookie,/HttpOnly/);assert.match(r.cookie,/SameSite=Strict/);return r.cookie.split(';')[0];
}
const validJob={title:'Accountant for QA',city:'Ahmedabad',industry:'Banking',workMode:'Hybrid',experience:'2-4 years',description:'Recruitment verification fixture for qualified accounting candidates.',salaryMin:400000,salaryMax:600000};
const pdf=new Uint8Array(Buffer.from('%PDF-1.4\nQA-only test fixture\n%%EOF\n'));
function cv({name='Candidate Test',phone='2025550177',city='Ahmedabad',experience='2 years',consent='true',file=pdf,mime='application/pdf'}={}){
 const f=new FormData();
 for(const [key,value] of Object.entries({name,phone,city,experience,consent}))f.set(key,value);
 f.set('resume',new Blob([file],{type:mime}),'candidate.pdf');return f;
}
before(async()=>{
 dir=await mkdtemp(join(tmpdir(),'redfox-test-'));
 process.env.REDFOX_DATA_DIR=dir;process.env.REDFOX_DEMO_SEED='1';process.env.PORT='0';
 process.env.REDFOX_WEB_ORIGINS='http://localhost:3000';
 for(const [role,[email,password]] of Object.entries(identities)){
  process.env['REDFOX_'+role.toUpperCase()+'_EMAIL']=email;process.env['REDFOX_'+role.toUpperCase()+'_PASSWORD']=password;
 }
 process.env.NODE_ENV='test';
 app=await require('../dist/main.js').bootstrap();
 url=await app.getUrl();
 [admin,recruiter,publisher]=await Promise.all(['admin','recruiter','publisher'].map(login));
});
after(async()=>{await app?.close();if(dir)await rm(dir,{recursive:true,force:true});});
test('health, public content, filtered job pages and bounded pagination',async()=>{
 assert.equal((await req('/health')).data.ok,true);
 assert.match((await req('/content')).data.companyName,/RedFox/);
 const first=await req('/jobs?pageSize=2'),second=await req('/jobs?page=2&pageSize=2');
 assert.equal(first.data.total,6);assert.equal(first.data.items.length,2);assert.ok(second.data.items.every(x=>!first.data.items.some(y=>y.slug===x.slug)));
 assert.equal((await req('/jobs?city=Jaipur&industry=Hospitality')).data.total,1);
 assert.equal((await req('/jobs?page=0')).status,400);
 assert.equal((await req('/jobs?pageSize=200')).data.pageSize,100);
 assert.equal((await req('/jobs/not-present')).status,404);
});
test('employment posting is reviewed before publication and invisible after closure',async()=>{
 const x=await req('/admin/jobs',{method:'POST',payload:validJob,cookie:publisher});assert.equal(x.status,201);assert.equal(x.data.status,'draft');
 assert.equal((await req('/jobs/'+x.data.slug)).status,404);
 assert.equal((await req('/admin/jobs/'+x.data.id,{method:'PATCH',payload:{status:'published'},cookie:publisher})).status,200);
 assert.equal((await req('/jobs/'+x.data.slug)).data.title,validJob.title);
 assert.equal((await req('/admin/jobs/'+x.data.id,{method:'PATCH',payload:{status:'closed'},cookie:publisher})).status,200);
 assert.equal((await req('/jobs/'+x.data.slug+'/applications',{method:'POST',payload:cv()})).status,404);
 assert.equal((await req('/admin/jobs',{method:'POST',payload:{...validJob,salaryMin:700000},cookie:admin})).status,422);
});
test('employer vacancy and callback intake persist in distinct queues and are assigned',async()=>{
 const first=await req('/intake/vacancy',{method:'POST',payload:{companyName:'Demo Test Company',role:'Tester',openings:'3',salaryRange:'4-5 LPA',phone:'+12025550123'}});
 const next=await req('/intake/callback',{method:'POST',payload:{name:'Example Client',phone:'+12025550124',reason:'Discuss vacancy',preferredTime:'Tomorrow'}});
 assert.equal(first.status,201);assert.equal(next.status,201);
 const records=await req('/admin/records?kind=vacancy', {cookie:recruiter});
 assert.equal(records.data.total,1);assert.equal(records.data.items[0].reference,first.data.reference);
 const changed=await req('/admin/records/'+records.data.items[0].id,{method:'PATCH',cookie:recruiter,payload:{status:'qualified',assignee:'Recruiting team',note:'Requirements confirmed.'}});
 assert.equal(changed.data.assignee,'Recruiting team');assert.equal(changed.data.history[0].note,'Requirements confirmed.');
 assert.equal((await req('/admin/records?kind=callback',{cookie:admin})).data.items[0].reference,next.data.reference);
 assert.ok((await req('/admin/overview',{cookie:admin})).data.outbox.queued>=2);
});
test('resume checks type, consent, private access and repeat application idempotence',async()=>{
 assert.equal((await req('/intake/cv',{method:'POST',payload:cv({consent:'false'})})).status,422);
 assert.equal((await req('/intake/cv',{method:'POST',payload:cv({file:Buffer.from('not a file at all')})})).status,415);
 const x=await req('/jobs/sales-executive/applications',{method:'POST',payload:cv()}); assert.equal(x.status,201);
 const duplicate=await req('/jobs/sales-executive/applications',{method:'POST',payload:cv()});
 assert.equal(duplicate.data.reference,x.data.reference);
 assert.equal((await req('/intake/cv',{method:'POST',payload:cv({phone:'+12025550178'})})).status,201);
 const rows=(await req('/admin/records?kind=application',{cookie:recruiter})).data;
 assert.equal(rows.total,1); const resume='/admin/records/'+rows.items[0].id+'/resume';
 assert.equal((await req(resume)).status,401);
 assert.equal((await req(resume,{cookie:publisher})).status,403);
 const result=await req(resume,{cookie:recruiter});assert.equal(result.status,200);assert.match(result.headers.get('content-disposition'),/^attachment/);assert.deepEqual(result.data,Buffer.from(pdf));
});
test('roles, explicit job alerts consent, browser origins and sign-out enforced',async()=>{
 assert.equal((await req('/admin/records',{cookie:publisher})).status,403);
 assert.equal((await req('/admin/jobs',{method:'POST',payload:validJob,cookie:recruiter})).status,403);
 assert.equal((await req('/admin/content',{method:'PATCH',cookie:publisher,payload:{companyName:'RedFox Test'},origin:'https://other.example'})).status,403);
 assert.equal((await req('/admin/content',{method:'PATCH',cookie:publisher,payload:{hours:'Mon to Fri, 9:00 to 18:00'},origin:'http://localhost:3000'})).status,200);
 assert.equal((await req('/content')).data.hours,'Mon to Fri, 9:00 to 18:00');
 assert.equal((await req('/intake/alerts',{method:'POST',payload:{phone:'+12025550121',consent:false}})).status,422);
 const a=await req('/intake/alerts',{method:'POST',payload:{phone:'+12025550121',consent:true}});
 const b=await req('/intake/alerts',{method:'POST',payload:{phone:'+12025550121',consent:true}});
 assert.equal(a.status,201);assert.equal(b.data.reference,a.data.reference);
 assert.equal((await req('/admin/logout',{method:'POST',cookie:publisher})).status,200);
 assert.equal((await req('/admin/session',{cookie:publisher})).status,401);
 assert.equal((await req('/admin/session',{cookie:admin})).status,200);
});
test('restarting Nest keeps jobs and intake records in SQLite',async()=>{
 const before=(await req('/admin/overview',{cookie:admin})).data.records;
 await app.close();app=await require('../dist/main.js').bootstrap();url=await app.getUrl();
 assert.equal((await req('/admin/overview',{cookie:admin})).data.records,before);
 assert.match((await req('/content')).data.hours,/Mon to Fri/);
});

test('recruiters schedule, filter and cancel interviews without changing application stage',async()=>{
 const records=(await req('/admin/records?kind=application',{cookie:recruiter})).data;
 const record=records.items[0],scheduledAt=new Date(Date.now()+3600000).toISOString();
 const data={applicationId:record.id,scheduledAt,mode:'video',location:'https://example.test/meeting',notes:'Discuss experience'};
 const api='/admin/interviews';
 assert.equal((await req(api,{method:'POST',payload:data})).status,401);
 const limited=await login('publisher');
 assert.equal((await req(api,{method:'POST',cookie:limited,payload:data})).status,403);
 assert.equal((await req(api,{method:'POST',cookie:recruiter,payload:{...data,scheduledAt:'2000-01-01T00:00:00Z'}})).status,422);
 assert.equal((await req(api,{method:'POST',cookie:recruiter,payload:{...data,location:'http://example.test/meeting'}})).status,422);
 const created=await req(api,{method:'POST',cookie:recruiter,payload:data});
 assert.equal(created.status,201);assert.equal(created.data.candidateName,'Candidate Test');assert.equal(created.data.status,'scheduled');
 assert.equal((await req(api,{method:'POST',cookie:recruiter,payload:data})).status,409);
 const items=(await req(api+'?upcoming=1&applicationId='+record.id,{cookie:recruiter})).data.items;
 assert.deepEqual(items.map(i=>i.id),[created.data.id]);
 const cancelled=await req(api+'/'+created.data.id,{method:'PATCH',cookie:recruiter,payload:{status:'cancelled'}});
 assert.equal(cancelled.data.status,'cancelled');
 assert.equal((await req(api+'?upcoming=1',{cookie:admin})).data.total,0);
 assert.equal((await req(api+'?status=cancelled',{cookie:admin})).data.total,1);
 assert.equal((await req(api+'/'+created.data.id,{method:'PATCH',cookie:recruiter,payload:{status:'scheduled'}})).status,409);
 assert.equal((await req('/admin/records/'+record.id,{cookie:admin})).data.status,record.status);
});
test('follow-up queue separates due and future records and permits clearing a date',async()=>{
 const record=(await req('/admin/records?kind=callback',{cookie:admin})).data.items[0];
 const api='/admin/records/'+record.id,future=new Date(Date.now()+3600000).toISOString(),past=new Date(Date.now()-3600000).toISOString();
 const edit=followUpAt=>req(api,{method:'PATCH',cookie:recruiter,payload:{followUpAt}});
 assert.equal((await edit('invalid')).status,422);
 assert.equal((await edit(future)).data.followUpAt,future);
 assert.equal((await req('/admin/records?followUp=pending',{cookie:admin})).data.items[0].id,record.id);
 assert.equal((await edit(past)).data.followUpAt,past);
 assert.equal((await req('/admin/records?followUp=due',{cookie:admin})).data.items[0].id,record.id);
 assert.equal((await req('/admin/overview',{cookie:admin})).data.followUps.due,1);
 assert.equal((await edit(null)).data.followUpAt,null);
 assert.equal((await req('/admin/records?followUp=due',{cookie:admin})).data.total,0);
});
