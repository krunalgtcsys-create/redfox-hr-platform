import {Body,ConflictException,Controller,Get,Injectable,Module,NotFoundException,OnModuleInit,Param,Patch,Post,Query,Req,UseGuards} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {SQLInputValue,SQLOutputValue} from 'node:sqlite';
import {parse,pagination,queryString,str} from '../common/validation';
import {permit,StaffGuard,type StaffRequest} from '../staff/auth';
import {StaffModule} from '../staff/staff';
import {Store} from '../storage/database';

const days=z.iso.date();
const id=z.uuid();
const money=z.number().int().min(0).max(100_000_000_000);
const note=str(0,1200);
const offerForm=z.strictObject({applicationId:id,agreementId:id.optional(),salaryPaise:money,feePaise:money,offerExpires:days,plannedJoin:days,guaranteeDays:z.number().int().min(0).max(365),note:note.optional()});
const offerAction=z.strictObject({action:z.enum(['approve','accept','decline','withdraw','join','no_show','replacement_open','replacement_resolve']),date:days.optional(),note:note.optional()});
const agreementForm=z.strictObject({client:str(2,180),reference:str(2,100),startDate:days,renewalDate:days,defaultFeePaise:money,terms:str(3,3000)}).refine(x=>x.renewalDate>x.startDate,'Renewal date must be after agreement start.');
const agreementAction=z.strictObject({action:z.enum(['activate','renew','end']),renewalDate:days.optional(),note:note.optional()});
const invoiceForm=z.strictObject({offerId:id,reference:str(2,100),issuedDate:days,dueDate:days,note:note.optional()}).refine(x=>x.dueDate>=x.issuedDate,'Due date cannot precede invoice date.');
const invoiceAction=z.strictObject({action:z.enum(['record_paid','void']),date:days.optional(),note:note.optional()});
const moneyFormat=(v:SQLOutputValue)=>Number(v);
const today=()=>new Date().toISOString().slice(0,10);
const stamp=()=>new Date().toISOString();
const safePayload=(raw:SQLOutputValue)=>JSON.parse(String(raw)) as {name?:string;companyName?:string};
type Row=Record<string,SQLOutputValue>;

const offerTransitions={approve:['draft','approved'],accept:['approved','accepted'],decline:['approved','declined'],withdraw:[['draft','approved','accepted'],'withdrawn'],join:['accepted','joined'],no_show:['accepted','no_show'],replacement_open:['joined','replacement_open'],replacement_resolve:['replacement_open','replaced']} as const;
function requireState(value:SQLOutputValue, allowed:string|readonly string[], message:string) {
 if(typeof allowed==='string'?value!==allowed:!allowed.includes(String(value)))throw new ConflictException(message);
}

