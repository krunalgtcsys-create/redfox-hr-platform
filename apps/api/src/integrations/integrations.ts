import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, Module, NotFoundException, OnModuleDestroy, OnModuleInit, Param, Patch, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { Store } from '../storage/database';
import { StaffModule } from '../staff/staff';
import { permit, StaffGuard, type StaffRequest } from '../staff/auth';
import { parse } from '../common/validation';
import { publicCode, sourceKinds } from './referrals';
import { managedTabs, SheetsAdapter, SheetsError, sheetsConfig, snapshots } from './sheets';

const codeSchema=z.string().trim().toLowerCase().regex(publicCode);
const referralBody=z.strictObject({code:codeSchema,label:z.string().trim().min(2).max(80),source:z.enum(sourceKinds),active:z.boolean()});
const reviewBody=z.strictObject({status:z.enum(['accepted','rejected'])});
const partnerBody=z.strictObject({code:codeSchema,label:z.string().trim().min(2).max(80),active:z.boolean(),jobIds:z.array(z.uuid()).max(1000)});
const nowISO=()=>new Date().toISOString();
const xml=(value:unknown)=>String(value??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[x]??x));
const publicFilter=`status='published' AND (expires_at IS NULL OR expires_at>=?) AND COALESCE(company_name,'')<>'Demo opening'`;
function publicOrigin(){
 const value=process.env.REDFOX_PUBLIC_ORIGIN?.trim();
 if(!value)return;
 try{
  const u=new URL(value);
  if(u.origin===value&&u.protocol==='https:') return value;
 }catch{}
}

