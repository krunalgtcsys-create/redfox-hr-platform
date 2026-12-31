import {BadRequestException,Body,ConflictException,Controller,Get,HttpCode,Injectable,Module,NotFoundException,Param,Post,Query,Req,Res,ServiceUnavailableException,UseGuards} from '@nestjs/common';
import type {Response} from 'express';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {basename,resolve} from 'node:path';
import {lstatSync} from 'node:fs';
import type {SQLOutputValue} from 'node:sqlite';
import {z} from 'zod';
import {pagination,parse,str} from '../common/validation';
import {permit,StaffGuard,type StaffRequest} from '../staff/auth';
import {StaffModule} from '../staff/staff';
import {Store} from '../storage/database';
import {askBroker,brokerConfig,type CheckKind} from './provider';

const id=z.uuid();
const token=z.string().regex(/^[a-f0-9]{64}$/);
const kinds=z.enum(['resume','assessment','background']);
const modes=z.enum(['local','external']);
const states=z.enum(['awaiting-consent','ready','submitting','submitted','submission-error','review','complete','cancelled','declined']);
const create=z.strictObject({recordId:id,kind:kinds,mode:modes,purpose:str(8,400)});
const review=z.strictObject({notes:str(5,1400),score:z.number().min(0).max(100).optional()});
const tokenInput=z.strictObject({token});
const decision=z.strictObject({token,accept:z.boolean()});
type Row=Record<string,SQLOutputValue>;
const stamp=()=>new Date().toISOString();
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
const DAY=86_400_000;
const typeText:Record<CheckKind,string>={resume:'Resume review',assessment:'Recruitment assessment',background:'Background check'};

