import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
const require=createRequire(import.meta.url);
test('advanced analytics are private and public previews require approval, masking small groups',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'redfox-insights-'));let app;
 try{
  Object.assign(process.env,{REDFOX_DATA_DIR:dir,PORT:'0',NODE_ENV:'test',REDFOX_ADMIN_EMAIL:'insights@example.test',REDFOX_ADMIN_PASSWORD:'Synthetic_Insights_24!',REDFOX_ENABLE_EMAIL:'0'});
  app=await require('../dist/main.js').bootstrap();
  const db=app.get(require('../dist/storage/database.js').Store).db;
  const base=(await app.getUrl())+'/api';
  async function q(path,method='GET',body,cookie){
   return fetch(base+path,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{})},body:body?JSON.stringify(body):undefined});
  }
  const signin=await q('/admin/login','POST',{email:'insights@example.test',password:'Synthetic_Insights_24!'});assert.equal(signin.status,200);
  const cookie=signin.headers.get('set-cookie').split(';')[0];
  assert.equal((await q('/admin/insights')).status,401);
  assert.equal((await q('/admin/insights?days=42','GET',undefined,cookie)).status,400);
  const received=new Date(Date.now()-4*86400000).toISOString(),shortlisted=new Date(Date.now()-2*86400000).toISOString(),placed=new Date(Date.now()-86400000).toISOString();
  for(let idx=1;idx<=5;idx++){
   const key=randomUUID(),role=idx===5?'application':'cv',stage=idx===5?'placed':'screening',skill=idx<=3?'Accounting':'Other';
   db.prepare("INSERT INTO records(id,reference,kind,phone,status,assignee,payload,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
    .run(key,'insights-'+idx,role,'1202555014'+idx,stage,'Recruiter QA',JSON.stringify({city:'Ahmedabad',name:'Private QA Name'}),received,received);
   if(idx<=4)db.prepare("INSERT INTO talent_profiles(record_id,skills,tags,availability,screened,updated_at) VALUES(?,?,?,'available',1,?)").run(key,JSON.stringify([skill]),'[]',received);
   if(idx===5)for(const [s,at] of [['shortlisted',shortlisted],['placed',placed]])db.prepare("INSERT INTO audit(actor,event,target,data,created_at) VALUES(?,'record.updated',?,?,?)").run('QA',key,JSON.stringify({status:s}),at);
  }
  const initial=await (await q('/public/insights')).json();assert.equal(initial.published,false);assert.deepEqual(initial.groups,[]);
  const cfg={publish:true,groups:[{city:'Ahmedabad',skill:'Accounting'},{city:'Ahmedabad',skill:'Other'}]};
  assert.equal((await q('/admin/insights/settings','PATCH',cfg)).status,401);
  assert.equal((await q('/admin/insights/settings','PATCH',cfg,cookie)).status,200);
  const publicResult=await (await q('/public/insights')).json();
  assert.deepEqual(publicResult.groups,[{city:'Ahmedabad',skill:'Accounting',count:3}]);assert.doesNotMatch(JSON.stringify(publicResult),/Private QA Name|202555/);
  const insights=await (await q('/admin/insights?days=7','GET',undefined,cookie)).json();
  assert.deepEqual(insights.sources,[{source:'direct',applications:1,placed:1,conversion:100}]);
  assert.deepEqual(insights.timeToShortlist,{medianDays:2,sampleSize:1});
  assert.deepEqual(insights.timeToHire,{medianDays:3,sampleSize:1});
  assert.deepEqual(insights.workload,[{assignee:'Recruiter QA',active:4,overdue:0}]);
 }finally{await app?.close();await rm(dir,{recursive:true,force:true});}
});
