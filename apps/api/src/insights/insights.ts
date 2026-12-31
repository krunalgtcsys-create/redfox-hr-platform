import {BadRequestException,Body,Controller,Get,Injectable,Module,Patch,Query,Req,UseGuards} from '@nestjs/common';
import {z} from 'zod';
import {Store} from '../storage/database';
import {StaffGuard,permit,type StaffRequest} from '../staff/auth';
import {StaffModule} from '../staff/staff';
import {parse} from '../common/validation';
const DAY=86400000;
const sources=['direct','organic','referral','partner','job-board','social','campaign','unverified'] as const;
const safeLabel=z.string().trim().min(2).max(60).regex(/^[A-Za-z][A-Za-z .&+#/-]*$/);
const releaseConfig=z.object({publish:z.boolean(),groups:z.array(z.object({city:safeLabel,skill:safeLabel}).strict()).max(30).default([])}).strict();
const dateString=(x:unknown)=>typeof x==='string'?x:'';
export function median(values:number[]){
 if(!values.length)return null;
 const sorted=[...values].sort((a,b)=>a-b),i=Math.floor(sorted.length/2);
 return Math.round((sorted.length%2?sorted[i]:(sorted[i-1]+sorted[i])/2)*10)/10;
}
@Injectable()
class InsightsService{
 constructor(private readonly store:Store){
  this.store.db.exec("CREATE TABLE IF NOT EXISTS public_insights_settings (id INTEGER PRIMARY KEY CHECK(id=1),publish INTEGER NOT NULL CHECK(publish IN(0,1)),groups_json TEXT NOT NULL DEFAULT '[]')");
 }
 private table(name:string){return !!this.store.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);}
 settings(){const row=this.store.db.prepare("SELECT publish,groups_json FROM public_insights_settings WHERE id=1").get();return {publish:row?.publish===1,groups:JSON.parse(String(row?.groups_json??'[]')) as {city:string;skill:string}[]};}
 change(input:z.infer<typeof releaseConfig>,actor:string){
  this.store.atomic(()=>{
   this.store.db.prepare("INSERT INTO public_insights_settings VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET publish=excluded.publish,groups_json=excluded.groups_json").run(input.publish?1:0,JSON.stringify(input.groups));
   this.store.audit(actor,'public-insights.visibility','public-insights',input);
  });
  return this.settings();
 }
 publicSnapshot(){
  const settings=this.settings();
  if(!settings.publish)return {published:false,placements:null,groups:[]};
  const groups=this.publicTalentGroups(settings.groups);
  return {published:true,placements:this.verifiedPlacementCount(),groups};
 }
 private verifiedPlacementCount(){
  if(!this.table('offers'))return null;
  return Number(this.store.db.prepare("SELECT COUNT(DISTINCT application_id) count FROM offers WHERE joined_date IS NOT NULL AND status IN ('joined','replacement_open','replaced')").get()?.count??0);
 }
 private publicTalentGroups(allowed:{city:string;skill:string}[]):{city:string;skill:string;count:number}[]{
  if(!allowed.length||!this.table('talent_profiles'))return [];
  const columns=new Set(this.store.db.prepare("PRAGMA table_info(talent_profiles)").all().map(r=>r.name));
  if(!['record_id','skills','availability','screened','merged_into'].every(x=>columns.has(x)))return [];
  return this.store.db.prepare(`
  SELECT trim(json_extract(r.payload,'$.city')) city, trim(s.value) skill, COUNT(DISTINCT r.phone) count
  FROM talent_profiles t JOIN records r ON r.id=t.record_id JOIN json_each(t.skills) s
  WHERE t.availability='available' AND t.screened=1 AND t.merged_into IS NULL
   AND json_type(r.payload,'$.city')='text' AND length(trim(json_extract(r.payload,'$.city'))) BETWEEN 2 AND 60
   AND s.type='text' AND length(trim(s.value)) BETWEEN 2 AND 50
   AND EXISTS(SELECT 1 FROM json_each(?) allow WHERE lower(json_extract(allow.value,'$.city'))=lower(trim(json_extract(r.payload,'$.city'))) AND lower(json_extract(allow.value,'$.skill'))=lower(trim(s.value)))
   AND r.kind IN ('application','cv') AND r.status NOT IN ('closed','placed')
  GROUP BY lower(trim(json_extract(r.payload,'$.city'))), lower(trim(s.value)) HAVING COUNT(DISTINCT r.phone)>=3
  ORDER BY count DESC,city,skill LIMIT 12`).all(JSON.stringify(allowed)).map(x=>({city:String(x.city),skill:String(x.skill),count:Number(x.count)}));
 }
 metrics(raw:unknown,now=new Date()){
  if(raw!==undefined&&!['7','30','90'].includes(String(raw)))throw new BadRequestException('Choose a 7, 30 or 90 day window.');
  const days=Number(raw??30),from=new Date(+now-days*DAY).toISOString(),to=now.toISOString();
  const attribution=this.table('redfox_attribution');
  const cohorts=this.store.db.prepare(`
   SELECT r.id,r.created_at,r.status,${attribution?"CASE WHEN x.status='accepted' THEN x.source WHEN x.record_id IS NULL THEN 'direct' ELSE 'unverified' END":"'direct'"} source
   FROM records r ${attribution?"LEFT JOIN redfox_attribution x ON x.record_id=r.id":""}
   WHERE r.kind='application' AND r.created_at BETWEEN ? AND ?`).all(from,to);
  const groups=new Map(sources.map(x=>[x,{source:x,applications:0,placed:0,conversion:null as number|null}]));
  const events=this.store.db.prepare(`
   SELECT a.target,
    MIN(CASE WHEN json_extract(a.data,'$.status')='shortlisted' THEN a.created_at END) shortlisted,
    MIN(CASE WHEN json_extract(a.data,'$.status')='placed' THEN a.created_at END) placed
   FROM audit a JOIN records r ON r.id=a.target
   WHERE r.kind='application' AND a.event='record.updated' AND r.created_at BETWEEN ? AND ?
     AND a.created_at>=r.created_at AND a.created_at<=? GROUP BY a.target`).all(from,to,to);
  const index=new Map(events.map(x=>[x.target,x])),shortlist:number[]=[],hire:number[]=[];
  for(const r of cohorts){
   const set=groups.get(String(r.source) as typeof sources[number])??groups.get('unverified')!;
   set.applications++;if(r.status==='placed')set.placed++;
   const event=index.get(r.id);
   if(event?.shortlisted)shortlist.push((Date.parse(String(event.shortlisted))-Date.parse(String(r.created_at)))/DAY);
   if(event?.placed&&r.status==='placed')hire.push((Date.parse(String(event.placed))-Date.parse(String(r.created_at)))/DAY);
  }
  for(const g of groups.values())if(g.applications)g.conversion=Math.round(1000*g.placed/g.applications)/10;
  const columns=this.store.db.prepare("PRAGMA table_info(records)").all();
  const follow=columns.find(row=>row.name==='follow_up_at');
  const workload=this.store.db.prepare(`SELECT assignee,COUNT(*) active,
   ${follow?"SUM(CASE WHEN follow_up_at IS NOT NULL AND follow_up_at<=? THEN 1 ELSE 0 END)":"SUM(0)"} overdue
   FROM records WHERE status NOT IN ('closed','placed') AND kind<>'alert'
   GROUP BY assignee ORDER BY overdue DESC,active DESC,assignee LIMIT 100`).all(...(follow?[to]:[]));
  return {days,from,to,sources:[...groups.values()].filter(x=>x.applications), timeToShortlist:{medianDays:median(shortlist),sampleSize:shortlist.length},
   timeToHire:{medianDays:median(hire),sampleSize:hire.length},workload:workload.map(x=>({assignee:dateString(x.assignee),active:Number(x.active),overdue:Number(x.overdue)}))};
 }
}
@Controller('public/insights')
class PublicInsightsController{
 constructor(private readonly service:InsightsService){}
 @Get() view(){return this.service.publicSnapshot();}
}
@Controller('admin/insights')
@UseGuards(StaffGuard)
class StaffInsightsController{
 constructor(private readonly service:InsightsService){}
 @Get() metrics(@Req() req:StaffRequest,@Query('days') days:unknown){permit(req,'admin','recruiter');return this.service.metrics(days);}
 @Get('settings') settings(@Req() req:StaffRequest){permit(req,'admin');return this.service.settings();}
 @Patch('settings') change(@Req() req:StaffRequest,@Body() body:unknown){permit(req,'admin');return this.service.change(parse(releaseConfig,body),req.staff.email);}
}
@Module({imports:[StaffModule],controllers:[PublicInsightsController,StaffInsightsController],providers:[InsightsService]})
export class InsightsModule{}