@Injectable()
export class VerificationService{
 constructor(private readonly store:Store){
  store.db.exec(`CREATE TABLE IF NOT EXISTS verification_checks(
    id TEXT PRIMARY KEY,record_id TEXT NOT NULL REFERENCES records(id),kind TEXT NOT NULL,mode TEXT NOT NULL,
    purpose TEXT NOT NULL,status TEXT NOT NULL,token_hash TEXT UNIQUE,expires_at INTEGER,consent_at TEXT,
    provider_case TEXT,review_notes TEXT,score REAL,extract TEXT,reviewed_by TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS verification_queue ON verification_checks(status,created_at);
   CREATE UNIQUE INDEX IF NOT EXISTS verification_one_open ON verification_checks(record_id,kind,mode)
    WHERE status NOT IN ('complete','cancelled','declined');`);
  // A stopped single-instance worker may have lost the provider reply; preserve the stable idempotency key.
  store.db.prepare("UPDATE verification_checks SET status='submission-error',updated_at=? WHERE status='submitting'").run(stamp());
 }
 private row(raw:string){
  const x=this.store.db.prepare('SELECT v.*,r.reference,r.resume_path,r.resume_mime,r.resume_state FROM verification_checks v JOIN records r ON r.id=v.record_id WHERE v.id=?').get(parse(id,raw));
  if(!x)throw new NotFoundException('Verification case was not found.');
  return x;
 }
 private view(x:Row,detail=false){
  return {id:x.id,recordId:x.record_id,reference:x.reference,kind:x.kind,mode:x.mode,purpose:x.purpose,status:x.status,createdAt:x.created_at,updatedAt:x.updated_at,
   consentAt:x.consent_at,expiresAt:typeof x.expires_at==='number'?new Date(x.expires_at).toISOString():null,providerCase:x.provider_case,
   score:x.score,reviewedBy:x.reviewed_by,...(detail?{notes:x.review_notes,extract:x.extract}:{})};
 }
 capabilities(){return {broker:!!brokerConfig(),pdfExtraction:!!process.env.REDFOX_PDFTOTEXT_BIN};}
 list(query:Record<string,unknown>){
  const {page,size}=pagination(query);
  const status=query.status===undefined||query.status===''?null:parse(states,query.status);
  const record=query.recordId===undefined||query.recordId===''?null:parse(id,query.recordId);
  const sql='FROM verification_checks v JOIN records r ON r.id=v.record_id WHERE (? IS NULL OR v.status=?) AND (? IS NULL OR v.record_id=?)';
  const n=Number(this.store.db.prepare('SELECT COUNT(*) n '+sql).get(status,status,record,record)?.n??0);
  const pages=Math.max(1,Math.ceil(n/size));const p=Math.min(page,pages);
  const items=this.store.db.prepare('SELECT v.*,r.reference '+sql+' ORDER BY v.created_at DESC,v.id DESC LIMIT ? OFFSET ?').all(status,status,record,record,size,(p-1)*size).map(x=>this.view(x));
  return {items,total:n,page:p,pageSize:size,pages};
 }
 details(checkId:string){return this.view(this.row(checkId),true);}
 start(input:unknown,actor:string){
  const d=parse(create,input),checkId=randomUUID(),now=stamp();
  const consentNeeded=d.kind==='background'||d.mode==='external';
  const oneTime=consentNeeded?randomBytes(32).toString('hex'):null;
  return this.store.atomic(()=>{
   const eligible=this.store.db.prepare("SELECT id FROM records WHERE id=? AND kind IN ('application','cv') AND status!='closed'").get(d.recordId);
   if(!eligible)throw new NotFoundException('Select an active candidate application or CV.');
   const other=this.store.db.prepare("SELECT id FROM verification_checks WHERE record_id=? AND kind=? AND mode=? AND status NOT IN ('complete','cancelled','declined')").get(d.recordId,d.kind,d.mode);
   if(other)throw new ConflictException('An open verification case already exists for this applicant and check.');
   this.store.db.prepare('INSERT INTO verification_checks(id,record_id,kind,mode,purpose,status,token_hash,expires_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(checkId,d.recordId,d.kind,d.mode,d.purpose,consentNeeded?'awaiting-consent':'ready',oneTime?hash(oneTime):null,oneTime?Date.now()+3*DAY:null,now,now);
   this.store.audit(actor,'verification.created',checkId,{kind:d.kind,mode:d.mode});
   return {case:this.details(checkId),consentToken:oneTime};
  });
 }
 private consentRow(raw:string){
  const x=this.store.db.prepare("SELECT * FROM verification_checks WHERE token_hash=? AND status='awaiting-consent' AND expires_at>?").get(hash(raw),Date.now());
  if(!x)throw new NotFoundException('This consent request is invalid, expired or already answered.');
  return x;
 }
 preview(input:unknown){
  const d=parse(tokenInput,input),x=this.consentRow(d.token);
  return {kind:typeText[x.kind as CheckKind],expiresAt:new Date(Number(x.expires_at)).toISOString(),external:x.mode==='external',
   purpose:'RedFox requests your permission to carry out this recruitment check for your application. Your response is private and does not determine a hiring decision.',
   dataUse:x.mode==='external'?'An approved verification broker may receive a case reference and check type. This portal does not send your CV, contact details or identity documents to that broker.':'RedFox records your decision and restricts verification notes to authorized recruitment staff.'};
 }
 respond(input:unknown){
  const d=parse(decision,input);
  return this.store.atomic(()=>{
   const x=this.consentRow(d.token),checkId=String(x.id),now=stamp();
   this.store.db.prepare('UPDATE verification_checks SET status=?,token_hash=NULL,expires_at=NULL,consent_at=?,updated_at=? WHERE id=?')
    .run(d.accept?'ready':'declined',d.accept?now:null,now,checkId);
   this.store.audit('candidate','verification.consent.'+(d.accept?'granted':'declined'),checkId);
   return {accepted:d.accept};
  });
 }
 renew(checkId:string,actor:string){
  const raw=randomBytes(32).toString('hex');
  return this.store.atomic(()=>{
   const x=this.row(checkId);
   if(x.status!=='awaiting-consent')throw new ConflictException('This case is not waiting for consent.');
   this.store.db.prepare('UPDATE verification_checks SET token_hash=?,expires_at=?,updated_at=? WHERE id=?').run(hash(raw),Date.now()+3*DAY,stamp(),checkId);
   this.store.audit(actor,'verification.consent.rotated',checkId);
   return {case:this.details(checkId),consentToken:raw};
  });
 }
 async extract(checkId:string,actor:string){
  const x=this.row(checkId),bin=process.env.REDFOX_PDFTOTEXT_BIN;
  if(x.kind!=='resume'||x.mode!=='local'||x.status!=='ready')throw new ConflictException('Use a ready, local resume case.');
  if(!bin)throw new ServiceUnavailableException('PDF extraction is not configured. Review the resume manually.');
  if(x.resume_mime!=='application/pdf'||!x.resume_path||typeof x.resume_path!=='string'||basename(x.resume_path)!==x.resume_path)throw new BadRequestException('Only stored PDF resumes can be extracted. Review image resumes manually.');
  if(process.env.NODE_ENV==='production'&&x.resume_state!=='clean')throw new ConflictException('The resume has not cleared screening.');
  const path=resolve(this.store.dir,'resumes',x.resume_path);
  let file;try{file=lstatSync(path);}catch{throw new NotFoundException('The PDF resume is unavailable.');}
  if(!file.isFile()||file.size>5*1024*1024)throw new BadRequestException('The PDF resume is unavailable or exceeds the extraction limit.');
  let raw;
  try{
   raw=await new Promise<string>((done,fail)=>execFile(bin,['-q','-f','1','-l','4','-enc','UTF-8',path,'-'],
    {timeout:5000,maxBuffer:262144,encoding:'utf8'},(err,out)=>err?fail(err):done(out)));
  }catch{throw new BadRequestException('Unable to extract text from this PDF. Review the original document manually.');}
  const excerpt=raw.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,' ').trim().slice(0,12000);
  if(!excerpt)throw new BadRequestException('The PDF does not have extractable text. Review it manually.');
  return this.store.atomic(()=>{
   if(this.row(checkId).status!=='ready')throw new ConflictException('Someone changed the case. Reload it.');
   this.store.db.prepare("UPDATE verification_checks SET extract=?,status='review',updated_at=? WHERE id=?").run(excerpt,stamp(),checkId);
   this.store.audit(actor,'verification.resume.extracted',checkId,{maxPages:4});
   return this.details(checkId);
  });
 }
 async submit(checkId:string,actor:string){
  const cfg=brokerConfig();
  if(!cfg)throw new ServiceUnavailableException('The verification broker is not configured. No request was sent.');
  const kind=this.store.atomic(()=>{
   const x=this.row(checkId);
   if(x.mode!=='external'||!x.consent_at||!['ready','submission-error'].includes(String(x.status)))throw new ConflictException('The candidate must consent before this case can be sent. Already submitted cases cannot be sent again.');
   this.store.db.prepare("UPDATE verification_checks SET status='submitting',updated_at=? WHERE id=?").run(stamp(),checkId);
   this.store.audit(actor,'verification.provider.submitting',checkId);
   return x.kind as CheckKind;
  });
  let providerCase;
  try{providerCase=await askBroker({id:checkId,kind},cfg);}catch{
   this.store.atomic(()=>{
    this.store.db.prepare("UPDATE verification_checks SET status='submission-error',updated_at=? WHERE id=?").run(stamp(),checkId);
    this.store.audit(actor,'verification.provider.unconfirmed',checkId);
   });
   throw new ServiceUnavailableException('Provider acceptance could not be confirmed. Retry uses the same case reference.');
  }
  this.store.atomic(()=>{
   this.store.db.prepare("UPDATE verification_checks SET status='submitted',provider_case=?,updated_at=? WHERE id=?").run(providerCase,stamp(),checkId);
   this.store.audit(actor,'verification.provider.accepted',checkId);
  });
  return this.details(checkId);
 }
 finish(checkId:string,input:unknown,actor:string){
  const d=parse(review,input);
  return this.store.atomic(()=>{
   const x=this.row(checkId);
   if(x.mode==='external'?x.status!=='submitted':!['ready','review'].includes(String(x.status)))throw new ConflictException('This case is not ready for human review.');
   if(d.score!==undefined&&x.kind!=='assessment')throw new BadRequestException('Only an assessment may have a numeric score.');
   this.store.db.prepare("UPDATE verification_checks SET status='complete',review_notes=?,score=?,reviewed_by=?,updated_at=? WHERE id=?")
    .run(d.notes,d.score??null,actor,stamp(),checkId);
   this.store.audit(actor,'verification.reviewed',checkId);
   return this.details(checkId);
  });
 }
 cancel(checkId:string,actor:string){
  return this.store.atomic(()=>{
   const x=this.row(checkId);
   if(['submitting','submitted','submission-error','complete','cancelled','declined'].includes(String(x.status)))throw new ConflictException('Submitted provider cases must be managed with the approved broker; closed or in-flight cases cannot be cancelled here.');
   this.store.db.prepare("UPDATE verification_checks SET status='cancelled',token_hash=NULL,expires_at=NULL,updated_at=? WHERE id=?").run(stamp(),checkId);
   this.store.audit(actor,'verification.cancelled',checkId);
   return this.details(checkId);
  });
 }
}

