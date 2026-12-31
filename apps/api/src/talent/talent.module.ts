import { Body,BadRequestException,ConflictException,Controller,Get,Injectable,Module,NotFoundException,Param,Patch,Post,Query,Req,UseGuards } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { SQLInputValue,SQLOutputValue } from 'node:sqlite';
import { z } from 'zod';
import { email,parse,pagination,phone,queryString,str } from '../common/validation';
import { Store } from '../storage/database';
import { StaffModule } from '../staff/staff';
import { StaffGuard,permit,type StaffRequest } from '../staff/auth';
import { JobsModule,JobsService } from '../jobs/jobs';
import { csvRows } from './csv';
import { questionsForm,screeningSettings } from './screening';
const listTags=z.array(str(1,40)).max(20).transform(tags=>[...new Set(tags.map(v=>v.toLowerCase()))]);
const availability=z.enum(['unconfirmed','available','not-available']);
const profileInput=z.strictObject({skills:listTags.optional(),tags:listTags.optional(),availability:availability.optional(),screened:z.boolean().optional()}).refine(x=>Object.keys(x).length>0,'Choose at least one change.');
const bulkInput=z.strictObject({ids:z.array(z.uuid()).min(1).max(50),changes:profileInput});
const mergeInput=z.strictObject({primaryId:z.uuid(),duplicateId:z.uuid(),confirmed:z.literal(true)});
const poolInput=z.strictObject({name:str(2,80),description:str(0,300).default('')});
const membersInput=z.strictObject({ids:z.array(z.uuid()).min(1).max(50),action:z.enum(['add','remove'])});
const importInput=z.strictObject({csv:z.string().min(10).max(100_000),mode:z.enum(['preview','commit']),authorized:z.boolean().optional()});
const importRow=z.strictObject({name:str(2,100),phone,city:str(2,80),experience:str(1,100),email,skills:listTags});
const rubric=z.enum(['not-reviewed','insufficient','meets','strong']);
const scoreForm=z.strictObject({skills:rubric,roleFit:rubric,evidence:rubric,feedback:str(12,2000),recommendation:z.enum(['continue','hold','do-not-progress'])});
const people="r.kind IN ('application','cv')";
const joins=' FROM records r LEFT JOIN talent_profiles p ON p.record_id=r.id';
const stamp=()=>new Date().toISOString();
type Row=Record<string,SQLOutputValue>;
type Profile=z.infer<typeof profileInput>;

