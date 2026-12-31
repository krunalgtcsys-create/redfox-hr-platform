import {BadRequestException,UnprocessableEntityException} from '@nestjs/common';
import {z} from 'zod';
export const str=(min=1,max=180)=>z.string().trim().min(min).max(max);
export const email=z.preprocess(v=>v===''?undefined:v,z.email().max(254).optional());
export const phone=z.string().trim().transform(s=>s.replace(/[\s().-]/g,'')).refine(s=>/^\+?[1-9]\d{7,14}$/.test(s),'Enter a valid mobile number, including country code where applicable.').transform(s=>s.startsWith('+')?s:s.length===10?'+91'+s:'+'+s);
export const consent=z.union([z.literal(true),z.literal('true')]).transform(()=>true);
export const statuses=['received','contacted','qualified','screening','shortlisted','interview','placed','closed'] as const;
export const kinds=['vacancy','callback','cv','application','alert'] as const;
export type IntakeKind=typeof kinds[number];
export const jobStatus=z.enum(['draft','published','paused','closed']);
const amount=z.number().int().nonnegative().max(2_000_000_000).nullable();
export const jobForm=z.strictObject({
 title:str(3,140),city:str(2,80),workMode:z.enum(['On-site','Hybrid','Remote']),industry:str(2,90),
 experience:str(1,70),salaryMin:amount.optional(),salaryMax:amount.optional(),
 description:str(20,9000),status:jobStatus.default('draft'),
 expiresAt:z.iso.date().nullable().optional(),employmentType:str(2,60).optional(),
 companyName:str(0,120).optional(),
}).refine(d=>d.salaryMax==null||d.salaryMin==null||d.salaryMax>=d.salaryMin,'Maximum salary must not be less than minimum salary.')
 .refine(d=>d.status!=='published'||!d.expiresAt||d.expiresAt>=new Date().toISOString().slice(0,10),'A published job cannot have an expiry date in the past.');
export const vacancy=z.strictObject({companyName:str(2,120),role:str(2,140),openings:z.coerce.number().int().min(1).max(10000),salaryRange:str(1,80),phone,email,city:str(0,80).optional(),details:str(0,1500).optional()});
export const callback=z.strictObject({name:str(2,100),phone,reason:str(2,320),preferredTime:str(0,80).optional(),email});
export const application=z.strictObject({name:str(2,100),phone,city:str(2,80),experience:str(1,100),consent,email});
export const alerts=z.strictObject({phone,consent});
export const isoDateTime=z.iso.datetime({offset:true}).transform(v=>new Date(v).toISOString());
export const recordUpdate=z.strictObject({status:z.enum(statuses).optional(),assignee:str(0,120).optional(),note:str(1,1000).optional(),followUpAt:isoDateTime.nullable().optional()}).refine(d=>Object.keys(d).length>0,'No change submitted.');
export const staffLogin=z.strictObject({email:z.email().max(254).transform(s=>s.toLowerCase()),password:str(1,256)});
const secureUrl=z.url().refine(s=>s.startsWith('https://'),'Use an HTTPS URL.').or(z.literal(''));
export const contentForm=z.strictObject({companyName:str(2,120),email:z.email().or(z.literal('')),phone:z.string().max(24),address:str(0,250),
 whatsapp:z.string().regex(/^\d{0,15}$/),instagram:secureUrl,services:z.array(str(2,100)).max(20),industries:z.array(str(2,100)).max(20),
 highlights:z.array(str(2,160)).max(20),hours:str(0,100).optional(),about:str(0,1800).optional(),
 socialPosts:z.array(z.strictObject({title:str(1,100),url:secureUrl})).max(12).optional()});
export const parse=<T>(schema:z.ZodType<T>,data:unknown):T=>{
 const result=schema.safeParse(data);if(result.success)return result.data;
 const x=result.error.issues[0];throw new UnprocessableEntityException((x.path.length?x.path.join('.')+': ':'')+x.message);
};
export function pagination(input:Record<string,unknown>){
 const bounded=(raw:unknown,def:number,max:number)=>{
  if(raw===undefined||raw==='')return def;
  if(typeof raw!=='string'||!/^\d{1,7}$/.test(raw)||Number(raw)<1)throw new BadRequestException('Page and page size must be positive whole numbers.');
  return Math.min(max,Number(raw));
 };
 return {page:bounded(input.page,1,100000),size:bounded(input.pageSize,12,100)};
}
export function queryString(raw:unknown,max=120):string {if(raw===undefined)return '';if(typeof raw!=='string'||raw.length>max)throw new BadRequestException('Invalid search filter.');return raw.trim();}