@Injectable()
class CommercialService implements OnModuleInit{
 constructor(private readonly store:Store){}
 onModuleInit(){
  this.store.db.exec(`
  CREATE TABLE IF NOT EXISTS agreements(id TEXT PRIMARY KEY,client TEXT NOT NULL,reference TEXT NOT NULL COLLATE NOCASE UNIQUE,start_date TEXT NOT NULL,renewal_date TEXT NOT NULL,
    default_fee_paise INTEGER NOT NULL CHECK(default_fee_paise>=0),terms TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN('draft','active','ended')),updated_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS offers(id TEXT PRIMARY KEY,application_id TEXT NOT NULL REFERENCES records(id),agreement_id TEXT REFERENCES agreements(id),
    salary_paise INTEGER NOT NULL CHECK(salary_paise>=0),fee_paise INTEGER NOT NULL CHECK(fee_paise>=0),offer_expires TEXT NOT NULL,planned_join TEXT NOT NULL,joined_date TEXT,guarantee_days INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN('draft','approved','accepted','declined','withdrawn','joined','no_show','replacement_open','replaced')),
    note TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
  CREATE UNIQUE INDEX IF NOT EXISTS offer_live_application ON offers(application_id) WHERE status IN('draft','approved','accepted','joined','replacement_open','replaced');
  CREATE TABLE IF NOT EXISTS commercial_invoices(id TEXT PRIMARY KEY,offer_id TEXT NOT NULL REFERENCES offers(id), reference TEXT NOT NULL COLLATE NOCASE UNIQUE,
    issued_date TEXT NOT NULL,due_date TEXT NOT NULL,paid_date TEXT,amount_paise INTEGER NOT NULL CHECK(amount_paise>0),status TEXT NOT NULL CHECK(status IN('open','paid','void')),note TEXT NOT NULL,updated_at TEXT NOT NULL);
  CREATE UNIQUE INDEX IF NOT EXISTS invoice_live_offer ON commercial_invoices(offer_id) WHERE status IN('open','paid');`);
 }
 private get(table:'offers'|'agreements'|'commercial_invoices',id:string){
  const row=this.store.db.prepare('SELECT * FROM '+table+' WHERE id=?').get(id);
  if(!row)throw new NotFoundException('Commercial record not found.');
  return row;
 }
 private event(actor:string,target:string,event:string,state:string,details:Record<string,unknown>={}){
  this.store.audit(actor,'commercial.'+event,target,{status:state,...details});
 }
 private paged(q:Record<string,unknown>,source:string, cols:string, order:string,map:(x:Row)=>unknown,where='',args:SQLInputValue[]=[]){
  const {page:requested,size}=pagination(q);
  const total=Number(this.store.db.prepare('SELECT COUNT(*) n FROM '+source+where).get(...args)?.n??0);
  const pages=Math.max(1,Math.ceil(total/size)),page=Math.min(pages,requested);
  const items=this.store.db.prepare('SELECT '+cols+' FROM '+source+where+' ORDER BY '+order+' LIMIT ? OFFSET ?').all(...args,size,(page-1)*size).map(map);
  return {items,total,pages,page,pageSize:size};
 }
 agreements(q:Record<string,unknown>){
  const due=queryString(q.renewal);if(due&&due!=='due')parse(z.literal('due'),due);
  return this.paged(q,'agreements','*','renewal_date,id',x=>this.agreementShape(x),due?" WHERE status='active' AND renewal_date<=?":"",due?[today()]:[]);
 }
 private agreementShape(x:Row){
  return {id:x.id,client:x.client,reference:x.reference,startDate:x.start_date,renewalDate:x.renewal_date,defaultFeePaise:moneyFormat(x.default_fee_paise),terms:x.terms,status:x.status,renewalDue:x.status==='active'&&String(x.renewal_date)<=today()};
 }
 private offerShape(x:Row){
  return {id:x.id,applicationId:x.application_id,agreementId:x.agreement_id,client:x.client,candidate:x.payload?safePayload(x.payload).name:undefined,jobTitle:x.job_title,
   salaryPaise:moneyFormat(x.salary_paise),feePaise:moneyFormat(x.fee_paise),offerExpires:x.offer_expires,plannedJoin:x.planned_join,joinedDate:x.joined_date,guaranteeDays:moneyFormat(x.guarantee_days),status:x.status,note:x.note};
 }
 offers(q:Record<string,unknown>){
  const status=queryString(q.status); if(status)parse(z.enum(['draft','approved','accepted','declined','withdrawn','joined','no_show','replacement_open','replaced']),status);
  return this.paged(q,'offers o JOIN records r ON r.id=o.application_id LEFT JOIN jobs j ON j.id=r.job_id LEFT JOIN agreements a ON a.id=o.agreement_id',
   'o.*,r.payload,j.title job_title,a.client','o.updated_at DESC,o.id DESC',x=>this.offerShape(x),status?' WHERE o.status=?':'',status?[status]:[]);
 }
 applications(q:Record<string,unknown>){
  return this.paged(q,"records r LEFT JOIN jobs j ON j.id=r.job_id",'r.id,r.reference,r.payload,j.title job_title','r.created_at DESC,r.id DESC',
   x=>({id:x.id,reference:x.reference,candidate:safePayload(x.payload).name,jobTitle:x.job_title}),
   " WHERE r.kind='application' AND r.status NOT IN ('placed','closed') AND NOT EXISTS (SELECT 1 FROM offers o WHERE o.application_id=r.id AND o.status IN ('draft','approved','accepted','joined','replacement_open','replaced'))");
 }
 private invoiceShape(x:Row){
  return {id:x.id,offerId:x.offer_id,reference:x.reference,issuedDate:x.issued_date,dueDate:x.due_date,paidDate:x.paid_date,amountPaise:moneyFormat(x.amount_paise),status:x.status,note:x.note,
  overdue:x.status==='open'&&String(x.due_date)<today()};
 }
 invoices(q:Record<string,unknown>){
  return this.paged(q,'commercial_invoices','*','issued_date DESC,id DESC',x=>this.invoiceShape(x));
 }
 history(key:string){
  const found=this.store.db.prepare('SELECT 1 FROM offers WHERE id=? UNION ALL SELECT 1 FROM agreements WHERE id=? UNION ALL SELECT 1 FROM commercial_invoices WHERE id=?').get(key,key,key);
  if(!found)throw new NotFoundException('Commercial record not found.');
  return this.store.db.prepare("SELECT actor,event,created_at,data FROM audit WHERE target=? AND event LIKE 'commercial.%' ORDER BY id DESC LIMIT 100").all(key)
   .map(x=>({actor:x.actor,event:x.event,at:x.created_at,...JSON.parse(String(x.data))}));
 }
 createAgreement(body:unknown,actor:string){
  const x=parse(agreementForm,body), key=randomUUID();
  return this.store.atomic(()=>{
   if(this.store.db.prepare('SELECT 1 FROM agreements WHERE reference=?').get(x.reference))throw new ConflictException('That agreement reference already exists.');
   this.store.db.prepare("INSERT INTO agreements VALUES(?,?,?,?,?,?,?,'draft',?)").run(key,x.client,x.reference,x.startDate,x.renewalDate,x.defaultFeePaise,x.terms,stamp());
   this.event(actor,key,'agreement_created','draft');return this.agreementShape(this.get('agreements',key));
  });
 }
 changeAgreement(key:string,body:unknown,actor:string){
  const x=parse(agreementAction,body);
  return this.store.atomic(()=>{
   const prev=this.get('agreements',key);let state=String(prev.status),renewal=String(prev.renewal_date);
   if(x.action==='activate'){requireState(state,'draft','Only draft agreements can be activated.');if(renewal<=today())throw new ConflictException('An expired draft cannot be activated.');state='active';}
   if(x.action==='renew'){requireState(state,'active','Only active agreements can be renewed.');if(!x.renewalDate||x.renewalDate<=renewal||x.renewalDate<=today())throw new ConflictException('Renewal must extend the current term into the future.');renewal=x.renewalDate;}
   if(x.action==='end'){requireState(state,['draft','active'],'The agreement is already ended.');state='ended';}
   this.store.db.prepare('UPDATE agreements SET status=?,renewal_date=?,updated_at=? WHERE id=?').run(state,renewal,stamp(),key);
   this.event(actor,key,'agreement_'+x.action,state,{renewalDate:renewal,note:x.note});return this.agreementShape(this.get('agreements',key));
  });
 }
 createOffer(body:unknown,actor:string){
  const x=parse(offerForm,body),key=randomUUID();
  if(x.offerExpires<today()||x.plannedJoin<today())throw new ConflictException('Offer expiry and proposed joining date cannot be in the past.');
  return this.store.atomic(()=>{
   const source=this.store.db.prepare("SELECT * FROM records WHERE id=? AND kind='application'").get(x.applicationId);
   if(!source)throw new NotFoundException('Application not found.');
   requireState(source.status,['received','screening','shortlisted','interview','qualified','contacted'],'This application is no longer active.');
   if(x.agreementId){const a=this.get('agreements',x.agreementId);requireState(a.status,'active','Choose an active agreement.');if(String(a.start_date)>today()||String(a.renewal_date)<=today())throw new ConflictException('Agreement is outside its valid term.');}
   if(this.store.db.prepare("SELECT 1 FROM offers WHERE application_id=? AND status IN('draft','approved','accepted','joined','replacement_open','replaced')").get(x.applicationId))throw new ConflictException('There is already an active offer or placement for this application.');
   const at=stamp();this.store.db.prepare("INSERT INTO offers(id,application_id,agreement_id,salary_paise,fee_paise,offer_expires,planned_join,guarantee_days,status,note,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,'draft',?,?,?)")
    .run(key,x.applicationId,x.agreementId??null,x.salaryPaise,x.feePaise,x.offerExpires,x.plannedJoin,x.guaranteeDays,x.note??'',at,at);
   this.event(actor,key,'offer_created','draft');return this.offerShape(this.get('offers',key));
  });
 }
 changeOffer(key:string,body:unknown,actor:string){
  const x=parse(offerAction,body);
  return this.store.atomic(()=>{
   const prev=this.get('offers',key),[prior,next]=offerTransitions[x.action];requireState(prev.status,prior,'Action does not match the current offer status.');
   if((x.action==='approve'||x.action==='accept')&&String(prev.offer_expires)<today())throw new ConflictException('This offer has expired.');
   let joined=prev.joined_date as string|null;
   if(x.action==='join'){if(!x.date||x.date>today()||x.date<String(prev.created_at).slice(0,10))throw new ConflictException('Enter an actual joining date between offer creation and today.');joined=x.date;}
   if(x.action==='replacement_open'){
    if(!joined||!Number(prev.guarantee_days))throw new ConflictException('This placement has no replacement guarantee.');
    const deadline=new Date(joined+'T00:00:00Z');deadline.setUTCDate(deadline.getUTCDate()+Number(prev.guarantee_days));
    if(today()>deadline.toISOString().slice(0,10))throw new ConflictException('The replacement guarantee window has expired.');
   }
   this.store.db.prepare('UPDATE offers SET status=?,joined_date=?,updated_at=? WHERE id=?').run(next,joined,stamp(),key);
   if(x.action==='join'){
    this.store.db.prepare("UPDATE records SET status='placed',follow_up_at=NULL,updated_at=? WHERE id=?").run(stamp(),String(prev.application_id));
    this.store.audit(actor,'record.updated',String(prev.application_id),{status:'placed',offerId:key});
   }
   this.event(actor,key,'offer_'+x.action,next,{date:x.date,note:x.note});return this.offerShape(this.get('offers',key));
  });
 }
 createInvoice(body:unknown,actor:string){
  const x=parse(invoiceForm,body),key=randomUUID();
  return this.store.atomic(()=>{
   const o=this.get('offers',x.offerId);requireState(o.status,['joined','replacement_open','replaced'],'Record the placement before creating a bookkeeping invoice.');
   if(!o.agreement_id)throw new ConflictException('The placement must reference a client agreement.');
   if(!Number(o.fee_paise))throw new ConflictException('There is no placement fee to invoice.');
   if(x.issuedDate>today()||x.issuedDate<String(o.joined_date))throw new ConflictException('Invoice date must be between joining and today.');
   if(this.store.db.prepare("SELECT 1 FROM commercial_invoices WHERE reference=? OR (offer_id=? AND status IN('open','paid'))").get(x.reference,x.offerId))throw new ConflictException('An invoice already exists for the placement or reference.');
   this.store.db.prepare("INSERT INTO commercial_invoices(id,offer_id,reference,issued_date,due_date,amount_paise,status,note,updated_at) VALUES(?,?,?,?,?,?,'open',?,?)")
    .run(key,x.offerId,x.reference,x.issuedDate,x.dueDate,Number(o.fee_paise),x.note??'',stamp());
   this.event(actor,key,'invoice_created','open');return this.invoiceShape(this.get('commercial_invoices',key));
  });
 }
 changeInvoice(key:string,body:unknown,actor:string){
  const x=parse(invoiceAction,body);
  return this.store.atomic(()=>{
   const o=this.get('commercial_invoices',key);requireState(o.status,'open','Only open invoices can be changed.');
   const paid=x.action==='record_paid';
   if(paid&&(!x.date||x.date<String(o.issued_date)||x.date>today()))throw new ConflictException('Enter a payment date between invoice issuance and today.');
   const status=paid?'paid':'void';
   this.store.db.prepare('UPDATE commercial_invoices SET status=?,paid_date=?,updated_at=? WHERE id=?').run(status,paid?x.date!:null,stamp(),key);
   this.event(actor,key,'invoice_'+x.action,status,{date:x.date,note:x.note});return this.invoiceShape(this.get('commercial_invoices',key));
  });
 }
}

