import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {generateKeyPairSync} from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {SheetsAdapter,SheetsError,managedTabs,sheetsConfig,snapshots}=require('../dist/integrations/sheets.js');
const {Store}=require('../dist/storage/database.js');

test('Sheets snapshot contains no applicant data and no default credentials',async()=>{
 assert.equal(sheetsConfig({}),undefined);
 const dir=await mkdtemp(join(tmpdir(),'redfox-sheet-test-'));
 process.env.REDFOX_DATA_DIR=dir;
 const store=new Store();
 try{
  const now=new Date().toISOString();
  const insert=store.db.prepare("INSERT INTO records(id,reference,kind,phone,email,status,payload,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)");
  insert.run('2','RF-TWO','cv','2025550181','name@example.test','received','{"name":"Hidden name"}',now,now);
  insert.run('1','RF-ONE','vacancy','2025550182','name@example.test','received','{"resume":"Private resume path"}',now,now);
  const snap=snapshots(store);
  assert.deepEqual(snap.map(s=>s.rows[1][0]),['RF-ONE','RF-TWO']);
  assert.doesNotMatch(JSON.stringify(snap),/202555018|@example|Hidden name|Private resume/);
 }finally{store.onModuleDestroy();await rm(dir,{recursive:true,force:true});}
});

test('Sheets batches deterministic row replacement, avoids formulas and blocks unrelated tabs',async()=>{
 const key=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'});
 const config={id:'test-spreadsheet',email:'test@example.test',key};
 const remote=[];const writes=[];
 const mock=async(url,request)=>{
  if(url.includes('oauth2.googleapis.com')){
   assert.match(request.body.get('assertion'),/^[\w-]+\.[\w-]+\.[\w-]+$/);
   return Response.json({access_token:'fake',expires_in:3600});
  }
  if(request.method==='GET')return Response.json({sheets:remote.map(properties=>({properties}))});
  const batch=JSON.parse(request.body);writes.push(batch);
  for(const op of batch.requests)if(op.addSheet)remote.push(op.addSheet.properties);
  return Response.json({ok:true});
 };
 const adapter=new SheetsAdapter(config,mock);
 const snap=managedTabs.map(t=>({...t,rows:[['reference'],['=literal, not a formula']]}));
 await adapter.reconcile(snap);
 await adapter.reconcile(snap);
 assert.equal(writes[0].requests.filter(x=>x.addSheet).length,2);
 assert.equal(writes[1].requests.filter(x=>x.addSheet).length,0);
 const patches=writes[1].requests.filter(x=>x.updateCells).map(x=>x.updateCells);
 assert.deepEqual(patches[0].rows[1].values[0].userEnteredValue,{stringValue:'=literal, not a formula'});
 assert.equal(patches[0].range.endRowIndex,1000);
 remote[0].title='Unrelated contents';
 await assert.rejects(()=>adapter.reconcile(snap),e=>e instanceof SheetsError&&e.code==='managed-tab-conflict');
 assert.equal(writes.length,2);
 const retry=new SheetsAdapter(config,async()=>new Response(null,{status:429}));
 await assert.rejects(()=>retry.reconcile(snap),e=>e.retryable===true&&e.code==='provider-http-429');
});

