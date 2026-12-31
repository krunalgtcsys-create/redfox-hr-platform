import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);

test('pipeline is role-gated, has bounded dates and exports aggregate data only',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'redfox-reports-test-'));
 let app;
 try{
  Object.assign(process.env,{
   REDFOX_DATA_DIR:dir,PORT:'0',NODE_ENV:'test',
   REDFOX_ADMIN_EMAIL:'report-admin@example.test',REDFOX_ADMIN_PASSWORD:'Synthetic_only_2026!',
   REDFOX_PUBLISHER_EMAIL:'publisher@example.test',REDFOX_PUBLISHER_PASSWORD:'Synthetic_pub_2026!',
   REDFOX_ENABLE_EMAIL:'0',
  });
  app=await require('../dist/main.js').bootstrap();
  const api=(await app.getUrl())+'/api';
  async function request(path,{cookie,body}={}){
   return fetch(api+path,{method:body?'POST':'GET',headers:{...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  }
  const signer=async(email,password)=>{
   const r=await request('/admin/login',{body:{email,password}});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];
  };
  const admin=await signer('report-admin@example.test','Synthetic_only_2026!');
  const publisher=await signer('publisher@example.test','Synthetic_pub_2026!');
  const report='/admin/reports/pipeline';
  assert.equal((await request(report)).status,401);
  assert.equal((await request(report,{cookie:publisher})).status,403);
  assert.equal((await request(report+'?days=365',{cookie:admin})).status,400);
  const capture=await request('/intake/vacancy',{body:{companyName:'Private employer marker',role:'Sample Analyst',openings:2,salaryRange:'5–7 LPA',phone:'+12025550129'}});
  assert.equal(capture.status,201);
  const result=await request(report+'?days=7',{cookie:admin});assert.equal(result.status,200);
  const data=await result.json();assert.equal(data.days,7);assert.equal(data.totals.vacancies,1);
  assert.equal(data.weekly.reduce((n,x)=>n+x.vacancies,0),1);
  assert.doesNotMatch(JSON.stringify(data),/Private employer marker|2025550129/);
  const csv=await request(report+'.csv?days=7',{cookie:admin});
  assert.equal(csv.status,200);
  assert.match(csv.headers.get('content-disposition'),/attachment/);
  const body=await csv.text();assert.match(body,/^week_start_utc,applications,vacancy_enquiries/);
  assert.doesNotMatch(body,/Private employer marker|2025550129/);
 }finally{await app?.close();await rm(dir,{recursive:true,force:true});}
});
