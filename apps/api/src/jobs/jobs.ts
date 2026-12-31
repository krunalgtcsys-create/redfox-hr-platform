import {Controller,Get,Injectable,Module,NotFoundException,Param,Query,UnprocessableEntityException} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import type {SQLInputValue,SQLOutputValue} from 'node:sqlite';
import {z} from 'zod';
import {jobForm,pagination,parse,queryString} from '../common/validation';
import {Store} from '../storage/database';
type Row=Record<string,SQLOutputValue>;
const active="status='published' AND (expires_at IS NULL OR expires_at>=date('now'))";
const select="SELECT * FROM jobs";
export const mapJob=(x:Row)=>({
 id:x.id,slug:x.slug,title:x.title,city:x.city,workMode:x.work_mode,industry:x.industry,experience:x.experience,
 salaryMin:x.salary_min,salaryMax:x.salary_max,description:x.description,status:x.status,
 employmentType:x.employment_type,companyName:x.company_name,expiresAt:x.expires_at,createdAt:x.created_at,updatedAt:x.updated_at,
});
function slug(title:string){return title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,100)||'opening';}
@Injectable()
export class JobsService{
 constructor(private readonly store:Store){}
 list(q:Record<string,unknown>,staff=false){
  const {page:requested,size}=pagination(q);
  const where:string[]=staff?[]:[active], args:SQLInputValue[]=[];
  for(const [field,col] of [['city','city'],['industry','industry'],['mode','work_mode'],['workMode','work_mode'],['experience','experience'],['status','status']]){
   const key=queryString(q[field]);if(key){where.push(col+'=? COLLATE NOCASE');args.push(key);}
  }
  const search=queryString(q.q??q.search);
  if(search){
   where.push("(instr(lower(title),lower(?)) OR instr(lower(description),lower(?)) OR instr(lower(city),lower(?)))");args.push(search,search,search);
  }
  for(const [key,field,sign] of [['minSalary','salary_max','>='],['maxSalary','salary_min','<=']]){
   const v=queryString(q[key],15);if(v){
    if(!/^\d{1,10}$/.test(v))throw new UnprocessableEntityException('Salary filter must be a whole non-negative number.');
    where.push(field+sign+'?');args.push(Number(v));
   }
  }
  const clause=where.length?' WHERE '+where.join(' AND '):'';
  const total=Number(this.store.db.prepare('SELECT COUNT(*) n FROM jobs'+clause).get(...args)?.n??0);
  const pages=Math.max(1,Math.ceil(total/size)),page=Math.min(pages,requested);
  const items=this.store.db.prepare(select+clause+' ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?').all(...args,size,(page-1)*size).map(mapJob);
  const facet=(field:string)=>this.store.db.prepare('SELECT DISTINCT '+field+' v FROM jobs WHERE '+active+' ORDER BY v').all().map(x=>x.v);
  return {items,total,page,pageSize:size,pages,facets:{cities:facet('city'),modes:facet('work_mode'),industries:facet('industry'),experience:facet('experience')}};
 }
 published(slug:string){
  const row=this.store.db.prepare(select+' WHERE slug=? AND '+active).get(slug);
  if(!row)throw new NotFoundException('This job is unavailable.');
  return mapJob(row);
 }
 save(body:unknown,actor:string,id?:string){
  return this.store.atomic(()=>{
   const old=id?this.store.db.prepare(select+' WHERE id=?').get(id):undefined;
   if(id&&!old)throw new NotFoundException('Job not found.');
   const from=old?mapJob(old):undefined;
   const prior=from?{title:from.title,city:from.city,workMode:from.workMode,industry:from.industry,experience:from.experience,
    salaryMin:from.salaryMin,salaryMax:from.salaryMax,description:from.description,status:from.status,expiresAt:from.expiresAt,employmentType:from.employmentType??undefined,companyName:from.companyName??undefined}:undefined;
   if(!body||typeof body!=='object'||Array.isArray(body))throw new UnprocessableEntityException('Enter job details.');
   const d=parse(jobForm,prior?{...prior,...body}:body);
   const now=new Date().toISOString(),key=id||randomUUID();
   let path=String(old?.slug??slug(d.title));
   if(!id&&this.store.db.prepare('SELECT id FROM jobs WHERE slug=?').get(path))path+='-'+key.slice(0,8);
   const vals=[d.title,d.city,d.workMode,d.industry,d.experience,d.salaryMin??null,d.salaryMax??null,d.description,d.status,d.employmentType??null,d.companyName??null,d.expiresAt??null,now] as const;
   if(id)this.store.db.prepare('UPDATE jobs SET title=?,city=?,work_mode=?,industry=?,experience=?,salary_min=?,salary_max=?,description=?,status=?,employment_type=?,company_name=?,expires_at=?,updated_at=? WHERE id=?').run(...vals,key);
   else this.store.db.prepare('INSERT INTO jobs(id,slug,title,city,work_mode,industry,experience,salary_min,salary_max,description,status,employment_type,company_name,expires_at,updated_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(key,path,...vals,now);
   this.store.audit(actor,id?'job.updated':'job.created',key,{status:d.status});
   return mapJob(this.store.db.prepare(select+' WHERE id=?').get(key)!);
  });
 }
}
@Controller('jobs')
export class JobsController{
 constructor(private readonly jobs:JobsService){}
 @Get() list(@Query() q:Record<string,unknown>){return this.jobs.list(q);}
 @Get(':slug') get(@Param('slug') slug:string){return this.jobs.published(slug);}
}
@Module({controllers:[JobsController],providers:[JobsService],exports:[JobsService]})
export class JobsModule{}
