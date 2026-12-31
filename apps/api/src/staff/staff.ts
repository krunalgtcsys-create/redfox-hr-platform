import {Body,Controller,Get,HttpCode,Module,NotFoundException,Param,Patch,Post,Query,Req,Res,StreamableFile,UseGuards} from '@nestjs/common';
import type {Request,Response} from 'express';
import {basename,resolve} from 'node:path';
import {createReadStream,existsSync,statSync} from 'node:fs';
import {z} from 'zod';
import type {SQLOutputValue,SQLInputValue} from 'node:sqlite';
import {Store} from '../storage/database';
import {JobsModule,JobsService} from '../jobs/jobs';
import {AuthService,permit,StaffGuard,type StaffRequest} from './auth';
import {contentForm,kinds,pagination,parse,queryString,recordUpdate,statuses} from '../common/validation';
type Row=Record<string,SQLOutputValue>;
@Controller('admin')
class StaffAuthController{
 constructor(private readonly auth:AuthService){}
 @Post('login') @HttpCode(200) signIn(@Body() body:unknown,@Res({passthrough:true}) res:Response){return this.auth.signIn(body,res);}
 @Get('session') @UseGuards(StaffGuard) session(@Req() req:StaffRequest){return req.staff;}
 @Post('logout') @HttpCode(200) logout(@Req() req:Request,@Res({passthrough:true}) res:Response){return this.auth.signOut(req,res);}
}
@Controller('admin')
@UseGuards(StaffGuard)
class StaffController{
 constructor(private readonly store:Store,private readonly jobs:JobsService){}
 @Get('overview') overview(@Req() req:StaffRequest){
  const jobs=this.jobs.list({},true).total,publishedJobs=this.jobs.list({}).total;
  const counts=Object.fromEntries(kinds.map(k=>[k,0])),stateCounts=Object.fromEntries(statuses.map(k=>[k,0]));
  if(req.staff.role!=='publisher'){
   for(const x of this.store.db.prepare('SELECT kind,COUNT(*) n FROM records GROUP BY kind').all())counts[x.kind as keyof typeof counts]=Number(x.n);
   for(const x of this.store.db.prepare('SELECT status,COUNT(*) n FROM records GROUP BY status').all())stateCounts[x.status as keyof typeof stateCounts]=Number(x.n);
  }
  const records=Object.values(counts).reduce((a,b)=>a+b,0);
  const outbox={queued:0,accepted:0,attention:0};
  if(req.staff.role!=='publisher')for(const x of this.store.db.prepare("SELECT status,COUNT(*) n FROM outbox GROUP BY status").all()){
   if(x.status==='queued'||x.status==='prepared')outbox.queued+=Number(x.n);
   if(x.status==='accepted'||x.status==='attention')outbox[x.status]=Number(x.n);
  }
  const now=new Date().toISOString();
  const followUps={due:0,pending:0};
  if(req.staff.role!=='publisher'){
   const counts=this.store.db.prepare("SELECT SUM(CASE WHEN follow_up_at<=? THEN 1 ELSE 0 END) due,SUM(CASE WHEN follow_up_at>? THEN 1 ELSE 0 END) pending FROM records WHERE follow_up_at IS NOT NULL AND status NOT IN('closed','placed')").get(now,now);
   followUps.due=Number(counts?.due??0);followUps.pending=Number(counts?.pending??0);
  }
  return {jobs,publishedJobs,records,counts,statuses:stateCounts,outbox,followUps};
 }
 @Get('content') content(){return this.store.content();}
 @Patch('content') editContent(@Req() req:StaffRequest,@Body() body:unknown){
  permit(req,'admin','publisher');const d=parse(contentForm,{...this.store.content(),...(body&&typeof body==='object'&&!Array.isArray(body)?body:{})});
  this.store.atomic(()=>{this.store.db.prepare('UPDATE content SET doc=? WHERE id=1').run(JSON.stringify(d));this.store.audit(req.staff.email,'content.updated','content');});
  return d;
 }
 @Get('jobs') listJobs(@Query() q:Record<string,unknown>){return this.jobs.list(q,true);}
 @Post('jobs') createJob(@Req() req:StaffRequest,@Body() body:unknown){permit(req,'admin','publisher');return this.jobs.save(body,req.staff.email);}
 @Patch('jobs/:id') editJob(@Req() req:StaffRequest,@Param('id') id:string,@Body() body:unknown){permit(req,'admin','publisher');return this.jobs.save(body,req.staff.email,id);}
 @Get('records') list(@Req() req:StaffRequest,@Query() q:Record<string,unknown>){
  permit(req,'admin','recruiter');
  const {page:requested,size}=pagination(q),args:SQLInputValue[]=[],where:string[]=[];
  const kind=queryString(q.kind),status=queryString(q.status),search=queryString(q.q??q.search);
  if(kind){where.push('r.kind=?');args.push(parse(z.enum(kinds),kind));}
  if(status){where.push('r.status=?');args.push(parse(z.enum(statuses),status));}
  if(search){where.push('(instr(lower(r.payload),lower(?)) OR instr(lower(r.reference),lower(?)) OR instr(lower(r.assignee),lower(?)))');args.push(search,search,search);}
  const followUp=queryString(q.followUp);
  if(followUp){
   parse(z.enum(['due','pending']),followUp);
   where.push("r.follow_up_at IS NOT NULL AND r.status NOT IN('closed','placed') AND r.follow_up_at"+(followUp==='due'?'<=':'>')+'?');
   args.push(new Date().toISOString());
  }
  const clause=where.length?' WHERE '+where.join(' AND '):'';
  const total=Number(this.store.db.prepare('SELECT COUNT(*) n FROM records r'+clause).get(...args)?.n??0);
  const pages=Math.max(1,Math.ceil(total/size)),page=Math.min(requested,pages);
  const items=this.store.db.prepare('SELECT r.*,j.title job_title FROM records r LEFT JOIN jobs j ON j.id=r.job_id'+clause+' ORDER BY '+(followUp?'r.follow_up_at ASC,r.id ASC':'r.created_at DESC,r.id DESC')+' LIMIT ? OFFSET ?').all(...args,size,(page-1)*size).map(x=>this.map(x));
  return {items,total,page,pageSize:size,pages};
 }
 private row(id:string){
  const x=this.store.db.prepare('SELECT r.*,j.title job_title FROM records r LEFT JOIN jobs j ON j.id=r.job_id WHERE r.id=?').get(id);
  if(!x)throw new NotFoundException('Record not found.');
  return x;
 }
 private map(x:Row,withHistory=false){
  const data=JSON.parse(String(x.payload));
  const history=this.store.db.prepare("SELECT actor,event,data,created_at FROM audit WHERE target=? AND event='record.updated' ORDER BY id DESC LIMIT ?").all(String(x.id),withHistory?100:1)
   .map(r=>({actor:r.actor,event:r.event,...JSON.parse(String(r.data)),createdAt:r.created_at}));
  const hasResume=!!x.resume_path&&(x.resume_state==='clean'||process.env.NODE_ENV!=='production');
  return {id:x.id,reference:x.reference,kind:x.kind,jobId:x.job_id,jobTitle:x.job_title,name:data.name??data.companyName??data.phone,
   phone:x.phone,email:x.email,status:x.status,assignee:x.assignee,note:history.find(h=>h.note)?.note??'',hasResume,createdAt:x.created_at,updatedAt:x.updated_at,followUpAt:x.follow_up_at??null,data,
   ...(withHistory?{history}:{})};
 }
 @Get('records/:id') getRecord(@Req() req:StaffRequest,@Param('id') id:string){permit(req,'admin','recruiter');return this.map(this.row(id),true);}
 @Patch('records/:id') editRecord(@Req() req:StaffRequest,@Param('id') id:string,@Body() body:unknown){
  permit(req,'admin','recruiter');const update=parse(recordUpdate,body);
  return this.store.atomic(()=>{
   const x=this.row(id);
   this.store.db.prepare('UPDATE records SET status=?,assignee=?,follow_up_at=?,updated_at=? WHERE id=?').run(update.status??String(x.status),update.assignee??String(x.assignee),update.followUpAt===undefined?(x.follow_up_at??null):update.followUpAt,new Date().toISOString(),id);
   this.store.audit(req.staff.email,'record.updated',id,update);
   return this.map(this.row(id),true);
  });
 }
 @Get('records/:id/resume') getResume(@Req() req:StaffRequest,@Param('id') id:string){
  permit(req,'admin','recruiter');const x=this.row(id);
  if(!x.resume_path||(process.env.NODE_ENV==='production'&&x.resume_state!=='clean'))throw new NotFoundException('A screened resume is not available.');
  const name=basename(String(x.resume_path));if(name!==x.resume_path)throw new NotFoundException('A resume is not available.');
  const path=resolve(this.store.dir,'resumes',name);if(!existsSync(path))throw new NotFoundException('A resume is not available.');
  const length=statSync(path).size;
  this.store.audit(req.staff.email,'resume.downloaded',id);
  return new StreamableFile(createReadStream(path),{type:'application/octet-stream',disposition:'attachment; filename="'+String(x.resume_name)+'"',length});
 }
 @Get('audit') audit(@Req() req:StaffRequest,@Query() q:Record<string,unknown>){
  permit(req,'admin');const {page:requested,size}=pagination(q);const total=Number(this.store.db.prepare('SELECT COUNT(*) n FROM audit').get()?.n??0);
  const pages=Math.max(1,Math.ceil(total/size)),page=Math.min(pages,requested);
  const items=this.store.db.prepare('SELECT id,actor,event,target,created_at createdAt FROM audit ORDER BY id DESC LIMIT ? OFFSET ?').all(size,(page-1)*size);
  return {items,total,page,pageSize:size,pages};
 }
}
@Module({imports:[JobsModule],controllers:[StaffAuthController,StaffController],providers:[AuthService,StaffGuard],exports:[AuthService,StaffGuard]})
export class StaffModule{}
