import {Global,Injectable,Module,OnModuleDestroy} from '@nestjs/common';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,chmodSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
export const defaultContent={
 companyName:'RedFox HR Consultancies', email:'', phone:'', address:'',whatsapp:'',instagram:'https://www.instagram.com/redfoxhr.consultancies/',
 services:['Permanent recruitment','Talent shortlisting','Hiring support'],
 industries:['IT','Sales & Marketing','Manufacturing','Banking','Hospitality','Administration'],
 highlights:['Verified vacancies','Private resume submissions','Recruiter-led shortlisting'],
 hours:'', about:'RedFox connects employers with talent and helps candidates find their next opportunity.',socialPosts:[]
};
@Injectable()
export class Store implements OnModuleDestroy{
 readonly db:DatabaseSync;
 readonly dir:string;
 constructor(){
  this.dir=resolve(process.env.REDFOX_DATA_DIR||'data');
  mkdirSync(this.dir,{recursive:true,mode:0o700});
  const path=resolve(this.dir,'redfox.sqlite');
  this.db=new DatabaseSync(path);chmodSync(path,0o600);
  this.db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS jobs(
      id TEXT PRIMARY KEY,slug TEXT UNIQUE NOT NULL,title TEXT NOT NULL,city TEXT NOT NULL,work_mode TEXT NOT NULL,industry TEXT NOT NULL,
      experience TEXT NOT NULL,salary_min INTEGER,salary_max INTEGER,description TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN('draft','published','paused','closed')),
      employment_type TEXT,company_name TEXT,expires_at TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS jobs_active ON jobs(status,expires_at,created_at);
    CREATE TABLE IF NOT EXISTS records(
      id TEXT PRIMARY KEY,reference TEXT UNIQUE NOT NULL,kind TEXT NOT NULL CHECK(kind IN('vacancy','callback','cv','application','alert')),
      job_id TEXT REFERENCES jobs(id),phone TEXT NOT NULL,email TEXT,status TEXT NOT NULL,assignee TEXT NOT NULL DEFAULT '',
      payload TEXT NOT NULL,resume_path TEXT,resume_mime TEXT,resume_name TEXT,resume_state TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS unique_application ON records(job_id,phone) WHERE kind='application';
    CREATE UNIQUE INDEX IF NOT EXISTS unique_alert ON records(phone) WHERE kind='alert';
    CREATE INDEX IF NOT EXISTS records_queue ON records(kind,status,created_at);
    CREATE TABLE IF NOT EXISTS interviews(
      id TEXT PRIMARY KEY, application_id TEXT NOT NULL REFERENCES records(id), scheduled_at TEXT NOT NULL,
      mode TEXT NOT NULL CHECK(mode IN('video','phone','onsite')), location TEXT NOT NULL, notes TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN('scheduled','completed','cancelled')), created_at TEXT NOT NULL,updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS interview_application ON interviews(application_id,scheduled_at);
    CREATE INDEX IF NOT EXISTS interview_upcoming ON interviews(status,scheduled_at);
    CREATE UNIQUE INDEX IF NOT EXISTS unique_active_interview ON interviews(application_id,scheduled_at) WHERE status='scheduled';
    CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,actor TEXT NOT NULL,event TEXT NOT NULL,target TEXT NOT NULL,data TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS outbox(id INTEGER PRIMARY KEY,record_id TEXT NOT NULL REFERENCES records(id),event TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'queued',created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS content(id INTEGER PRIMARY KEY CHECK(id=1),doc TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,email TEXT NOT NULL,role TEXT NOT NULL,expires INTEGER NOT NULL);
  `);
  if(!this.db.prepare('PRAGMA table_info(records)').all().some(x=>x.name==='follow_up_at'))this.db.exec('ALTER TABLE records ADD COLUMN follow_up_at TEXT');
  this.db.exec('CREATE INDEX IF NOT EXISTS follow_up_queue ON records(status,follow_up_at)');
  this.db.prepare('INSERT OR IGNORE INTO content VALUES(1,?)').run(JSON.stringify(defaultContent));
  if(process.env.REDFOX_DEMO_SEED==='1'&&process.env.NODE_ENV!=='production')this.seed();
 }
 atomic<T>(run:()=>T):T{
  this.db.exec('BEGIN IMMEDIATE');try{const out=run();this.db.exec('COMMIT');return out;}catch(e){this.db.exec('ROLLBACK');throw e;}
 }
 audit(actor:string,event:string,target:string,data:unknown={}){
  this.db.prepare('INSERT INTO audit(actor,event,target,data,created_at) VALUES(?,?,?,?,?)').run(actor,event,target,JSON.stringify(data),new Date().toISOString());
 }
 content(){const x=this.db.prepare('SELECT doc FROM content WHERE id=1').get();return JSON.parse(String(x?.doc));}
 onModuleDestroy(){this.db.close();}
 private seed(){
  if((this.db.prepare('SELECT COUNT(*) n FROM jobs').get()?.n??0)!==0)return;
  this.atomic(()=>{
   const rows=[
    ['sales-executive','Sales Executive','Ahmedabad','On-site','Sales & Marketing','1–3 years',300000,500000],
    ['frontend-engineer','Frontend Engineer','Bengaluru','Hybrid','IT','3–5 years',900000,1600000],
    ['guest-relations-associate','Guest Relations Associate','Jaipur','On-site','Hospitality','0–2 years',240000,380000],
    ['production-supervisor','Production Supervisor','Pune','On-site','Manufacturing','4–6 years',650000,950000],
    ['operations-coordinator','Operations Coordinator','Ahmedabad','Hybrid','Administration','1–3 years',350000,550000],
    ['relationship-manager','Relationship Manager','Mumbai','On-site','Banking','2–4 years',600000,1000000],
   ] as const;
   const query=this.db.prepare("INSERT INTO jobs(id,slug,title,city,work_mode,industry,experience,salary_min,salary_max,description,status,employment_type,company_name,expires_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,'published','Full-time','Demo opening',NULL,?,?)");
   const now=new Date().toISOString();
   for(const row of rows)query.run(randomUUID(),...row,'Illustrative vacancy for testing the RedFox recruitment experience. This is not an active client hiring mandate. Recruiters review every submitted application.',now,now);
  });
 }
}
@Global()
@Module({providers:[Store],exports:[Store]})
export class StorageModule{}