@Injectable()
class Integrations implements OnModuleInit,OnModuleDestroy {
 private readonly config=sheetsConfig();
 private readonly adapter=this.config?new SheetsAdapter(this.config):undefined;
 private running=false;
 private timer?: ReturnType<typeof setInterval>;
 private closed=false;
 constructor(private readonly store:Store){
  this.store.db.exec(`
   CREATE TABLE IF NOT EXISTS redfox_referrals(
    code TEXT PRIMARY KEY,source TEXT NOT NULL,label TEXT NOT NULL,active INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
   );
   CREATE TABLE IF NOT EXISTS redfox_attribution(
    record_id TEXT PRIMARY KEY REFERENCES records(id),code TEXT NOT NULL REFERENCES redfox_referrals(code),source TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN('pending','accepted','rejected')),created_at TEXT NOT NULL,reviewed_at TEXT
   );
   CREATE INDEX IF NOT EXISTS redfox_attribution_review ON redfox_attribution(status,created_at);
   CREATE TABLE IF NOT EXISTS redfox_partners(
    code TEXT PRIMARY KEY,label TEXT NOT NULL,active INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
   );
   CREATE TABLE IF NOT EXISTS redfox_partner_jobs(
    code TEXT NOT NULL REFERENCES redfox_partners(code) ON DELETE CASCADE,job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    PRIMARY KEY(code,job_id)
   );
   CREATE TABLE IF NOT EXISTS redfox_sheet_state(
    id INTEGER PRIMARY KEY CHECK(id=1),state TEXT NOT NULL,attempts INTEGER NOT NULL,next_at INTEGER NOT NULL,
    last_attempt TEXT,last_ok TEXT,last_error TEXT,counts TEXT
   );
   INSERT OR IGNORE INTO redfox_sheet_state(id,state,attempts,next_at) VALUES(1,'idle',0,0);
  `);
 }
 onModuleInit(){
  if(this.adapter&&process.env.REDFOX_SHEETS_AUTO==='1'){
   this.timer=setInterval(()=>{if(!this.running)void this.reconcile(false).catch(()=>{});},30_000);
   this.timer.unref();
  }
 }
 async onModuleDestroy(){
  this.closed=true;
  if(this.timer)clearInterval(this.timer);
 }
 state(){
  const s=this.store.db.prepare('SELECT state,attempts,next_at nextAt,last_attempt lastAttempt,last_ok lastOk,last_error lastError,counts FROM redfox_sheet_state WHERE id=1').get()!;
  return {configured:!!this.adapter,running:this.running,tabs:managedTabs.map(t=>t.title),
   state:String(s.state),attempts:Number(s.attempts),nextAt:Number(s.nextAt),lastAttempt:s.lastAttempt?String(s.lastAttempt):null,
   lastOk:s.lastOk?String(s.lastOk):null,lastError:s.lastError?String(s.lastError):null,counts:s.counts?JSON.parse(String(s.counts)):null};
 }
 async reconcile(manual:boolean, actor?:string){
  if(this.closed||!this.adapter)return this.state();
  const previous=this.state();
  if(this.running||(!manual&&Number(previous.nextAt)>Date.now()))return previous;
  // Manual retries are permitted after a minimum delay, preventing parallel provider traffic.
  if(manual&&previous.lastAttempt&&Date.now()-Date.parse(String(previous.lastAttempt))<3000)return previous;
  this.running=true;
  const t=Date.now(), attempt=Number(previous.attempts)+1;
  this.store.db.prepare("UPDATE redfox_sheet_state SET state='running',last_attempt=? WHERE id=1").run(new Date(t).toISOString());
  try{
   const counts=await this.adapter.reconcile(snapshots(this.store));
   if(!this.closed)this.store.db.prepare("UPDATE redfox_sheet_state SET state='synced',attempts=0,next_at=?,last_ok=?,last_error=NULL,counts=? WHERE id=1")
    .run(Date.now()+5*60_000,nowISO(),JSON.stringify(counts));
  }catch(error){
   if(!this.closed){
    const retryable=error instanceof SheetsError&&error.retryable;
    const delay=retryable?Math.min(30*60_000,30_000*2**Math.min(6,attempt-1)):60*60_000;
    this.store.db.prepare("UPDATE redfox_sheet_state SET state=?,attempts=?,next_at=?,last_error=? WHERE id=1")
     .run(retryable?'retrying':'blocked',attempt,Date.now()+delay,error instanceof SheetsError?error.code:'sync-failed');
   }
  }finally{this.running=false;}
  if(actor&&!this.closed)this.store.audit(actor,'integrations.reconcile','sheets',{state:this.state().state});
  return this.closed?{configured:true,state:'shutdown'}:this.state();
 }
 referrals(){
  const links=this.store.db.prepare('SELECT code,label,source,active FROM redfox_referrals ORDER BY created_at DESC LIMIT 150').all()
   .map(row=>({...row,active:!!row.active}));
  const attribution=this.store.db.prepare(`SELECT a.record_id recordId,a.code,a.source,a.status,a.created_at createdAt,r.reference,r.kind
   FROM redfox_attribution a JOIN records r ON r.id=a.record_id
   ORDER BY a.status<>'pending',a.created_at DESC LIMIT 150`).all();
  return {links,attribution};
 }
 saveReferral(body:unknown,actor:string){
  const x=parse(referralBody,body), now=nowISO();
  const known=this.store.db.prepare('SELECT 1 FROM redfox_referrals WHERE code=?').get(x.code);
  if(!known&&Number(this.store.db.prepare('SELECT COUNT(*) n FROM redfox_referrals').get()?.n)>=150)throw new ConflictException('Referral limit reached.');
  this.store.atomic(()=>{
   this.store.db.prepare(`INSERT INTO redfox_referrals(code,label,source,active,created_at,updated_at) VALUES(?,?,?,?,?,?)
    ON CONFLICT(code) DO UPDATE SET label=excluded.label,source=excluded.source,active=excluded.active,updated_at=excluded.updated_at`)
    .run(x.code,x.label,x.source,x.active?1:0,now,now);
   this.store.audit(actor,'integrations.referral.saved',x.code,{source:x.source,active:x.active});
  });
  return x;
 }
 activeReferral(ref:string){
  if(!publicCode.test(ref)||!this.store.db.prepare('SELECT 1 FROM redfox_referrals WHERE code=? AND active=1').get(ref))
   throw new NotFoundException('Referral not found.');
  return {active:true};
 }
 review(id:string,body:unknown,actor:string){
  if(!z.uuid().safeParse(id).success)throw new NotFoundException('Attribution not found.');
  const {status}=parse(reviewBody,body);
  this.store.atomic(()=>{
   const saved=this.store.db.prepare("UPDATE redfox_attribution SET status=?,reviewed_at=? WHERE record_id=? AND status='pending'").run(status,nowISO(),id);
   if(!saved.changes)throw new ConflictException('The attribution was already reviewed or does not exist.');
   this.store.audit(actor,'integrations.attribution.reviewed',id,{status});
  });
  return {status};
 }
 partners(){
  const partners=this.store.db.prepare('SELECT code,label,active FROM redfox_partners ORDER BY created_at DESC LIMIT 100').all().map(row=>({...row,active:!!row.active,
   jobIds:this.store.db.prepare('SELECT job_id id FROM redfox_partner_jobs WHERE code=? ORDER BY job_id').all(String(row.code)).map(x=>x.id)}));
  const jobs=this.store.db.prepare('SELECT id,title,city,slug FROM jobs WHERE '+publicFilter+' ORDER BY title,id LIMIT 1001').all(nowISO().slice(0,10)).slice(0,1000);
  return {partners,jobs,feedEnabled:!!publicOrigin()};
 }
 savePartner(body:unknown,actor:string){
  const x=parse(partnerBody,body);
  const now=nowISO(), unique=[...new Set(x.jobIds)];
  const known=this.store.db.prepare('SELECT 1 FROM redfox_partners WHERE code=?').get(x.code);
  if(!known&&Number(this.store.db.prepare('SELECT COUNT(*) n FROM redfox_partners').get()?.n)>=100)throw new ConflictException('Partner limit reached.');
  this.store.atomic(()=>{
   const job=this.store.db.prepare('SELECT 1 FROM jobs WHERE id=? AND '+publicFilter);
   if(unique.some(id=>!job.get(id,now.slice(0,10))))throw new BadRequestException('Only current published jobs can be distributed.');
   this.store.db.prepare(`INSERT INTO redfox_partners(code,label,active,created_at,updated_at) VALUES(?,?,?,?,?)
    ON CONFLICT(code) DO UPDATE SET label=excluded.label,active=excluded.active,updated_at=excluded.updated_at`)
    .run(x.code,x.label,x.active?1:0,now,now);
   this.store.db.prepare('DELETE FROM redfox_partner_jobs WHERE code=?').run(x.code);
   const add=this.store.db.prepare('INSERT INTO redfox_partner_jobs(code,job_id) VALUES(?,?)');
   unique.forEach(id=>add.run(x.code,id));
   this.store.audit(actor,'integrations.partner.saved',x.code,{count:unique.length,active:x.active});
  });
  return {...x,jobIds:unique};
 }
 feed(segment:string){
  const code=segment.endsWith('.xml')?segment.slice(0,-4):'', origin=publicOrigin();
  if(!origin||!publicCode.test(code)||!this.store.db.prepare('SELECT 1 FROM redfox_partners WHERE code=? AND active=1').get(code))
   throw new NotFoundException('Feed not found.');
  const rows=this.store.db.prepare(`SELECT j.slug,j.title,j.city,j.work_mode,j.industry,j.experience,j.description,j.expires_at,j.updated_at
   FROM redfox_partner_jobs a JOIN jobs j ON j.id=a.job_id WHERE a.code=? AND ${publicFilter} ORDER BY j.slug`).all(code,nowISO().slice(0,10));
  return '<?xml version="1.0" encoding="UTF-8"?>\n<jobs version="1">'+rows.map(row=>{
   const url=origin+'/jobs/'+encodeURIComponent(String(row.slug));
   return '<job><id>'+xml(row.slug)+'</id><title>'+xml(row.title)+'</title><location>'+xml(row.city)+'</location><mode>'+xml(row.work_mode)+'</mode>'+
    '<industry>'+xml(row.industry)+'</industry><experience>'+xml(row.experience)+'</experience><description>'+xml(row.description)+'</description>'+
    '<updated_at>'+xml(row.updated_at)+'</updated_at>'+(row.expires_at?'<valid_through>'+xml(row.expires_at)+'</valid_through>':'')+'<url>'+xml(url)+'</url></job>';
  }).join('')+'</jobs>';
 }
}

