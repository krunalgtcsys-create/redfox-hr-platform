import 'reflect-metadata';
import {Controller,Get,Module} from '@nestjs/common';
import {NestFactory} from '@nestjs/core';
import type {NextFunction,Request,Response} from 'express';
import {StorageModule,Store} from './storage/database';
import {JobsModule} from './jobs/jobs';
import {IntakeModule} from './intake/intake';
import {InterviewModule} from './interviews/interviews';
import {StaffModule} from './staff/staff';
import {NotificationsModule} from './notifications/notifications.module';
import {ReportsModule} from './reports/reports';
import {IntegrationsModule} from './integrations/integrations';
import {InsightsModule} from './insights/insights';
import {PortalsModule} from './portals/portals';
import {TalentModule} from './talent/talent.module';
import {CommercialModule} from './commercial/commercial';
import {VerificationModule} from './verification/verification';
@Controller()
class PublicController{
 constructor(private readonly store:Store){}
 @Get('health') health(){this.store.db.prepare('SELECT 1').get();return {ok:true};}
 @Get('content') content(){return this.store.content();}
}
@Module({imports:[StorageModule,JobsModule,IntakeModule,StaffModule,InterviewModule,NotificationsModule,ReportsModule,InsightsModule,PortalsModule,TalentModule,CommercialModule,VerificationModule,IntegrationsModule],controllers:[PublicController]})
export class AppModule{}
export async function bootstrap(){
 const app=await NestFactory.create(AppModule,{logger:['error','warn']});
 const port=Number(process.env.PORT??3001);
 const host=process.env.REDFOX_API_HOST??'127.0.0.1';
 const origins=(process.env.REDFOX_WEB_ORIGINS??(process.env.NODE_ENV==='production'?'':'http://localhost:3000,http://127.0.0.1:3000')).split(',').map(s=>s.trim()).filter(Boolean);
 if(process.env.NODE_ENV==='production'&&(!origins.length||origins.some(o=>!o.startsWith('https://')||new URL(o).origin!==o)))throw new Error('Configure exact HTTPS web origins in production.');
 const allowed=new Set(origins);
 if(process.env.NODE_ENV!=='production')for(const h of ['localhost','127.0.0.1'])allowed.add('http://'+h+':'+port);
 app.enableCors({origin:(origin:string|undefined,callback:(error:Error|null,allowed?:boolean)=>void)=>callback(null,!origin||allowed.has(origin)),credentials:true,methods:['GET','POST','PATCH','OPTIONS'],allowedHeaders:['Content-Type']});
 const hits=new Map<string,{count:number,expires:number}>();
 const window=60_000;
 app.use((req:Request,res:Response,next:NextFunction)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  if(req.path.startsWith('/api/admin'))res.setHeader('Cache-Control','no-store');
  if(!['GET','HEAD','OPTIONS'].includes(req.method)){
   const origin=req.get('origin');
   if(origin&&!allowed.has(origin)||req.get('sec-fetch-site')==='cross-site'&&!origin){res.status(403).json({statusCode:403,message:'Request origin is not authorized.'});return;}
   const now=Date.now(),group=req.path==='/api/admin/login'?'login':'write';
   const key=group+'|'+(req.ip??'unknown');
   if(hits.size>4096)for(const [k,v] of hits)if(v.expires<=now)hits.delete(k);
   if(hits.size>4096&&!hits.has(key)){res.status(429).json({statusCode:429,message:'Too many requests. Try again shortly.'});return;}
   const old=hits.get(key), bucket=old&&old.expires>now?old:{count:0,expires:now+window};
   bucket.count++;hits.set(key,bucket);
   if(bucket.count>(group==='login'?8:45)){res.setHeader('Retry-After',Math.max(1,Math.ceil((bucket.expires-now)/1000)));res.status(429).json({statusCode:429,message:'Too many requests. Try again shortly.'});return;}
  }
  next();
 });
 app.setGlobalPrefix('api'); app.enableShutdownHooks(); await app.listen(port,host);
 return app;
}
if(require.main===module)void bootstrap().catch(()=>{console.error('RedFox API could not start. Check configuration and the data directory.');process.exitCode=1;});
