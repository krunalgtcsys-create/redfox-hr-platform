import { BadRequestException, Controller, Get, Injectable, Module, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { Store } from '../storage/database';
import { permit, StaffGuard, type StaffRequest } from '../staff/auth';
import { StaffModule } from '../staff/staff';

const DAY=86400000;
const stages=['received','contacted','qualified','screening','shortlisted','interview','placed','closed'] as const;
function daysOf(value:unknown):number {
 if(value===undefined)return 30;
 if(typeof value!=='string'||!['7','30','90'].includes(value))throw new BadRequestException('Choose a 7, 30 or 90 day reporting window.');
 return Number(value);
}
function monday(iso:string):string {
 const date=new Date(iso.slice(0,10)+'T00:00:00.000Z');
 date.setUTCDate(date.getUTCDate()-((date.getUTCDay()+6)%7));
 return date.toISOString().slice(0,10);
}
@Injectable()
class PipelineReports {
 constructor(private readonly store:Store){}
 forWindow(raw:unknown, now=new Date()){
  const days=daysOf(raw),to=now.toISOString(),from=new Date(+now-days*DAY).toISOString();
  const rows=this.store.db.prepare(`SELECT kind,status,substr(created_at,1,10) date,COUNT(*) n FROM records
   WHERE created_at>=? AND created_at<=?
   AND kind IN ('application','cv','vacancy','callback') GROUP BY kind,status,date`).all(from,to);
  const count={application:0,cv:0,vacancy:0,callback:0}, status=Object.fromEntries(stages.map(x=>[x,0]));
  let placed=0;
  const weekly=new Map<string,{week:string;applications:number;vacancies:number}>();
  for(let stamp=Date.parse(monday(from)+'T00:00:00.000Z');stamp<=+now;stamp+=7*DAY){
   const week=new Date(stamp).toISOString().slice(0,10);
   weekly.set(week,{week,applications:0,vacancies:0});
  }
  for(const row of rows){
   const kind=String(row.kind) as keyof typeof count,n=Number(row.n),stage=String(row.status),date=String(row.date);
   count[kind]+=n;
   const cohort=weekly.get(monday(date));
   if(cohort&&kind==='application')cohort.applications+=n;
   if(cohort&&kind==='vacancy')cohort.vacancies+=n;
   if(kind==='application'||kind==='cv'){
    if(Object.hasOwn(status,stage))status[stage]+=n;
    if(stage==='placed')placed+=n;
   }
  }
  const openJobs=Number(this.store.db.prepare(`SELECT COUNT(*) n FROM jobs WHERE status='published'
   AND (expires_at IS NULL OR expires_at>?)`).get(to)?.n??0);
  return {days,from,to,totals:{applications:count.application,cv:count.cv,vacancies:count.vacancy,callbacks:count.callback,placed,openJobs},
   stages:stages.map(s=>({status:s,count:status[s]})),weekly:[...weekly.values()]};
 }
}
@Controller('admin/reports')
@UseGuards(StaffGuard)
class PipelineController {
 constructor(private readonly reports:PipelineReports){}
 @Get('pipeline') pipeline(@Req() req:StaffRequest,@Query('days') days:unknown){
  permit(req,'admin','recruiter');
  return this.reports.forWindow(days);
 }
 @Get('pipeline.csv') export(@Req() req:StaffRequest,@Query('days') days:unknown,@Res() res:Response){
  permit(req,'admin','recruiter');
  const report=this.reports.forWindow(days);
  // Column labels are fixed identifiers; data rows contain only server-derived dates and integers.
  const lines=['week_start_utc,applications,vacancy_enquiries',...report.weekly.map(x=>[x.week,x.applications,x.vacancies].join(','))];
  res.type('text/csv').attachment('redfox-pipeline.csv').send(lines.join('\r\n')+'\r\n');
 }
}
@Module({imports:[StaffModule],controllers:[PipelineController],providers:[PipelineReports]})
export class ReportsModule {}