@Injectable()
export class TalentService{
 constructor(private readonly store:Store){
  store.db.exec(`
   CREATE TABLE IF NOT EXISTS talent_profiles(
    record_id TEXT PRIMARY KEY REFERENCES records(id), skills TEXT NOT NULL DEFAULT '[]', tags TEXT NOT NULL DEFAULT '[]',
    availability TEXT NOT NULL DEFAULT 'unconfirmed' CHECK (availability IN ('unconfirmed','available','not-available')),
    screened INTEGER NOT NULL DEFAULT 0 CHECK (screened IN(0,1)), merged_into TEXT REFERENCES records(id), updated_at TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS talent_avail ON talent_profiles(availability,screened);
   CREATE TABLE IF NOT EXISTS talent_pools(id TEXT PRIMARY KEY,name TEXT NOT NULL COLLATE NOCASE UNIQUE, description TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS talent_pool_members(pool_id TEXT NOT NULL REFERENCES talent_pools(id) ON DELETE CASCADE,record_id TEXT NOT NULL REFERENCES records(id),
    PRIMARY KEY(pool_id,record_id));
   CREATE TABLE IF NOT EXISTS talent_screening_jobs(job_id TEXT PRIMARY KEY REFERENCES jobs(id), questions TEXT NOT NULL, updated_at TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS talent_scorecards(record_id TEXT NOT NULL REFERENCES records(id), reviewer TEXT NOT NULL, details TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(record_id,reviewer));
  `);
 }
 private map(x:Row){
  const d=JSON.parse(String(x.payload));
  const safeStatus=String(x.status);
  return {id:String(x.id),reference:String(x.reference),kind:String(x.kind),jobId:x.job_id?String(x.job_id):null,name:String(d.name??''),city:String(d.city??''),
   experience:String(d.experience??''),status:safeStatus,skills:JSON.parse(String(x.skills??'[]')) as string[],tags:JSON.parse(String(x.tags??'[]')) as string[],
   availability:String(x.availability??'unconfirmed'),screened:Boolean(x.screened),mergedInto:x.merged_into??null};
 }
 private row(id:string){
  const row=this.store.db.prepare('SELECT r.*,p.skills,p.tags,p.availability,p.screened,p.merged_into'+joins+' WHERE '+people+' AND r.id=?').get(id);
  if(!row)throw new NotFoundException('Candidate not found.');
  return row;
 }
 list(q:Record<string,unknown>){
  const {page:request,size}=pagination(q),where=[people,'p.merged_into IS NULL'],args:SQLInputValue[]=[];
  const term=queryString(q.q),tag=queryString(q.tag,40).toLowerCase(),skill=queryString(q.skill,40).toLowerCase(),pool=queryString(q.pool,50);
  if(term){where.push("(instr(lower(coalesce(json_extract(r.payload,'$.name'),'')),lower(?))>0 OR instr(lower(coalesce(json_extract(r.payload,'$.city'),'')),lower(?))>0 OR instr(lower(r.reference),lower(?))>0)");args.push(term,term,term);}
  for(const [column,value] of [['tags',tag],['skills',skill]])if(value){where.push(`EXISTS (SELECT 1 FROM json_each(p.${column}) j WHERE j.value=?)`);args.push(value);}
  if(pool){where.push('EXISTS(SELECT 1 FROM talent_pool_members m WHERE m.record_id=r.id AND m.pool_id=?)');args.push(pool);}
  if(q.availability!==undefined&&q.availability!==''){where.push("coalesce(p.availability,'unconfirmed')=?");args.push(parse(availability,q.availability));}
  const clause=' WHERE '+where.join(' AND '),total=Number(this.store.db.prepare('SELECT COUNT(*) n'+joins+clause).get(...args)?.n??0);
  const pages=Math.max(1,Math.ceil(total/size)),page=Math.min(request,pages);
  const rows=this.store.db.prepare('SELECT r.*,p.skills,p.tags,p.availability,p.screened,p.merged_into'+joins+clause+' ORDER BY r.created_at DESC,r.id DESC LIMIT ? OFFSET ?').all(...args,size,(page-1)*size);
  return {items:rows.map(x=>this.map(x)),total,pages,page,pageSize:size};
 }
 private saveProfile(row:Row,changes:Profile){
  if(row.merged_into)throw new ConflictException('Use the primary talent profile for a merged candidate.');
  const old=this.map(row);
  this.store.db.prepare(`INSERT INTO talent_profiles(record_id,skills,tags,availability,screened,updated_at) VALUES(?,?,?,?,?,?)
   ON CONFLICT(record_id) DO UPDATE SET skills=excluded.skills,tags=excluded.tags,availability=excluded.availability,screened=excluded.screened,updated_at=excluded.updated_at`)
   .run(String(row.id),JSON.stringify(changes.skills??old.skills),JSON.stringify(changes.tags??old.tags),changes.availability??old.availability,Number(changes.screened??old.screened),stamp());
 }
 edit(id:string,body:unknown,actor:string){
  const fields=parse(profileInput,body);
  return this.store.atomic(()=>{this.saveProfile(this.row(id),fields);this.store.audit(actor,'talent.updated',id,{fields:Object.keys(fields)});return this.map(this.row(id));});
 }
 bulk(body:unknown,actor:string){
  const fields=parse(bulkInput,body),ids=[...new Set(fields.ids)];
  return this.store.atomic(()=>{for(const id of ids){this.saveProfile(this.row(id),fields.changes);this.store.audit(actor,'talent.bulk-updated',id,{fields:Object.keys(fields.changes)});}return {updated:ids.length};});
 }
 duplicates(id:string){
  const x=this.row(id);
  return this.store.db.prepare('SELECT r.*,p.skills,p.tags,p.availability,p.screened,p.merged_into'+joins+' WHERE '+people+
   " AND r.id<>? AND p.merged_into IS NULL AND (r.phone=? OR (r.email IS NOT NULL AND r.email<>'' AND lower(r.email)=lower(?))) ORDER BY r.created_at DESC LIMIT 30")
   .all(id,String(x.phone),x.email??null).map(row=>({...this.map(row),matchedBy:row.phone===x.phone?'phone':'email'}));
 }
 merge(body:unknown,actor:string){
  const {primaryId,duplicateId}=parse(mergeInput,body);
  if(primaryId===duplicateId)throw new BadRequestException('Select two different candidates.');
  return this.store.atomic(()=>{
   const a=this.row(primaryId),b=this.row(duplicateId),one=this.map(a),two=this.map(b);
   if(a.merged_into||b.merged_into)throw new ConflictException('Only active profiles can be linked.');
   if(a.phone!==b.phone&&(!a.email||!b.email||String(a.email).toLowerCase()!==String(b.email).toLowerCase()))throw new ConflictException('Duplicate candidates must share a phone number or email.');
   this.saveProfile(a,{skills:[...new Set([...one.skills,...two.skills])].slice(0,20),tags:[...new Set([...one.tags,...two.tags])].slice(0,20)});
   this.store.db.prepare(`INSERT INTO talent_profiles(record_id,merged_into,updated_at) VALUES(?,?,?)
    ON CONFLICT(record_id) DO UPDATE SET merged_into=excluded.merged_into,updated_at=excluded.updated_at`).run(duplicateId,primaryId,stamp());
   this.store.db.prepare('UPDATE talent_profiles SET merged_into=? WHERE merged_into=?').run(primaryId,duplicateId);
   this.store.db.prepare('INSERT OR IGNORE INTO talent_pool_members(pool_id,record_id) SELECT pool_id,? FROM talent_pool_members WHERE record_id=?').run(primaryId,duplicateId);
   this.store.db.prepare('DELETE FROM talent_pool_members WHERE record_id=?').run(duplicateId);
   this.store.audit(actor,'talent.duplicate-linked',primaryId,{duplicateId});
   return this.map(this.row(primaryId));
  });
 }
 pools(){return this.store.db.prepare(`SELECT p.id,p.name,p.description,p.created_at createdAt,COUNT(m.record_id) members
  FROM talent_pools p LEFT JOIN talent_pool_members m ON m.pool_id=p.id GROUP BY p.id ORDER BY p.name LIMIT 100`).all();}
 createPool(body:unknown,actor:string){
  const d=parse(poolInput,body);
  return this.store.atomic(()=>{
   if(this.store.db.prepare('SELECT id FROM talent_pools WHERE name=? COLLATE NOCASE').get(d.name))throw new ConflictException('A pool already uses this name.');
   if(Number(this.store.db.prepare('SELECT COUNT(*) n FROM talent_pools').get()?.n??0)>=100)throw new ConflictException('Pool limit reached.');
   const id=randomUUID();this.store.db.prepare('INSERT INTO talent_pools VALUES(?,?,?,?,?)').run(id,d.name,d.description,actor,stamp());
   this.store.audit(actor,'talent.pool-created',id);return {id,...d,members:0};
  });
 }
 members(pool:string,body:unknown,actor:string){
  const d=parse(membersInput,body),ids=[...new Set(d.ids)];
  return this.store.atomic(()=>{
   if(!this.store.db.prepare('SELECT id FROM talent_pools WHERE id=?').get(pool))throw new NotFoundException('Talent pool not found.');
   let changed=0;
   for(const id of ids){
    if(this.row(id).merged_into)throw new ConflictException('Select the primary candidate profile.');
    const sql=d.action==='add'?'INSERT OR IGNORE INTO talent_pool_members VALUES(?,?)':'DELETE FROM talent_pool_members WHERE pool_id=? AND record_id=?';
    changed+=Number(this.store.db.prepare(sql).run(pool,id).changes);
   }
   this.store.audit(actor,'talent.pool-members-'+d.action,pool,{changed});return {changed};
  });
 }
 import(body:unknown,actor:string){
  const {csv,mode,authorized}=parse(importInput,body);
  if(mode==='commit'&&!authorized)throw new BadRequestException('Confirm permission to import the candidate data.');
  const [header,...rows]=csvRows(csv);
  const names=header.map(x=>x.trim().toLowerCase());
  if(new Set(names).size!==names.length||names.some(x=>!['name','phone','city','experience','email','skills'].includes(x))||
     !['name','phone','city','experience'].every(x=>names.includes(x)))throw new BadRequestException('Use name, phone, city, experience and optionally email and skills.');
  return this.store.atomic(()=>{
   const seenPhone=new Set<string>(),seenEmail=new Set<string>(),results:Array<{row:number;status:string;reason?:string}>=[];
   for(const [i,values] of rows.entries()){
    const row=i+2;
    if(values.length!==header.length){results.push({row,status:'invalid',reason:'Column count does not match the header.'});continue;}
    const data=Object.fromEntries(names.map((key,j)=>[key,values[j].trim()]));
    const checked=importRow.safeParse({...data,skills:(data.skills??'').split(';').map(x=>x.trim()).filter(Boolean)});
    if(!checked.success){results.push({row,status:'invalid',reason:checked.error.issues[0]?.path.join('.')+' is invalid.'});continue;}
    const {skills,...candidate}=checked.data,emailKey=candidate.email?.toLowerCase();
    const match=seenPhone.has(candidate.phone)||!!(emailKey&&seenEmail.has(emailKey))||this.store.db.prepare("SELECT id FROM records WHERE kind IN('cv','application') AND (phone=? OR (email IS NOT NULL AND lower(email)=?)) LIMIT 1").get(candidate.phone,emailKey??null);
    if(match){results.push({row,status:'duplicate',reason:'Matching phone or email already exists.'});continue;}
    seenPhone.add(candidate.phone);if(emailKey)seenEmail.add(emailKey);
    if(mode==='commit'){
     const id=randomUUID(),now=stamp(),ref='RF-'+id.slice(0,8).toUpperCase();
     this.store.db.prepare("INSERT INTO records(id,reference,kind,phone,email,status,payload,created_at,updated_at) VALUES(?,?,'cv',?,?,'received',?,?,?)")
      .run(id,ref,candidate.phone,candidate.email??null,JSON.stringify({...candidate,source:'staff-csv-import'}),now,now);
     this.saveProfile(this.row(id),{skills});
     this.store.audit(actor,'talent.imported',id);
    }
    results.push({row,status:mode==='commit'?'imported':'ready'});
   }
   return {rows:results,counts:Object.fromEntries(['ready','imported','duplicate','invalid'].map(key=>[key,results.filter(x=>x.status===key).length]))};
  });
 }
 jobQuestions(job:string){
  if(!this.store.db.prepare('SELECT id FROM jobs WHERE id=?').get(job))throw new NotFoundException('Job not found.');
  return {questions:screeningSettings(this.store,job)};
 }
 setQuestions(job:string,body:unknown,actor:string){
  const d=parse(questionsForm,body);
  return this.store.atomic(()=>{
   const existing=new Map(this.jobQuestions(job).questions.map(x=>[x.id,x]));
   if(d.questions.some(x=>x.id&&!existing.has(x.id)))throw new ConflictException('Refresh before changing job questions.');
   const used=new Set<string>(),prompts=new Set<string>();
   const questions=d.questions.map(x=>{
    const prior=x.id?existing.get(x.id):undefined;
    const id=prior&&prior.prompt===x.prompt&&prior.required===x.required?prior.id:randomUUID(),text=x.prompt.toLowerCase();
    if(used.has(id)||prompts.has(text))throw new BadRequestException('Duplicate question.');
    used.add(id);prompts.add(text);return {...x,id};
   });
   this.store.db.prepare(`INSERT INTO talent_screening_jobs VALUES(?,?,?) ON CONFLICT(job_id) DO UPDATE SET questions=excluded.questions,updated_at=excluded.updated_at`).run(job,JSON.stringify(questions),stamp());
   this.store.audit(actor,'screening.questions-updated',job,{count:questions.length});return {questions};
  });
 }
 review(id:string){
  const row=this.row(id);
  if(row.kind!=='application')throw new NotFoundException('Application not found.');
  const data=JSON.parse(String(row.payload));
  const reviews=this.store.db.prepare('SELECT reviewer,details,updated_at updatedAt FROM talent_scorecards WHERE record_id=? ORDER BY updated_at DESC').all(id)
   .map(x=>({reviewer:x.reviewer,updatedAt:x.updatedAt,...JSON.parse(String(x.details))}));
  return {candidate:this.map(row),answers:Array.isArray(data.screeningAnswers)?data.screeningAnswers:[],reviews};
 }
 saveReview(id:string,body:unknown,actor:string){
  const fields=parse(scoreForm,body);
  return this.store.atomic(()=>{
   this.review(id);
   this.store.db.prepare(`INSERT INTO talent_scorecards VALUES(?,?,?,?)
    ON CONFLICT(record_id,reviewer) DO UPDATE SET details=excluded.details,updated_at=excluded.updated_at`).run(id,actor,JSON.stringify(fields),stamp());
   this.store.audit(actor,'screening.scorecard-updated',id);
   return this.review(id);
  });
 }
}
@Controller('admin/talent')
@UseGuards(StaffGuard)
class TalentController{
 constructor(private readonly service:TalentService){}
 @Get() list(@Req() r:StaffRequest,@Query() q:Record<string,unknown>){permit(r,'admin','recruiter');return this.service.list(q);}
 @Get('pools') pools(@Req() r:StaffRequest){permit(r,'admin','recruiter');return this.service.pools();}
 @Post('pools') createPool(@Req() r:StaffRequest,@Body() d:unknown){permit(r,'admin','recruiter');return this.service.createPool(d,r.staff.email);}
 @Post('pools/:id/members') poolMembers(@Req() r:StaffRequest,@Param('id') id:string,@Body() d:unknown){permit(r,'admin','recruiter');return this.service.members(id,d,r.staff.email);}
 @Get('profiles/:id/duplicates') duplicates(@Req() r:StaffRequest,@Param('id') id:string){permit(r,'admin','recruiter');return this.service.duplicates(id);}
 @Patch('profiles/:id') edit(@Req() r:StaffRequest,@Param('id') id:string,@Body() d:unknown){permit(r,'admin','recruiter');return this.service.edit(id,d,r.staff.email);}
 @Post('merge') merge(@Req() r:StaffRequest,@Body() d:unknown){permit(r,'admin','recruiter');return this.service.merge(d,r.staff.email);}
 @Post('bulk') bulk(@Req() r:StaffRequest,@Body() d:unknown){permit(r,'admin','recruiter');return this.service.bulk(d,r.staff.email);}
 @Post('import') import(@Req() r:StaffRequest,@Body() d:unknown){permit(r,'admin','recruiter');return this.service.import(d,r.staff.email);}
 @Get('jobs/:id/questions') questions(@Req() r:StaffRequest,@Param('id') id:string){permit(r,'admin','recruiter');return this.service.jobQuestions(id);}
 @Patch('jobs/:id/questions') saveQuestions(@Req() r:StaffRequest,@Param('id') id:string,@Body() d:unknown){permit(r,'admin','recruiter');return this.service.setQuestions(id,d,r.staff.email);}
 @Get('applications/:id/review') review(@Req() r:StaffRequest,@Param('id') id:string){permit(r,'admin','recruiter');return this.service.review(id);}
 @Patch('applications/:id/review') saveReview(@Req() r:StaffRequest,@Param('id') id:string,@Body() d:unknown){permit(r,'admin','recruiter');return this.service.saveReview(id,d,r.staff.email);}
}
@Controller('jobs')
class PublicScreeningController{
 constructor(private readonly service:TalentService,private readonly jobs:JobsService){}
 @Get(':slug/questions') get(@Param('slug') slug:string){return this.service.jobQuestions(String(this.jobs.published(slug).id));}
}
@Module({imports:[StaffModule,JobsModule],providers:[TalentService],controllers:[TalentController,PublicScreeningController]})
export class TalentModule{}