@Controller('admin/integrations')
@UseGuards(StaffGuard)
class StaffIntegrationsController {
 constructor(private readonly service:Integrations){}
 @Get('sheets') sheets(@Req() r:StaffRequest){permit(r,'admin');return this.service.state();}
 @Post('sheets/reconcile') sync(@Req() r:StaffRequest){permit(r,'admin');return this.service.reconcile(true,r.staff.email);}
 @Get('referrals') referrals(@Req() r:StaffRequest){permit(r,'admin','recruiter');return this.service.referrals();}
 @Post('referrals') referral(@Req() r:StaffRequest,@Body() b:unknown){permit(r,'admin');return this.service.saveReferral(b,r.staff.email);}
 @Patch('attribution/:id') review(@Req() r:StaffRequest,@Param('id') id:string,@Body() b:unknown){permit(r,'admin','recruiter');return this.service.review(id,b,r.staff.email);}
 @Get('partners') partners(@Req() r:StaffRequest){permit(r,'admin','publisher');return this.service.partners();}
 @Post('partners') savePartner(@Req() r:StaffRequest,@Body() b:unknown){permit(r,'admin');return this.service.savePartner(b,r.staff.email);}
}
@Controller()
class PublicIntegrationsController {
 constructor(private readonly service:Integrations){}
 @Get('referrals/:code') referral(@Param('code') code:string){return this.service.activeReferral(code);}
 @Get('feeds/jobs/:partner') feed(@Param('partner') partner:string,@Res() r:Response){
  return r.type('application/xml').set('Cache-Control','public, max-age=30').set('X-Robots-Tag','noindex').send(this.service.feed(partner));
 }
}
@Module({imports:[StaffModule],controllers:[StaffIntegrationsController,PublicIntegrationsController],providers:[Integrations]})
export class IntegrationsModule{}
