import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);

test('verification broker is opt-in, fixed-host and sends only pseudonymous metadata',async()=>{
 const {askBroker,brokerConfig}=require('../dist/verification/provider.js');
 const env={REDFOX_ENABLE_CHECK_BROKER:'1',REDFOX_CHECK_BROKER_URL:'https://verify.vendor.example.org/v1/checks',
  REDFOX_CHECK_BROKER_HOST:'verify.vendor.example.org',REDFOX_CHECK_BROKER_TOKEN:'mock-provider-only'};
 assert.equal(brokerConfig({...env,REDFOX_ENABLE_CHECK_BROKER:'0'}),null);
 for(const url of ['https://other.vendor.example.org/check','https://verify.vendor.example.org:8443/check','https://verify.vendor.example.org/check?auth=x','https://name:secret@verify.vendor.example.org/check','http://verify.vendor.example.org/check']){
  assert.equal(brokerConfig({...env,REDFOX_CHECK_BROKER_URL:url}),null);
 }
 const cfg=brokerConfig(env);assert.ok(cfg);
 const result=await askBroker({id:'case-123',kind:'resume',email:'private@example.test',cv:'Private resume text'},cfg,async(url,opts)=>{
  assert.equal(url.href,env.REDFOX_CHECK_BROKER_URL);
  assert.equal(opts.redirect,'error');
  assert.equal(opts.headers['Idempotency-Key'],'redfox-verification/case-123');
  assert.deepEqual(JSON.parse(opts.body),{externalReference:'case-123',kind:'resume'});
  return Response.json({caseId:'vendor-123'});
 });
 assert.equal(result,'vendor-123');
 await assert.rejects(()=>askBroker({id:'case-123',kind:'resume'},cfg,async()=>Response.json({caseId:'<script>'})),/invalid/);
 await assert.rejects(()=>askBroker({id:'case-123',kind:'resume'},cfg,async()=>new Response('x'.repeat(4000))),/large/);
});

