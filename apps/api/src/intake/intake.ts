import {BadRequestException,Controller,HttpException,Injectable,Module,Post,Body,Param,PayloadTooLargeException,Req,UploadedFile,UseInterceptors,UnsupportedMediaTypeException,ServiceUnavailableException} from '@nestjs/common';
import {FileInterceptor} from '@nestjs/platform-express';
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync,unlinkSync,existsSync} from 'node:fs';
import {resolve,basename} from 'node:path';
import {execFile} from 'node:child_process';
import type {Request} from 'express';
import {JobsModule,JobsService} from '../jobs/jobs';
import {Store} from '../storage/database';
import {parseAnswers} from '../talent/screening';
import {alerts,application,callback,parse,vacancy,type IntakeKind} from '../common/validation';
import {attachReferral} from '../integrations/referrals';
export const fileLimit=5*1024*1024;
type File={buffer:Buffer,originalname:string,mimetype:string,size:number};
type Input={phone:string,email?:string};
const types:{match:(b:Buffer)=>boolean,mime:string,ext:string}[]=[
 {match:b=>b.subarray(0,5).toString()==='%PDF-'&&b.subarray(-2048).includes(Buffer.from('%%EOF')),mime:'application/pdf',ext:'.pdf'},
 {match:b=>b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&b.subarray(-12).includes(Buffer.from('IEND')),mime:'image/png',ext:'.png'},
 {match:b=>b[0]===255&&b[1]===216&&b[2]===255&&b.at(-2)===255&&b.at(-1)===217,mime:'image/jpeg',ext:'.jpg'},
];
const limitOptions={limits:{fileSize:fileLimit,files:1,fields:9,fieldSize:5100}};
@Injectable()
export class IntakeService{
 private readonly directory:string;
 constructor(private readonly store:Store,private readonly jobs:JobsService){
  this.directory=resolve(store.dir,'resumes');mkdirSync(this.directory,{recursive:true,mode:0o700});
 }
 async storeResume(file:File|undefined,id:string){
  if(!file||file.size<12)throw new BadRequestException('Attach a PDF, PNG or JPEG resume.');
  if(file.size>fileLimit)throw new PayloadTooLargeException('Resume must be 5 MB or smaller.');
  const type=types.find(p=>p.match(file.buffer));
  if(!type||file.mimetype!==type.mime)throw new UnsupportedMediaTypeException('Resume must be a valid PDF, PNG or JPEG.');
  const scanner=process.env.REDFOX_CLAMSCAN_BIN;
  if(process.env.NODE_ENV==='production'&&!scanner)throw new ServiceUnavailableException('Resume screening is not configured. Please contact RedFox.');
  const storageName=id+type.ext,path=resolve(this.directory,storageName);
  writeFileSync(path,file.buffer,{mode:0o600,flag:'wx'});
  try{
   if(scanner)await new Promise<void>((done,fail)=>execFile(scanner,['--no-summary','--',path],{timeout:30_000,maxBuffer:65536},err=>err?fail(err):done()));
  }catch(e){
   unlinkSync(path);
   if((e as {code?:unknown}).code===1)throw new BadRequestException('The resume could not be accepted.');
   throw new ServiceUnavailableException('Resume screening is temporarily unavailable. Please try again.');
  }
  return {path:storageName,mime:type.mime,name:'resume'+type.ext,state:scanner?'clean':'local-unscanned'};
 }
 discardResume(name:string){
  if(basename(name)!==name||!/^[a-f0-9-]{36}\.(pdf|png|jpg)$/.test(name))return;
  const path=resolve(this.directory,name);if(existsSync(path))unlinkSync(path);
 }
 async add(kind:IntakeKind,body:unknown,slug?:string,file?:File,cookie?:string){
  const envelope=kind==='application'&&body&&typeof body==='object'&&!Array.isArray(body)?{...body as Record<string,unknown>}:undefined;
  const rawAnswers=envelope?.screeningAnswers;
  if(envelope)delete envelope.screeningAnswers;
  const d:Input=kind==='vacancy'?parse(vacancy,body):kind==='callback'?parse(callback,body):kind==='alert'?parse(alerts,body):parse(application,envelope??body);
  const job=slug?this.jobs.published(slug):undefined;
  const duplicate=()=>kind==='application'?this.store.db.prepare("SELECT reference FROM records WHERE job_id=? AND phone=? AND kind='application'").get(String(job?.id),d.phone):kind==='alert'?this.store.db.prepare("SELECT reference FROM records WHERE phone=? AND kind='alert'").get(d.phone):undefined;
  const old=duplicate();if(old)return {reference:old.reference};
  if(job)parseAnswers(this.store,String(job.id),rawAnswers);
  const id=randomUUID(), ref='RF-'+id.slice(0,8).toUpperCase();
  const resume=kind==='application'||kind==='cv'?await this.storeResume(file,id):undefined;
  let inserted=false;
  try{
   const result=this.store.atomic(()=>{
    if(slug)this.jobs.published(slug);
    const prior=duplicate();if(prior)return {reference:prior.reference};
    const now=new Date().toISOString();
    const answers=job?parseAnswers(this.store,String(job.id),rawAnswers):[];
    this.store.db.prepare('INSERT INTO records(id,reference,kind,job_id,phone,email,status,payload,resume_path,resume_mime,resume_name,resume_state,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
     .run(id,ref,kind,job?String(job.id):null,d.phone,d.email??null,'received',JSON.stringify(answers.length?{...d,screeningAnswers:answers}:d),resume?.path??null,resume?.mime??null,resume?.name??null,resume?.state??null,now,now);
    if(kind!=='alert')attachReferral(this.store,id,cookie,now);
    if(kind!=='alert')this.store.db.prepare('INSERT INTO outbox(record_id,event,created_at) VALUES(?,?,?)').run(id,'team.'+kind+'.received',now);
    this.store.audit('public','intake.'+kind,id);
    return {reference:ref};
   });
   inserted=result.reference===ref;
   return result;
  }finally{if(!inserted&&resume){const path=resolve(this.directory,resume.path);if(existsSync(path))unlinkSync(path);}}
 }
}
@Controller()
export class IntakeController{
 constructor(private readonly intake:IntakeService){}
 @Post('intake/vacancy') vacancy(@Body() body:unknown,@Req() req:Request){return this.intake.add('vacancy',body,undefined,undefined,req.headers.cookie);}
 @Post('intake/callback') callback(@Body() body:unknown,@Req() req:Request){return this.intake.add('callback',body,undefined,undefined,req.headers.cookie);}
 @Post('intake/alerts') alerts(@Body() body:unknown){return this.intake.add('alert',body);}
 @Post('intake/cv') @UseInterceptors(FileInterceptor('resume',limitOptions))
 cv(@Body() body:unknown,@UploadedFile() file:File|undefined,@Req() req:Request){return this.intake.add('cv',body,undefined,file,req.headers.cookie);}
 @Post('jobs/:slug/applications') @UseInterceptors(FileInterceptor('resume',limitOptions))
 apply(@Param('slug') slug:string,@Body() body:unknown,@UploadedFile() file:File|undefined,@Req() req:Request){return this.intake.add('application',body,slug,file,req.headers.cookie);}
}
@Module({imports:[JobsModule],controllers:[IntakeController],providers:[IntakeService],exports:[IntakeService]})
export class IntakeModule{}
