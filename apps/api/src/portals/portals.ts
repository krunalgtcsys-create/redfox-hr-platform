import {BadRequestException,Body,CanActivate,ConflictException,Controller,ExecutionContext,ForbiddenException,Get,HttpCode,Injectable,Module,NotFoundException,OnModuleInit,Param,Patch,Post,Req,Res,ServiceUnavailableException,UnauthorizedException,UploadedFile,UseGuards,UseInterceptors} from '@nestjs/common';
import {FileInterceptor} from '@nestjs/platform-express';
import {fileLimit,IntakeModule,IntakeService} from '../intake/intake';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import type {Request,Response} from 'express';
import type {SQLOutputValue} from 'node:sqlite';
import {z} from 'zod';
import {isoDateTime,parse,str} from '../common/validation';
import {StaffGuard,permit,type StaffRequest} from '../staff/auth';
import {StaffModule} from '../staff/staff';
import {Store} from '../storage/database';
import {googleCalendarConfig,syncGoogleCalendar} from './google-calendar';
type Upload={buffer:Buffer,originalname:string,mimetype:string,size:number};
type Row=Record<string,SQLOutputValue>;
const day=86400000,cookieName='redfox_portal_session';
const key=()=>randomBytes(32).toString('hex');
const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
const uuid=z.uuid();
const date=(n=Date.now())=>new Date(n).toISOString();
const expiry=(days:number)=>Date.now()+days*day;
const issueInput=z.strictObject({reference:str(4,48),days:z.number().int().min(1).max(14).default(7)});
const exchangeInput=z.strictObject({key:z.string().regex(/^[a-f0-9]{64}$/)});
const profileInput=z.strictObject({name:str(2,120),city:str(2,100),experience:str(1,100),email:z.email().max(254).or(z.literal(''))});
const shortlistInput=z.strictObject({label:str(2,100),summary:str(3,1200)});
const responseInput=z.strictObject({decision:z.enum(['approve','reject','discuss']),note:str(0,800).default('')});
const slotInput=z.strictObject({jobId:uuid,startsAt:isoDateTime,minutes:z.number().int().min(15).max(180),capacity:z.number().int().min(1).max(20),mode:z.enum(['video','phone','onsite']),location:str(2,500)});
const appointmentInput=z.strictObject({slotId:uuid});
const outcomeInput=z.strictObject({response:z.enum(['accept','decline'])});
const profileFor=(r:Row)=>{const p=JSON.parse(String(r.payload??'{}'));return {name:String(p.name??''),city:String(p.city??''),experience:String(p.experience??''),email:String(r.email??'')};};
function authCookie(until:number){return {httpOnly:true,sameSite:'strict' as const,secure:process.env.NODE_ENV==='production',path:'/api/portal',maxAge:Math.max(0,until-Date.now())};}
const ACTIVE="i.status='scheduled' AND i.scheduled_at=s.starts_at";
const activeStage=(r:Row)=>!['closed','placed'].includes(String(r.status));
const icsStamp=(s:string)=>new Date(s).toISOString().replace(/[-:]|\.\d{3}/g,'');
const icsText=(s:string)=>s.replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;');

