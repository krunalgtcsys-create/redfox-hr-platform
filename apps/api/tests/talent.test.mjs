import assert from 'node:assert/strict';
import {after,before,test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url);
let dir,app,url,recruiter,publisher;
const phone='+12025550155';
const demo='name,phone,city,experience,email,skills\n"Sample, Taylor",'+phone+',Ahmedabad,4 years,talent-sample@example.test,Python; SQL\nDuplicate,'+phone+',Ahmedabad,2 years,,SQL\nBad,foo,Ahmedabad,1 year,,';
async function req(path,{method='GET',body,cookie}={}){
 const multipart=body instanceof FormData;
 const response=await fetch(url+'/api'+path,{method,headers:{...(body&&!multipart?{'content-type':'application/json'}:{}),...(cookie?{cookie}:{})},body:body&&!multipart?JSON.stringify(body):body});
 return {code:response.status,data:await response.json(),cookies:response.headers.get('set-cookie')};
}
async function signIn(role){
 const r=await req('/admin/login',{method:'POST',body:{email:role+'@example.test',password:'Talent-test-pass-52'}});
 assert.equal(r.code,200);
 return r.cookies.split(';')[0];
}
const staff=(p,method='GET',body)=>req('/admin/talent'+p,{method,body,cookie:recruiter});
before(async()=>{
 dir=await mkdtemp(join(tmpdir(),'redfox-talent-'));
 Object.assign(process.env,{PORT:'0',REDFOX_DATA_DIR:dir,REDFOX_DEMO_SEED:'1',REDFOX_ENABLE_EMAIL:'0',NODE_ENV:'test',
  REDFOX_RECRUITER_EMAIL:'recruiter@example.test',REDFOX_RECRUITER_PASSWORD:'Talent-test-pass-52',
  REDFOX_PUBLISHER_EMAIL:'publisher@example.test',REDFOX_PUBLISHER_PASSWORD:'Talent-test-pass-52'});
 app=await require('../dist/main.js').bootstrap();url=await app.getUrl();
 [recruiter,publisher]=await Promise.all(['recruiter','publisher'].map(signIn));
});
after(async()=>{await app?.close();if(dir)await rm(dir,{recursive:true,force:true});});
function application(name,number,answer){
 const form=new FormData();
 for(const [k,v] of Object.entries({name,phone:number,city:'Ahmedabad',experience:'4 years',consent:'true'}))form.set(k,v);
 if(answer)form.set('screeningAnswers',JSON.stringify(answer));
 form.set('resume',new Blob(['%PDF-1.4\nTest resume only\n%%EOF\n'],{type:'application/pdf'}),'resume.pdf');
 return form;
}

test('talent CSV preview is dry; authorization, duplicate reconciliation, bulk tags and pools work',async()=>{
 assert.equal((await req('/admin/talent')).code,401);
 assert.equal((await req('/admin/talent',{cookie:publisher})).code,403);
 const preview=await staff('/import','POST',{csv:demo,mode:'preview'});
 assert.equal(preview.code,201);
 assert.deepEqual(preview.data.counts,{ready:1,imported:0,duplicate:1,invalid:1});
 assert.equal((await staff('')).data.total,0);
 assert.equal((await staff('/import','POST',{csv:demo,mode:'commit'})).code,400);
 const commit=await staff('/import','POST',{csv:demo,mode:'commit',authorized:true});
 assert.deepEqual(commit.data.counts,{ready:0,imported:1,duplicate:1,invalid:1});
 assert.deepEqual((await staff('/import','POST',{csv:demo,mode:'commit',authorized:true})).data.counts,{ready:0,imported:0,duplicate:2,invalid:1});
 const before=await staff('?skill=Python');
 const person=before.data.items[0];
 assert.equal(person.name,'Sample, Taylor');
 assert(!('phone' in person));
 assert(!('email' in person));
 const pretend='00000000-0000-4000-8000-000000000000';
 assert.equal((await staff('/bulk','POST',{ids:[person.id,pretend],changes:{tags:['priority']}})).code,404);
 assert.deepEqual((await staff('')).data.items[0].tags,[]);
 assert.deepEqual((await staff('/bulk','POST',{ids:[person.id],changes:{tags:['Priority'],availability:'available',screened:true}})).data,{updated:1});
 const pool=await staff('/pools','POST',{name:'Python pool'});
 assert.equal(pool.code,201);
 assert.equal((await staff('/pools/'+pool.data.id+'/members','POST',{ids:[person.id],action:'add'})).data.changed,1);
 assert.equal((await staff('/pools/'+pool.data.id+'/members','POST',{ids:[person.id],action:'add'})).data.changed,0);
 const filtered=await staff('?tag=priority&availability=available&pool='+pool.data.id);
 assert.equal(filtered.data.total,1);
 assert.equal(filtered.data.items[0].screened,true);
});

test('public job questions validate and snapshot answers; reviewer scorecards never move applicant stages',async()=>{
 const jobs=await req('/jobs');
 const job=jobs.data.items[0];
 const set=await staff('/jobs/'+job.id+'/questions','PATCH',{questions:[{prompt:'Describe experience providing relevant services.',required:true}]});
 assert.equal(set.code,200);
 const question=set.data.questions[0];
 const publicQuestions=await req('/jobs/'+job.slug+'/questions');
 assert.deepEqual(publicQuestions.data.questions,[question]);
 assert.equal((await req('/jobs/not-a-job/questions')).code,404);
 const route='/jobs/'+job.slug+'/applications';
 assert.equal((await req(route,{method:'POST',body:application('Missing Answers',phone)})).code,422);
 assert.equal((await req(route,{method:'POST',body:application('Unknown Question',phone,{'00000000-0000-4000-8000-000000000000':'unknown'})})).code,422);
 const apply=await req(route,{method:'POST',body:application('Sample Taylor',phone,{[question.id]:'Provided relevant QA-only services.'})});
 assert.equal(apply.code,201);
 const candidate=(await staff('?q='+encodeURIComponent(apply.data.reference))).data.items[0];
 const review='/applications/'+candidate.id+'/review';
 assert.deepEqual((await staff(review)).data.answers,[{questionId:question.id,prompt:question.prompt,answer:'Provided relevant QA-only services.'}]);
 const save=await staff(review,'PATCH',{skills:'meets',roleFit:'strong',evidence:'meets',recommendation:'continue',feedback:'Relevant job requirements are met.'});
 assert.equal(save.code,200);
 assert.equal(save.data.candidate.status,'received');
 assert.equal(save.data.reviews.length,1);
 assert.equal((await req('/admin/talent'+review,{cookie:publisher})).code,403);
 await staff('/jobs/'+job.id+'/questions','PATCH',{questions:[]});
 assert.equal((await staff(review)).data.answers[0].prompt,question.prompt);
 const original=(await staff('?skill=python')).data.items[0];
 const matches=(await staff('/profiles/'+original.id+'/duplicates')).data;
 assert.equal(matches.some(x=>x.id===candidate.id&&x.matchedBy==='phone'),true);
 assert.equal((await staff('/merge','POST',{primaryId:original.id,duplicateId:candidate.id,confirmed:false})).code,422);
 assert.equal((await staff('/merge','POST',{primaryId:original.id,duplicateId:candidate.id,confirmed:true})).code,201);
 assert.equal((await staff('?q='+encodeURIComponent(candidate.reference))).data.total,0);
 assert.equal((await staff(review)).data.answers[0].answer,'Provided relevant QA-only services.');
});