test('role-restricted referral tracking and partner feeds protect intake data',async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'redfox-int-test-'));let app;
 try{
  Object.assign(process.env,{REDFOX_DATA_DIR:tmp,PORT:'0',NODE_ENV:'test',REDFOX_PUBLIC_ORIGIN:'https://redfox.example.test',
   REDFOX_ADMIN_EMAIL:'admin-int@example.test',REDFOX_ADMIN_PASSWORD:'Synthetic_alpha2026!',
   REDFOX_RECRUITER_EMAIL:'recruit-int@example.test',REDFOX_RECRUITER_PASSWORD:'Synthetic_bravo2026!',
   REDFOX_ENABLE_SHEETS:'0',REDFOX_DEMO_SEED:'1',REDFOX_ENABLE_EMAIL:'0'});
  app=await require('../dist/main.js').bootstrap();const api=(await app.getUrl())+'/api';
  const call=(path,{method='GET',cookie,body}={})=>fetch(api+path,{
   method:body&&method==='GET'?'POST':method,headers:{...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,
  });
  const login=async(email,password)=>{const r=await call('/admin/login',{body:{email,password}});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];};
  const admin=await login(process.env.REDFOX_ADMIN_EMAIL,process.env.REDFOX_ADMIN_PASSWORD);
  const recruiter=await login(process.env.REDFOX_RECRUITER_EMAIL,process.env.REDFOX_RECRUITER_PASSWORD);
  const ref='/admin/integrations/referrals',feeds='/admin/integrations/partners',sheet='/admin/integrations/sheets';
  assert.equal((await call(ref)).status,401);
  assert.equal((await call(sheet,{cookie:recruiter})).status,403);
  assert.equal((await (await call(sheet+'/reconcile',{cookie:admin,body:{}})).json()).configured,false);
  const link={code:'agency-demo',source:'partner',label:'QA partner',active:true};
  assert.equal((await call(ref,{cookie:recruiter,body:link})).status,403);
  assert.equal((await call(ref,{cookie:admin,body:{...link,source:'unregistered'}})).status,422);
  assert.equal((await call(ref,{cookie:admin,body:link})).status,201);
  assert.equal((await call('/referrals/agency-demo')).status,200);
  assert.equal((await call('/referrals/fake')).status,404);
  const vacancy={companyName:'Hidden employer',role:'QA analyst',openings:1,salaryRange:'5–7 LPA',phone:'+12025550177'};
  assert.equal((await call('/intake/vacancy',{body:vacancy,cookie:'redfox_referral=agency-demo'})).status,201);
  assert.equal((await call('/intake/vacancy',{body:{...vacancy,phone:'+12025550178'},cookie:'redfox_referral=fake'})).status,201);
  let r=await (await call(ref,{cookie:recruiter})).json();
  assert.equal(r.attribution.length,1);assert.equal(r.attribution[0].status,'pending');
  const at='/admin/integrations/attribution/'+r.attribution[0].recordId;
  assert.equal((await call(at,{method:'PATCH',cookie:recruiter,body:{status:'accepted'}})).status,200);
  assert.equal((await call(at,{method:'PATCH',cookie:recruiter,body:{status:'rejected'}})).status,409);
  r=await (await call(ref,{cookie:recruiter})).json();
  assert.doesNotMatch(JSON.stringify(r),/Hidden employer|2025550177/);
  assert.equal(r.attribution[0].status,'accepted');

  const demo=await (await call('/jobs')).json();
  const post={code:'external-board',label:'QA board',active:true,jobIds:[demo.items[0].id]};
  assert.equal((await call(feeds,{cookie:admin,body:post})).status,400);
  const role={title:"Analyst & Tester",city:"Ahmedabad",industry:"IT",workMode:"Hybrid",experience:"3 years",description:"Review & evaluate sample materials.",status:'draft'};
  const created=await call('/admin/jobs',{cookie:admin,body:role});
  assert.equal(created.status,201);const j=await created.json();
  assert.equal((await call(feeds,{cookie:admin,body:{...post,jobIds:[j.id]}})).status,400);
  assert.equal((await call('/admin/jobs/'+j.id,{cookie:admin,method:'PATCH',body:{status:'published'}})).status,200);
  assert.equal((await call(feeds,{cookie:admin,body:{...post,jobIds:[j.id,j.id]}})).status,201);
  const url='/feeds/jobs/external-board.xml';const feed=await call(url);
  assert.equal(feed.status,200);const xml=await feed.text();
  assert.match(xml,/Analyst &amp; Tester/);
  assert.doesNotMatch(xml,/Demo opening|Hidden employer|2025550177/);
  assert.equal((xml.match(/<job>/g)||[]).length,1);
  assert.equal((await call('/admin/jobs/'+j.id,{cookie:admin,method:'PATCH',body:{status:'closed'}})).status,200);
  assert.doesNotMatch(await (await call(url)).text(),/<job>/);
 }finally{await app?.close();await rm(tmp,{recursive:true,force:true});}
});