test('staff roles, opt-in and one-time consent gate human review; no hiring stage is changed',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'redfox-checks-'));
 let app;
 try{
  const parser=join(dir,'fixture-pdf-text');
  await writeFile(parser,'#!/bin/sh\nprintf "Synthetic skills: testing, design and delivery.\\n"\n',{mode:0o700});
  Object.assign(process.env,{
   REDFOX_DATA_DIR:dir,PORT:'0',NODE_ENV:'test',REDFOX_DEMO_SEED:'1',REDFOX_ENABLE_EMAIL:'0',REDFOX_ENABLE_CHECK_BROKER:'0',
   REDFOX_ADMIN_EMAIL:'verification-admin@example.test',REDFOX_ADMIN_PASSWORD:'Synthetic_checks_only_2026!',
   REDFOX_PUBLISHER_EMAIL:'verification-publisher@example.test',REDFOX_PUBLISHER_PASSWORD:'Synthetic_checks_pub_only_2026!',
   REDFOX_PDFTOTEXT_BIN:parser,
  });
  app=await require('../dist/main.js').bootstrap();
  const api=(await app.getUrl())+'/api';
  async function res(path,{cookie,data,body,method}={}){
   const r=await fetch(api+path,{method:method??(data||body?'POST':'GET'),headers:{...(cookie?{Cookie:cookie}:{}),...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):body});
   const x=await r.json();
   return {status:r.status,x,cookie:r.headers.get('set-cookie'),headers:r.headers};
  }
  async function sign(email,password){
   const out=await res('/admin/login',{data:{email,password}});assert.equal(out.status,200);return out.cookie.split(';')[0];
  }
  const admin=await sign(process.env.REDFOX_ADMIN_EMAIL,process.env.REDFOX_ADMIN_PASSWORD);
  const publisher=await sign(process.env.REDFOX_PUBLISHER_EMAIL,process.env.REDFOX_PUBLISHER_PASSWORD);
  const {Store}=require('../dist/storage/database.js');
  const store=app.get(Store),recordId=randomUUID(),date=new Date().toISOString();
  await mkdir(join(dir,'resumes'),{recursive:true});
  await writeFile(join(dir,'resumes','synthetic.pdf'),'%PDF-1.4\nSynthetic CV fixture only.\n%%EOF\n');
  store.db.prepare("INSERT INTO records(id,reference,kind,phone,status,payload,resume_path,resume_mime,resume_name,resume_state,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
   .run(recordId,'RF-CHECKS-QA','application','+12025550174','received',JSON.stringify({name:'Synthetic Applicant'}),'synthetic.pdf','application/pdf','synthetic.pdf','local-unscanned',date,date);
  const url='/admin/verification';
  const candidate='/verification/consent';
  const create=async(kind,mode)=>res(url,{cookie:admin,data:{recordId,kind,mode,purpose:'Synthetic recruitment verification fixture'}});
  assert.equal((await res(url)).status,401);
  assert.equal((await res(url,{cookie:publisher})).status,403);
  const retry=await create('background','local');assert.equal(retry.status,201);assert.equal(retry.x.case.status,'awaiting-consent');
  assert.match(retry.x.consentToken,/^[a-f0-9]{64}$/);
  assert.equal((await create('background','local')).status,409);
  const caseId=retry.x.case.id;
  assert.equal((await res(url+'/'+caseId+'/review',{cookie:admin,data:{notes:'No checks until consent'}})).status,409);
  const rotated=await res(url+'/'+caseId+'/consent',{cookie:admin,data:{}});
  assert.equal(rotated.status,201);
  assert.notEqual(retry.x.consentToken,rotated.x.consentToken);
  assert.equal((await res(candidate+'/preview',{data:{token:retry.x.consentToken}})).status,404);
  const secret=rotated.x.consentToken;
  const preview=await res(candidate+'/preview',{data:{token:secret}});
  assert.equal(preview.status,200);assert.equal(preview.x.kind,'Background check');
  assert.equal(preview.headers.get('cache-control'),'no-store');
  assert.doesNotMatch(JSON.stringify(preview.x),/Synthetic Applicant|2025550174/);
  assert.equal((await res(candidate,{data:{token:secret,accept:false}})).x.accepted,false);
  assert.equal((await res(candidate,{data:{token:secret,accept:true}})).status,404);
  const local=await create('background','local');
  assert.equal((await res(candidate,{data:{token:local.x.consentToken,accept:true}})).x.accepted,true);
  const verified=await res(url+'/'+local.x.case.id+'/review',{cookie:admin,data:{notes:'Human review recorded, no sensitive detail.'}});
  assert.equal(verified.status,201);assert.equal(verified.x.status,'complete');
  const pdf=await create('resume','local');
  const extract=await res(url+'/'+pdf.x.case.id+'/extract',{cookie:admin,data:{}});
  assert.equal(extract.status,201);assert.equal(extract.x.status,'review');assert.match(extract.x.extract,/Synthetic skills/);
  const assessment=await create('assessment','local');
  assert.equal((await res(url+'/'+assessment.x.case.id+'/review',{cookie:admin,data:{notes:'Reviewed by staff',score:101}})).status,422);
  assert.equal((await res(url+'/'+assessment.x.case.id+'/review',{cookie:admin,data:{notes:'Reviewed by staff',score:76}})).x.score,76);
  const external=await create('assessment','external');
  assert.equal((await res(candidate,{data:{token:external.x.consentToken,accept:true}})).status,200);
  assert.equal((await res(url+'/'+external.x.case.id+'/submit',{cookie:admin,data:{}})).status,503);
  const list=await res(url+'?pageSize=20',{cookie:admin});
  assert.equal(list.status,200);assert.equal(list.x.total,5);
  assert.doesNotMatch(JSON.stringify(list.x),new RegExp(retry.x.consentToken));
  assert.doesNotMatch(JSON.stringify(list.x),/Synthetic skills/);
  assert.equal((await res('/admin/records/'+recordId,{cookie:admin})).x.status,'received');
 }finally{await app?.close();await rm(dir,{recursive:true,force:true});}
});
