import {Body,ConflictException,Controller,Get,Injectable,Module,NotFoundException,Param,Patch,Post,Query,Req,UnprocessableEntityException,UseGuards} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import type {SQLInputValue,SQLOutputValue} from 'node:sqlite';
import {z} from 'zod';
import {isoDateTime,pagination,parse,queryString,str} from '../common/validation';
import {Store} from '../storage/database';
import {StaffGuard,permit,type StaffRequest} from '../staff/auth';
import {StaffModule} from '../staff/staff';
const modes=z.enum(['video','phone','onsite']);
const states=z.enum(['scheduled','completed','cancelled']);
const fields={scheduledAt:isoDateTime,mode:modes,location:str(2,500),notes:str(0,1200).optional()};
const newInput=z.strictObject({applicationId:z.uuid(),...fields});
const patchInput=z.strictObject({...fields,status:states}).partial().refine(d=>Object.keys(d).length>0,'No change submitted.');
type Row=Record<string,SQLOutputValue>;
const SQL='SELECT i.*,r.payload candidate,j.title job_title FROM interviews i JOIN records r ON r.id=i.application_id LEFT JOIN jobs j ON j.id=r.job_id';
function project(r:Row){
 return {id:r.id,applicationId:r.application_id,candidateName:JSON.parse(String(r.candidate)).name,jobTitle:r.job_title,scheduledAt:r.scheduled_at,
 mode:r.mode,location:r.location,notes:r.notes,status:r.status,createdAt:r.created_at,updatedAt:r.updated_at};
}
function checkLocation(mode:string,location:string){
 if(mode==='video'){
  try{const url=new URL(location);if(url.protocol==='https:'&&url.hostname&&!url.username&&!url.password)return;}catch{}
  throw new UnprocessableEntityException('Enter a valid HTTPS meeting link.');
 }
}
@Injectable()
class InterviewService{
 constructor(private readonly store:Store){}
 list(q:Record<string,unknown>){
  const {page:requested,size}=pagination(q),where:string[]=[],args:SQLInputValue[]=[];
  const application=queryString(q.applicationId),status=queryString(q.status),upcoming=queryString(q.upcoming);
  if(application){parse(z.uuid(),application);where.push('i.application_id=?');args.push(application);}
  if(status){parse(states,status);where.push('i.status=?');args.push(status);}
  if(upcoming){
   if(upcoming!=='1')throw new UnprocessableEntityException('Use upcoming=1 to show future scheduled interviews.');
   where.push("i.status='scheduled' AND i.scheduled_at>?");args.push(new Date().toISOString());
  }
  const clause=where.length?' WHERE '+where.join(' AND '):'';
  const total=Number(this.store.db.prepare('SELECT COUNT(*) n FROM interviews i'+clause).get(...args)?.n??0);
  const pages=Math.max(1,Math.ceil(total/size)),page=Math.min(pages,requested);
  const items=this.store.db.prepare(SQL+clause+' ORDER BY i.scheduled_at '+(upcoming?'ASC':'DESC')+', i.id ASC LIMIT ? OFFSET ?').all(...args,size,(page-1)*size).map(project);
  return {items,total,page,pageSize:size,pages};
 }
 private get(id:string){
  const row=this.store.db.prepare(SQL+' WHERE i.id=?').get(id);
  if(!row)throw new NotFoundException('Interview not found.');
  return row;
 }
 private available(app:string,time:string,id=''){
  if(this.store.db.prepare("SELECT id FROM interviews WHERE application_id=? AND scheduled_at=? AND status='scheduled' AND id<>?").get(app,time,id))
   throw new ConflictException('This application already has an interview at that time.');
 }
 create(actor:string,body:unknown){
  const d=parse(newInput,body);
  const now=new Date().toISOString();
  if(d.scheduledAt<=now)throw new UnprocessableEntityException('Choose a future interview time.');
  checkLocation(d.mode,d.location);
  return this.store.atomic(()=>{
   const r=this.store.db.prepare("SELECT status FROM records WHERE id=? AND kind='application'").get(d.applicationId);
   if(!r)throw new NotFoundException('Application not found.');
   if(r.status==='closed'||r.status==='placed')throw new ConflictException('This application is no longer active.');
   this.available(d.applicationId,d.scheduledAt);
   const id=randomUUID();
   this.store.db.prepare("INSERT INTO interviews(id,application_id,scheduled_at,mode,location,notes,status,created_at,updated_at) VALUES(?,?,?,?,?,?,'scheduled',?,?)")
    .run(id,d.applicationId,d.scheduledAt,d.mode,d.location,d.notes??'',now,now);
   this.store.audit(actor,'interview.scheduled',id,{applicationId:d.applicationId,scheduledAt:d.scheduledAt});
   return project(this.get(id));
  });
 }
 update(actor:string,id:string,body:unknown){
  const d=parse(patchInput,body),now=new Date().toISOString();
  return this.store.atomic(()=>{
   const prior=this.get(id);
   const scheduledAt=d.scheduledAt??String(prior.scheduled_at),mode=d.mode??String(prior.mode),location=d.location??String(prior.location),status=d.status??String(prior.status);
   if(prior.status!=='scheduled'){
    if(status===prior.status&&Object.keys(d).length===1&&d.status===prior.status)return project(prior);
    throw new ConflictException('Completed or cancelled interviews are retained as history. Schedule a new interview instead.');
   }
   if(d.scheduledAt&&scheduledAt<=now)throw new UnprocessableEntityException('Choose a future interview time.');
   if(d.scheduledAt&&status!=='scheduled')throw new UnprocessableEntityException('Reschedule or close the interview separately.');
   checkLocation(mode,location);
   if(status==='scheduled')this.available(String(prior.application_id),scheduledAt,id);
   this.store.db.prepare('UPDATE interviews SET scheduled_at=?,mode=?,location=?,notes=?,status=?,updated_at=? WHERE id=?')
    .run(scheduledAt,mode,location,d.notes??String(prior.notes),status,now,id);
   this.store.audit(actor,'interview.updated',id,{status,scheduledAt});
   return project(this.get(id));
  });
 }
}
@Controller('admin/interviews')
@UseGuards(StaffGuard)
class InterviewController{
 constructor(private readonly service:InterviewService){}
 @Get() list(@Req() req:StaffRequest,@Query() q:Record<string,unknown>){permit(req,'admin','recruiter');return this.service.list(q);}
 @Post() create(@Req() req:StaffRequest,@Body() body:unknown){permit(req,'admin','recruiter');return this.service.create(req.staff.email,body);}
 @Patch(':id') update(@Req() req:StaffRequest,@Param('id') id:string,@Body() body:unknown){permit(req,'admin','recruiter');return this.service.update(req.staff.email,id,body);}
}
@Module({imports:[StaffModule],controllers:[InterviewController],providers:[InterviewService]})
export class InterviewModule{}