@Injectable()
class PortalService implements OnModuleInit{
 constructor(private readonly store:Store,private readonly intake:IntakeService){}
 onModuleInit(){this.store.db.exec(`
 CREATE TABLE IF NOT EXISTS portal_grants(record_id TEXT PRIMARY KEY REFERENCES records(id), key_hash TEXT UNIQUE, expires INTEGER NOT NULL, issued_by TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS portal_sessions(token_hash TEXT PRIMARY KEY,record_id TEXT NOT NULL REFERENCES records(id),expires INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS portal_sessions_record ON portal_sessions(record_id);
 CREATE TABLE IF NOT EXISTS portal_shortlists(id TEXT PRIMARY KEY,record_id TEXT NOT NULL REFERENCES records(id),label TEXT NOT NULL,summary TEXT NOT NULL,decision TEXT,note TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS portal_shortlists_record ON portal_shortlists(record_id,created_at);
 CREATE TABLE IF NOT EXISTS portal_saved_jobs(record_id TEXT NOT NULL REFERENCES records(id),job_id TEXT NOT NULL REFERENCES jobs(id),created_at TEXT NOT NULL,PRIMARY KEY(record_id,job_id));
 CREATE TABLE IF NOT EXISTS portal_slots(id TEXT PRIMARY KEY,job_id TEXT NOT NULL REFERENCES jobs(id),starts_at TEXT NOT NULL,minutes INTEGER NOT NULL,capacity INTEGER NOT NULL,mode TEXT NOT NULL,location TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,UNIQUE(job_id,starts_at));
 CREATE INDEX IF NOT EXISTS portal_slots_job ON portal_slots(job_id,active,starts_at);
 CREATE TABLE IF NOT EXISTS portal_bookings(record_id TEXT PRIMARY KEY REFERENCES records(id),slot_id TEXT NOT NULL REFERENCES portal_slots(id),interview_id TEXT UNIQUE NOT NULL REFERENCES interviews(id));
 CREATE INDEX IF NOT EXISTS portal_bookings_slot ON portal_bookings(slot_id);
 CREATE TABLE IF NOT EXISTS portal_interview_responses(interview_id TEXT PRIMARY KEY REFERENCES interviews(id),response TEXT NOT NULL,updated_at TEXT NOT NULL);
 `);}
 private db(){return this.store.db;}
 private record(id:string){const r=this.db().prepare("SELECT * FROM records WHERE id=? AND kind IN ('application','cv','vacancy')").get(id);if(!r)throw new NotFoundException('Portal case not found.');return r;}
 getCase(reference:string){const row=this.db().prepare("SELECT id,kind,reference,status FROM records WHERE reference=? AND kind IN ('application','cv','vacancy')").get(reference.trim().toUpperCase());if(!row)throw new NotFoundException('Portal case not found.');return row;}
 issue(actor:string,input:unknown){
  const d=parse(issueInput,input),r=this.getCase(d.reference),token=key(),until=expiry(d.days);
  this.store.atomic(()=>{
   this.db().prepare('DELETE FROM portal_sessions WHERE record_id=?').run(r.id);
   this.db().prepare('INSERT INTO portal_grants(record_id,key_hash,expires,issued_by) VALUES(?,?,?,?) ON CONFLICT(record_id) DO UPDATE SET key_hash=excluded.key_hash,expires=excluded.expires,issued_by=excluded.issued_by').run(r.id,digest(token),until,actor);
   this.store.audit(actor,'portal.access.issued',String(r.id),{expiresAt:date(until)});
  });
  return {key:token,expiresAt:date(until),recordId:r.id};
 }
 revoke(actor:string,id:string){this.record(id);this.store.atomic(()=>{this.db().prepare('DELETE FROM portal_sessions WHERE record_id=?').run(id);this.db().prepare('DELETE FROM portal_grants WHERE record_id=?').run(id);this.store.audit(actor,'portal.access.revoked',id);});return {ok:true};}
 exchange(input:unknown,res:Response){
  const d=parse(exchangeInput,input),token=key(),now=Date.now();
  const grant=this.store.atomic(()=>{
   const row=this.db().prepare('SELECT record_id,expires FROM portal_grants WHERE key_hash=? AND expires>?').get(digest(d.key),now);
   if(!row)throw new UnauthorizedException('Access key is invalid, expired, or already used.');
   this.db().prepare('UPDATE portal_grants SET key_hash=NULL WHERE record_id=?').run(row.record_id);
   this.db().prepare('DELETE FROM portal_sessions WHERE expires<=?').run(now);
   this.db().prepare('INSERT INTO portal_sessions(token_hash,record_id,expires) VALUES(?,?,?)').run(digest(token),row.record_id,row.expires);
   this.store.audit('portal','portal.access.exchanged',String(row.record_id));
   return row;
  });
  res.cookie(cookieName,token,authCookie(Number(grant.expires)));
  return {ok:true,expiresAt:date(Number(grant.expires))};
 }
 private readCookie(req:Request){
  const token=req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1);
  return token&&/^[0-9a-f]{64}$/.test(token)?digest(token):undefined;
 }
 session(req:Request){
  const token=this.readCookie(req),now=Date.now();
  const row=token?this.db().prepare('SELECT s.record_id FROM portal_sessions s JOIN portal_grants g ON g.record_id=s.record_id WHERE s.token_hash=? AND s.expires>? AND g.expires>?').get(token,now,now):undefined;
  if(!row)throw new UnauthorizedException('Sign in with your RedFox access key.');
  return this.record(String(row.record_id));
 }
 logout(req:Request,res:Response){const token=this.readCookie(req);if(token)this.db().prepare('DELETE FROM portal_sessions WHERE token_hash=?').run(token);const {maxAge,...options}=authCookie(0);res.clearCookie(cookieName,options);return {ok:true};}
 candidate(req:Request){const r=this.session(req);if(r.kind==='vacancy')throw new ForbiddenException('This action is only for candidates.');return r;}
 employer(req:Request){const r=this.session(req);if(r.kind!=='vacancy')throw new ForbiddenException('This action is only for employers.');return r;}
 private shortlists(id:string){
  return this.db().prepare('SELECT id,label,summary,decision,note,created_at createdAt,updated_at updatedAt FROM portal_shortlists WHERE record_id=? ORDER BY created_at DESC,id DESC LIMIT 100').all(id);
 }
 staffShortlists(id:string){const r=this.record(id);if(r.kind!=='vacancy')throw new BadRequestException('Choose a vacancy to manage its shortlist.');return this.shortlists(id);}
 share(actor:string,id:string,input:unknown){
  const r=this.record(id);if(r.kind!=='vacancy')throw new BadRequestException('Choose a vacancy to share a shortlist.');
  const d=parse(shortlistInput,input),newId=randomUUID(),at=date();
  this.store.atomic(()=>{
   const count=Number(this.db().prepare('SELECT COUNT(*) n FROM portal_shortlists WHERE record_id=?').get(id)?.n??0);if(count>=100)throw new ConflictException('This vacancy already has 100 shortlist entries.');
   this.db().prepare('INSERT INTO portal_shortlists(id,record_id,label,summary,created_at,updated_at) VALUES(?,?,?,?,?,?)').run(newId,id,d.label,d.summary,at,at);
   this.store.audit(actor,'portal.shortlist.shared',newId,{recordId:id});
  });return {id:newId};
 }
 feedback(req:Request,id:string,input:unknown){
  const r=this.employer(req),d=parse(responseInput,input);
  this.store.atomic(()=>{
   const changed=this.db().prepare('UPDATE portal_shortlists SET decision=?,note=?,updated_at=? WHERE id=? AND record_id=?').run(d.decision,d.note,date(),id,r.id);
   if(!changed.changes)throw new NotFoundException('Shortlist entry not found.');
   this.store.audit('portal','portal.shortlist.feedback',id,{decision:d.decision});
  });return {ok:true};
 }
 view(req:Request){
  const r=this.session(req),id=String(r.id),p=JSON.parse(String(r.payload));
  const progress=this.db().prepare("SELECT data,created_at changedAt FROM audit WHERE target=? AND event='record.updated' ORDER BY id DESC LIMIT 100").all(id)
   .flatMap(row=>{const d=JSON.parse(String(row.data));return typeof d.status==='string'?[{status:d.status,changedAt:row.changedAt}]:[];});
  const base={id:r.id,reference:r.reference,status:r.status,createdAt:r.created_at,updatedAt:r.updated_at,progress};
  if(r.kind==='vacancy'){
   const history=this.db().prepare("SELECT decision,updated_at updatedAt FROM portal_shortlists WHERE record_id=? AND decision IS NOT NULL ORDER BY updated_at DESC LIMIT 100").all(id);
   return {...base,scope:'employer',companyName:p.companyName,role:p.role,openings:p.openings,shortlist:this.shortlists(id),history};
  }
  const job=r.job_id?this.db().prepare('SELECT title,slug FROM jobs WHERE id=?').get(r.job_id):null;
  const interviews=this.db().prepare("SELECT i.id,i.scheduled_at scheduledAt,i.mode,i.location,i.status,pr.response FROM interviews i LEFT JOIN portal_interview_responses pr ON pr.interview_id=i.id WHERE i.application_id=? ORDER BY i.scheduled_at DESC LIMIT 50").all(id);
  // A candidate can download only their calendar entry; private recruiter notes are never copied.
  const saved=this.db().prepare(`SELECT j.id,j.title,j.slug,j.city,j.work_mode workMode FROM portal_saved_jobs p JOIN jobs j ON j.id=p.job_id WHERE p.record_id=? AND j.status='published' AND (j.expires_at IS NULL OR j.expires_at>?) ORDER BY p.created_at DESC LIMIT 100`).all(id,date());
  const availableJobs=this.db().prepare(`SELECT id,title,slug,city FROM jobs WHERE status='published' AND (expires_at IS NULL OR expires_at>?) ORDER BY created_at DESC,id LIMIT 100`).all(date());
  return {...base,scope:'candidate',job,profile:profileFor(r),hasResume:!!r.resume_path,interviews,saved,availableJobs,slots:r.job_id&&activeStage(r)?this.slots(String(r.job_id)):[]};
 }
 profile(req:Request,input:unknown){
  const r=this.candidate(req),d=parse(profileInput,input);
  this.store.atomic(()=>{
   const current=this.record(String(r.id)),p=JSON.parse(String(current.payload));
   Object.assign(p,d);this.db().prepare('UPDATE records SET payload=?,email=?,updated_at=? WHERE id=?').run(JSON.stringify(p),d.email||null,date(),r.id);
   this.store.audit('portal','portal.profile.updated',String(r.id));
  });return {ok:true};
 }
 async resume(req:Request,file?:Upload){
  const r=this.candidate(req),id=String(r.id);
  const next=await this.intake.storeResume(file,randomUUID());
  let old:string|undefined,saved=false;
  try{
   this.store.atomic(()=>{
    const current=this.record(id);
    old=current.resume_path?String(current.resume_path):undefined;
    this.db().prepare('UPDATE records SET resume_path=?,resume_mime=?,resume_name=?,resume_state=?,updated_at=? WHERE id=?').run(next.path,next.mime,next.name,next.state,date(),id);
    this.store.audit('portal','portal.resume.replaced',id);
   });
   saved=true;
  }finally{
   const unused=saved?old:next.path;
   if(unused)try{this.intake.discardResume(unused);}catch{}
  }
  return {ok:true};
 }
 saved(req:Request,id:string,input:unknown){
  const r=this.candidate(req),d=parse(z.strictObject({saved:z.boolean()}),input);
  this.store.atomic(()=>{
   if(d.saved){
    const j=this.db().prepare("SELECT id FROM jobs WHERE id=? AND status='published' AND (expires_at IS NULL OR expires_at>?)").get(id,date());if(!j)throw new NotFoundException('This job is not accepting saves.');
    const count=Number(this.db().prepare('SELECT COUNT(*) n FROM portal_saved_jobs WHERE record_id=?').get(r.id)?.n??0);
    if(count>=100&&!this.db().prepare('SELECT 1 FROM portal_saved_jobs WHERE record_id=? AND job_id=?').get(r.id,id))throw new ConflictException('You have reached the limit of 100 saved jobs.');
    this.db().prepare('INSERT OR IGNORE INTO portal_saved_jobs(record_id,job_id,created_at) VALUES(?,?,?)').run(r.id,id,date());
   }else this.db().prepare('DELETE FROM portal_saved_jobs WHERE record_id=? AND job_id=?').run(r.id,id);
  });return {ok:true};
 }
 listSlots(jobId:string){
  parse(uuid,jobId);return this.slots(jobId,true);
 }
 listJobs(){return this.db().prepare('SELECT id,title,city FROM jobs ORDER BY created_at DESC,id LIMIT 100').all();}
 private slots(jobId:string,staff=false){
  const select=`SELECT s.id,s.starts_at startsAt,s.minutes,s.capacity,s.mode,s.active,COUNT(CASE WHEN ${ACTIVE} THEN 1 END) booked`;
  return this.db().prepare(select+` FROM portal_slots s LEFT JOIN portal_bookings b ON s.id=b.slot_id LEFT JOIN interviews i ON b.interview_id=i.id
   WHERE s.job_id=? AND s.starts_at>? ${staff?'':'AND s.active=1'} GROUP BY s.id ORDER BY s.starts_at ASC,s.id LIMIT 100`).all(jobId,date());
 }
 addSlot(actor:string,input:unknown){
  const d=parse(slotInput,input);
  const starts=Date.parse(d.startsAt);
  if(starts<=Date.now()||starts>Date.now()+180*day)throw new BadRequestException('Choose a future time within the next 180 days.');
  if(d.mode==='video'){const u=z.url({protocol:/^https$/}).safeParse(d.location);if(!u.success||new URL(d.location).username||new URL(d.location).password)throw new BadRequestException('Enter a valid HTTPS meeting link.');}
  return this.store.atomic(()=>{
   if(!this.db().prepare('SELECT id FROM jobs WHERE id=?').get(d.jobId))throw new NotFoundException('Job not found.');
   if(this.db().prepare('SELECT 1 FROM portal_slots WHERE job_id=? AND starts_at=?').get(d.jobId,d.startsAt))throw new ConflictException('There is already a slot at this time for the job.');
   const id=randomUUID();this.db().prepare('INSERT INTO portal_slots(id,job_id,starts_at,minutes,capacity,mode,location) VALUES(?,?,?,?,?,?,?)').run(id,d.jobId,d.startsAt,d.minutes,d.capacity,d.mode,d.location);
   this.store.audit(actor,'portal.slot.created',id,{jobId:d.jobId,startsAt:d.startsAt});return {id};
  });
 }
 archiveSlot(actor:string,id:string){
  this.store.atomic(()=>{
   const changed=this.db().prepare('UPDATE portal_slots SET active=0 WHERE id=?').run(id);
   if(!changed.changes)throw new NotFoundException('Slot not found.');
   this.store.audit(actor,'portal.slot.archived',id);
  });return {ok:true};
 }
 appointment(req:Request,input:unknown){
  const candidate=this.candidate(req),d=parse(appointmentInput,input),recordId=String(candidate.id);
  return this.store.atomic(()=>{
   const r=this.record(recordId),at=date();
   if(r.kind!=='application'||!r.job_id||!activeStage(r))throw new ConflictException('This application no longer accepts interview bookings.');
   const s=this.db().prepare('SELECT * FROM portal_slots WHERE id=? AND job_id=? AND active=1 AND starts_at>?').get(d.slotId,r.job_id,at);
   if(!s)throw new NotFoundException('The slot is not available for this application.');
   const prior=this.db().prepare(`SELECT b.interview_id,b.slot_id,i.status,i.scheduled_at,s.starts_at
    FROM portal_bookings b JOIN interviews i ON i.id=b.interview_id JOIN portal_slots s ON s.id=b.slot_id WHERE b.record_id=?`).get(recordId);
   const managed=prior?.status==='scheduled'&&prior?.scheduled_at===prior?.starts_at&&String(prior.scheduled_at)>at;
   if(managed&&prior?.slot_id===d.slotId)return {id:prior.interview_id,scheduledAt:s.starts_at};
   const n=Number(this.db().prepare(`SELECT COUNT(*) n FROM portal_bookings b JOIN interviews i ON i.id=b.interview_id
    JOIN portal_slots s ON s.id=b.slot_id WHERE b.slot_id=? AND b.record_id<>? AND ${ACTIVE}`).get(d.slotId,recordId)?.n??0);
   if(n>=Number(s.capacity))throw new ConflictException('This interview slot is full. Please choose another time.');
   const id=managed?String(prior!.interview_id):randomUUID();
   if(this.db().prepare("SELECT 1 FROM interviews WHERE application_id=? AND scheduled_at=? AND status='scheduled' AND id<>?").get(recordId,s.starts_at,id))throw new ConflictException('You already have a scheduled interview at this time.');
   if(managed){
    this.db().prepare('UPDATE interviews SET scheduled_at=?,mode=?,location=?,updated_at=? WHERE id=?').run(s.starts_at,s.mode,s.location,at,id);
    this.db().prepare('DELETE FROM portal_interview_responses WHERE interview_id=?').run(id);
   }else this.db().prepare("INSERT INTO interviews(id,application_id,scheduled_at,mode,location,notes,status,created_at,updated_at) VALUES(?,?,?,?,?,'','scheduled',?,?)").run(id,recordId,s.starts_at,s.mode,s.location,at,at);
   this.db().prepare('INSERT INTO portal_bookings(record_id,slot_id,interview_id) VALUES(?,?,?) ON CONFLICT(record_id) DO UPDATE SET slot_id=excluded.slot_id,interview_id=excluded.interview_id').run(recordId,d.slotId,id);
   this.store.audit('portal',managed?'portal.interview.rescheduled':'portal.interview.booked',id,{slotId:d.slotId});
   return {id,scheduledAt:s.starts_at};
  });
 }
 response(req:Request,id:string,input:unknown){
  const r=this.candidate(req),d=parse(outcomeInput,input);
  this.store.atomic(()=>{
   if(!this.db().prepare("SELECT 1 FROM interviews WHERE id=? AND application_id=? AND status='scheduled' AND scheduled_at>?").get(id,r.id,date()))throw new NotFoundException('Upcoming interview not found.');
   this.db().prepare('INSERT INTO portal_interview_responses(interview_id,response,updated_at) VALUES(?,?,?) ON CONFLICT(interview_id) DO UPDATE SET response=excluded.response,updated_at=excluded.updated_at').run(id,d.response,date());
   this.store.audit('portal','portal.interview.responded',id,{response:d.response});
  });return {ok:true};
 }
 calendarTeam(){
  const enabled=!!googleCalendarConfig();
  const rows=this.db().prepare(`SELECT i.id,i.scheduled_at scheduledAt,i.status,j.title jobTitle,pr.response
   FROM interviews i JOIN records r ON r.id=i.application_id LEFT JOIN jobs j ON j.id=r.job_id
   LEFT JOIN portal_interview_responses pr ON pr.interview_id=i.id WHERE i.scheduled_at>?
   ORDER BY i.scheduled_at ASC,i.id LIMIT 100`).all(date(Date.now()-7*day));
  return {enabled,rows};
 }
 async syncCalendar(actor:string,id:string){
  const config=googleCalendarConfig();
  if(!config)throw new ServiceUnavailableException('Google Calendar is not configured.');
  const i=this.db().prepare(`SELECT i.scheduled_at,i.status,s.minutes FROM interviews i
   LEFT JOIN portal_bookings b ON b.interview_id=i.id LEFT JOIN portal_slots s ON s.id=b.slot_id WHERE i.id=?`).get(id);
  if(!i)throw new NotFoundException('Interview not found.');
  const result=await syncGoogleCalendar(config,{id,date:String(i.scheduled_at),minutes:Number(i.minutes??30),cancelled:i.status==='cancelled'});
  this.store.audit(actor,'portal.google_calendar.'+result.status,id);
  return result;
 }
 calendar(req:Request,id:string){
  const r=this.candidate(req),i=this.db().prepare(`SELECT i.scheduled_at,i.location,i.status,s.minutes FROM interviews i
   LEFT JOIN portal_bookings b ON b.interview_id=i.id LEFT JOIN portal_slots s ON s.id=b.slot_id WHERE i.id=? AND i.application_id=?`).get(id,r.id);
  if(!i||i.status!=='scheduled')throw new NotFoundException('Scheduled interview not found.');
  const start=String(i.scheduled_at),end=date(Date.parse(start)+Number(i.minutes??30)*60_000);
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//RedFox//Recruitment Portal//EN','CALSCALE:GREGORIAN','BEGIN:VEVENT','UID:'+id+'@redfox-portal','DTSTAMP:'+icsStamp(date()),'DTSTART:'+icsStamp(start),'DTEND:'+icsStamp(end),'SUMMARY:RedFox interview','LOCATION:'+icsText(String(i.location)),'BEGIN:VALARM','TRIGGER:-PT1H','ACTION:DISPLAY','DESCRIPTION:RedFox interview reminder','END:VALARM','END:VEVENT','END:VCALENDAR',''].join('\r\n');
 }
}
@Injectable()
class PortalApplicantGuard implements CanActivate{
 constructor(private readonly p:PortalService){}
 canActivate(ctx:ExecutionContext){this.p.candidate(ctx.switchToHttp().getRequest<Request>());return true;}
}
@Controller('portal')
class PortalController{
 constructor(private readonly p:PortalService){}
 @Post('exchange') @HttpCode(200) exchange(@Body() input:unknown,@Res({passthrough:true}) res:Response){res.setHeader('Cache-Control','no-store');return this.p.exchange(input,res);}
 @Get('case') view(@Req() req:Request,@Res({passthrough:true}) res:Response){res.setHeader('Cache-Control','no-store');return this.p.view(req);}
 @Post('logout') @HttpCode(200) logout(@Req() req:Request,@Res({passthrough:true}) res:Response){return this.p.logout(req,res);}
 @Post('resume') @UseGuards(PortalApplicantGuard) @UseInterceptors(FileInterceptor('resume',{limits:{fileSize:fileLimit,files:1,fields:0}})) resume(@Req() req:Request,@UploadedFile() file:Upload|undefined){return this.p.resume(req,file);}
 @Patch('profile') profile(@Req() req:Request,@Body() input:unknown){return this.p.profile(req,input);}
 @Patch('jobs/:id') save(@Req() req:Request,@Param('id') id:string,@Body() input:unknown){return this.p.saved(req,id,input);}
 @Post('shortlist/:id/feedback') feedback(@Req() req:Request,@Param('id') id:string,@Body() input:unknown){return this.p.feedback(req,id,input);}
 @Post('appointment') appointment(@Req() req:Request,@Body() input:unknown){return this.p.appointment(req,input);}
 @Patch('interviews/:id/response') response(@Req() req:Request,@Param('id') id:string,@Body() input:unknown){return this.p.response(req,id,input);}
 @Get('calendar/:id') calendar(@Req() req:Request,@Param('id') id:string,@Res() res:Response){const value=this.p.calendar(req,id);res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','text/calendar; charset=utf-8');res.attachment('redfox-interview.ics').send(value);}
}
@Controller('admin/portals')
@UseGuards(StaffGuard)
class StaffPortalController{
 constructor(private readonly p:PortalService){}
 @Get('cases/:reference') find(@Req() req:StaffRequest,@Param('reference') reference:string){permit(req,'admin','recruiter');return this.p.getCase(reference);}
 @Post('issue') issue(@Req() req:StaffRequest,@Body() input:unknown){permit(req,'admin','recruiter');return this.p.issue(req.staff.email,input);}
 @Post('revoke/:id') revoke(@Req() req:StaffRequest,@Param('id') id:string){permit(req,'admin','recruiter');return this.p.revoke(req.staff.email,id);}
 @Get('shortlist/:id') shortlist(@Req() req:StaffRequest,@Param('id') id:string){permit(req,'admin','recruiter');return this.p.staffShortlists(id);}
 @Post('shortlist/:id') share(@Req() req:StaffRequest,@Param('id') id:string,@Body() input:unknown){permit(req,'admin','recruiter');return this.p.share(req.staff.email,id,input);}
 @Get('calendar') calendar(@Req() req:StaffRequest){permit(req,'admin','recruiter');return this.p.calendarTeam();}
 @Post('calendar/:id/sync') @HttpCode(200) syncCalendar(@Req() req:StaffRequest,@Param('id') id:string){permit(req,'admin','recruiter');return this.p.syncCalendar(req.staff.email,id);}
 @Get('slot-jobs') jobs(@Req() req:StaffRequest){permit(req,'admin','recruiter');return this.p.listJobs();}
 @Get('slots/:job') slots(@Req() req:StaffRequest,@Param('job') job:string){permit(req,'admin','recruiter');return this.p.listSlots(job);}
 @Post('slots') add(@Req() req:StaffRequest,@Body() input:unknown){permit(req,'admin','recruiter');return this.p.addSlot(req.staff.email,input);}
 @Patch('slots/:id/archive') archive(@Req() req:StaffRequest,@Param('id') id:string){permit(req,'admin','recruiter');return this.p.archiveSlot(req.staff.email,id);}
}
@Module({imports:[StaffModule,IntakeModule],controllers:[PortalController,StaffPortalController],providers:[PortalService,PortalApplicantGuard]})
export class PortalsModule{}