@Controller('admin/commercial')
@UseGuards(StaffGuard)
class CommercialController{
 constructor(private readonly commercial:CommercialService){}
 @Get('applications') applications(@Req() req:StaffRequest,@Query() q:Record<string,unknown>){permit(req,'admin','recruiter');return this.commercial.applications(q);}
 @Get('offers') offers(@Req() req:StaffRequest,@Query() q:Record<string,unknown>){permit(req,'admin','recruiter');return this.commercial.offers(q);}
 @Post('offers') offer(@Req() req:StaffRequest,@Body() body:unknown){permit(req,'admin','recruiter');return this.commercial.createOffer(body,req.staff.email);}
 @Patch('offers/:id') updateOffer(@Req() req:StaffRequest,@Param('id') key:string,@Body() body:unknown){
  const x=parse(offerAction,body);if(x.action==='approve')permit(req,'admin');else permit(req,'admin','recruiter');
  return this.commercial.changeOffer(key,x,req.staff.email);
 }
 @Get('agreements') agreements(@Req() req:StaffRequest,@Query() q:Record<string,unknown>){permit(req,'admin','recruiter');return this.commercial.agreements(q);}
 @Post('agreements') agreement(@Req() req:StaffRequest,@Body() body:unknown){permit(req,'admin');return this.commercial.createAgreement(body,req.staff.email);}
 @Patch('agreements/:id') updateAgreement(@Req() req:StaffRequest,@Param('id') key:string,@Body() body:unknown){permit(req,'admin');return this.commercial.changeAgreement(key,body,req.staff.email);}
 @Get('invoices') invoices(@Req() req:StaffRequest,@Query() q:Record<string,unknown>){permit(req,'admin');return this.commercial.invoices(q);}
 @Post('invoices') invoice(@Req() req:StaffRequest,@Body() body:unknown){permit(req,'admin');return this.commercial.createInvoice(body,req.staff.email);}
 @Patch('invoices/:id') updateInvoice(@Req() req:StaffRequest,@Param('id') key:string,@Body() body:unknown){permit(req,'admin');return this.commercial.changeInvoice(key,body,req.staff.email);}
 @Get('history/:id') history(@Req() req:StaffRequest,@Param('id') key:string){permit(req,'admin');return this.commercial.history(key);}
}
@Module({imports:[StaffModule],controllers:[CommercialController],providers:[CommercialService]})
export class CommercialModule{}
