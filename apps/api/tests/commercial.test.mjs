import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
const require=createRequire(import.meta.url);
test('commercial approvals, joining, replacement, renewals and invoice ledger; invalid transitions do not mutate',async()=>{
 const root=await mkdtemp(join(tmpdir(),'redfox-commercial-'));
 let app;
 try{
  Object.assign(process.env,{NODE_ENV:'test',PORT:'0',REDFOX_DATA_DIR:root,REDFOX_DEMO_SEED:'1',
    REDFOX_ADMIN_EMAIL:'admin@example.test',REDFOX_ADMIN_PASSWORD:'Synthetic_Admin_282!',
    REDFOX_RECRUITER_EMAIL:'recruiter@example.test',REDFOX_RECRUITER_PASSWORD:'Synthetic_Recruiter_282!',
    REDFOX_PUBLISHER_EMAIL:'publisher@example.test',REDFOX_PUBLISHER_PASSWORD:'Synthetic_Publisher_282!'});
  require('reflect-metadata');
  const {Module}=require('@nestjs/common'),{NestFactory}=require('@nestjs/core');
  const {CommercialModule}=require('../dist/commercial/commercial.js');
  const {StaffModule}=require('../dist/staff/staff.js'),{StorageModule,Store}=require('../dist/storage/database.js');
  class CommercialTestModule{}
  Module({imports:[StorageModule,StaffModule,CommercialModule]})(CommercialTestModule);
  app=await NestFactory.create(CommercialTestModule,{logger:false,abortOnError:false});
  app.setGlobalPrefix('api');await app.listen(0,'127.0.0.1');
  const base=(await app.getUrl())+'/api';
  async function req(path,{method='GET',body,cookie}={}){
   const form=body instanceof FormData;
   const r=await fetch(base+path,{method,body:form?body:body?JSON.stringify(body):undefined,headers:{...(body&&!form?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{})}});
   return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
  }
  async function sign(email,password){const x=await req('/admin/login',{method:'POST',body:{email,password}});assert.equal(x.status,200);assert.ok(x.cookie);return x.cookie;}
  const admin=await sign('admin@example.test','Synthetic_Admin_282!'),recruiter=await sign('recruiter@example.test','Synthetic_Recruiter_282!'),publisher=await sign('publisher@example.test','Synthetic_Publisher_282!');
  const c='/admin/commercial';
  const post=(path,body,cookie=admin)=>req(c+path,{method:'POST',body,cookie});
  const patch=(path,body,cookie=admin)=>req(c+path,{method:'PATCH',body,cookie});
  const get=(path,cookie=admin)=>req(c+path,{cookie});
  assert.equal((await req(c+'/offers')).status,401);
  assert.equal((await get('/offers',publisher)).status,403);
  assert.equal((await get('/invoices',recruiter)).status,403);
  assert.equal((await post('/agreements',{},recruiter)).status,403);
  const d=(diff)=>new Date(Date.now()+diff*86400000).toISOString().slice(0,10),today=d(0);
  const rawAgreement={client:'Synthetic Employer',reference:'COMM-2026-1',startDate:today,renewalDate:d(60),defaultFeePaise:230000,terms:'Only synthetic recruitment terms.'};
  assert.equal((await post('/agreements',{...rawAgreement,renewalDate:d(-1)})).status,422);
  const agreement=await post('/agreements',rawAgreement);
  assert.equal(agreement.status,201);const aid=agreement.data.id;
  assert.equal((await post('/agreements',rawAgreement)).status,409);
  assert.equal((await patch('/agreements/'+aid,{action:'activate'})).data.status,'active');
  assert.equal((await patch('/agreements/'+aid,{action:'renew',renewalDate:d(30)})).status,409);
  assert.equal((await patch('/agreements/'+aid,{action:'renew',renewalDate:d(90)})).data.renewalDate,d(90));
  const db=app.get(Store).db, applicationId=randomUUID(), ref='RF-QA-COMMERCIAL';
  const job=db.prepare("SELECT id FROM jobs WHERE slug='sales-executive'").get();
  const at=new Date().toISOString();
  db.prepare("INSERT INTO records(id,reference,kind,job_id,phone,status,payload,created_at,updated_at) VALUES(?,?,'application',?,?,'shortlisted',?,?,?)")
   .run(applicationId,ref,job.id,'+12025550176',JSON.stringify({name:'Synthetic Person'}),at,at);
  const eligible=await get('/applications',recruiter);assert.equal(eligible.status,200);
  assert.equal(eligible.data.items.find(x=>x.reference===ref)?.id,applicationId);
  const offerBody={applicationId,agreementId:aid,salaryPaise:52000000,feePaise:223456,offerExpires:d(7),plannedJoin:d(3),guaranteeDays:30};
  assert.equal((await post('/offers',{...offerBody,feePaise:9.99},recruiter)).status,422);
  const created=await post('/offers',offerBody,recruiter);assert.equal(created.status,201);
  const oid=created.data.id;
  assert.equal((await post('/offers',offerBody,recruiter)).status,409);
  assert.equal((await patch('/offers/'+oid,{action:'accept'},recruiter)).status,409);
  assert.equal((await patch('/offers/'+oid,{action:'approve'},recruiter)).status,403);
  assert.equal((await patch('/offers/'+oid,{action:'approve'})).data.status,'approved');
  assert.equal((await patch('/offers/'+oid,{action:'accept'},recruiter)).data.status,'accepted');
  assert.equal((await patch('/offers/'+oid,{action:'join',date:d(1)},recruiter)).status,409);
  assert.equal((await patch('/offers/'+oid,{action:'join',date:today},recruiter)).data.joinedDate,today);
  assert.equal((await req('/admin/records/'+applicationId,{cookie:recruiter})).data.status,'placed');
  assert.equal((await patch('/offers/'+oid,{action:'replacement_open'},recruiter)).data.status,'replacement_open');
  assert.equal((await patch('/offers/'+oid,{action:'replacement_resolve'},recruiter)).data.status,'replaced');
  const invoice={offerId:oid,reference:'INV-COMM-TEST',issuedDate:today,dueDate:d(7)};
  const billed=await post('/invoices',invoice);assert.equal(billed.status,201);assert.equal(billed.data.amountPaise,223456);
  assert.equal((await post('/invoices',{...invoice,reference:'INV-COMM-DUP'})).status,409);
  assert.equal((await patch('/invoices/'+billed.data.id,{action:'record_paid',date:d(1)})).status,409);
  assert.equal((await patch('/invoices/'+billed.data.id,{action:'record_paid',date:today})).data.status,'paid');
  assert.equal((await patch('/invoices/'+billed.data.id,{action:'void'})).status,409);
  assert.equal((await get('/history/'+oid,recruiter)).status,403);
  const history=await get('/history/'+oid);
  assert.equal(history.status,200);assert.deepEqual(history.data.map(x=>x.status),['replaced','replacement_open','joined','accepted','approved','draft']);
 }finally{await app?.close();await rm(root,{recursive:true,force:true});}
});