@Controller('admin/verification')
@UseGuards(StaffGuard)
class VerificationAdminController{
 constructor(private readonly service:VerificationService){}
 @Get() list(@Req() req:StaffRequest,@Query() q:Record<string,unknown>){permit(req,'admin','recruiter');return this.service.list(q);}
 @Get('capabilities') cap(@Req() req:StaffRequest){permit(req,'admin','recruiter');return this.service.capabilities();}
 @Get(':id') details(@Req() req:StaffRequest,@Param('id') i:string){permit(req,'admin','recruiter');return this.service.details(i);}
 @Post() start(@Req() req:StaffRequest,@Body() d:unknown){permit(req,'admin','recruiter');return this.service.start(d,req.staff.email);}
 @Post(':id/consent') renew(@Req() req:StaffRequest,@Param('id') i:string){permit(req,'admin','recruiter');return this.service.renew(i,req.staff.email);}
 @Post(':id/extract') extract(@Req() req:StaffRequest,@Param('id') i:string){permit(req,'admin','recruiter');return this.service.extract(i,req.staff.email);}
 @Post(':id/submit') submit(@Req() req:StaffRequest,@Param('id') i:string){permit(req,'admin','recruiter');return this.service.submit(i,req.staff.email);}
 @Post(':id/review') finish(@Req() req:StaffRequest,@Param('id') i:string,@Body() d:unknown){permit(req,'admin','recruiter');return this.service.finish(i,d,req.staff.email);}
 @Post(':id/cancel') cancel(@Req() req:StaffRequest,@Param('id') i:string){permit(req,'admin','recruiter');return this.service.cancel(i,req.staff.email);}
}
@Controller('verification/consent')
class VerificationConsentController{
 constructor(private readonly service:VerificationService){}
 @Post('preview') @HttpCode(200) preview(@Body() d:unknown,@Res({passthrough:true}) res:Response){res.setHeader('Cache-Control','no-store');return this.service.preview(d);}
 @Post() @HttpCode(200) respond(@Body() d:unknown,@Res({passthrough:true}) res:Response){res.setHeader('Cache-Control','no-store');return this.service.respond(d);}
}
@Module({imports:[StaffModule],controllers:[VerificationAdminController,VerificationConsentController],providers:[VerificationService]})
export class VerificationModule {}
