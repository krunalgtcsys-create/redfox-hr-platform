import { Injectable, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Store } from '../storage/database';
import { buildMessages, sendDelivery, type PendingMessage } from './notifications.service';

type PendingEvent={id:number;event:string;reference:string;kind:string;email:string|null};
type Delivery=PendingMessage&{outboxId:number};
@Injectable()
class NotificationWorker implements OnModuleInit,OnModuleDestroy {
 private timer?: NodeJS.Timeout;
 private draining=false;
 private stopped=false;
 constructor(private readonly store:Store){}
 onModuleInit(){
  this.store.db.exec(`
   CREATE TABLE IF NOT EXISTS notification_deliveries(
    outbox_id INTEGER NOT NULL REFERENCES outbox(id), channel TEXT NOT NULL, recipient TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'queued', attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, provider_id TEXT,
    PRIMARY KEY(outbox_id,channel)
   );
   CREATE INDEX IF NOT EXISTS notification_due ON notification_deliveries(state,next_at);
  `);
  if(process.env.REDFOX_ENABLE_EMAIL==='1'&&process.env.REDFOX_RESEND_KEY&&process.env.REDFOX_EMAIL_FROM){
   this.timer=setInterval(()=>{void this.tick().catch(()=>{});},4000);
   this.timer.unref();
  }
 }
 onModuleDestroy(){this.stopped=true;if(this.timer)clearInterval(this.timer);}
 private async tick(){
  if(this.draining||this.stopped)return;
  this.draining=true;
  try{
   const now=Date.now();
   const events=this.store.db.prepare(`
    SELECT o.id,o.event,r.reference,r.kind,r.email FROM outbox o JOIN records r ON r.id=o.record_id
    WHERE o.status='queued' ORDER BY o.id LIMIT 20`).all() as unknown as PendingEvent[];
   for(const event of events){
    const messages=buildMessages(event,process.env.REDFOX_TEAM_EMAIL,process.env.REDFOX_EMAIL_CONFIRMATIONS==='1');
    if(!messages.length){this.store.db.prepare("UPDATE outbox SET status='no-recipient' WHERE id=? AND status='queued'").run(event.id);continue;}
    this.store.atomic(()=>{
     for(const message of messages)this.store.db.prepare(`INSERT OR IGNORE INTO notification_deliveries(outbox_id,channel,recipient,created_at,updated_at) VALUES(?,?,?,?,?)`)
      .run(event.id,message.channel,message.recipient,now,now);
     this.store.db.prepare("UPDATE outbox SET status='prepared' WHERE id=? AND status='queued'").run(event.id);
    });
   }
   const batch=this.store.db.prepare(`
    SELECT d.outbox_id outboxId,d.channel,d.recipient,d.attempts,d.created_at createdAt,
     r.reference,r.kind FROM notification_deliveries d JOIN outbox o ON o.id=d.outbox_id JOIN records r ON r.id=o.record_id
    WHERE (d.state='queued' OR (d.state='sending' AND d.updated_at<?)) AND d.next_at<=?
    ORDER BY d.outbox_id LIMIT 12`).all(now-60000,now) as unknown as Array<Delivery&{attempts:number;createdAt:number;reference:string;kind:string}>;
   for(const msg of batch){
    if(this.stopped)break;
    const at=Date.now();
    const lock=this.store.db.prepare(`UPDATE notification_deliveries SET state='sending',attempts=attempts+1,updated_at=?
     WHERE outbox_id=? AND channel=? AND attempts=?`).run(at,msg.outboxId,msg.channel,msg.attempts);
    if(!lock.changes)continue;
    const result=at-msg.createdAt>23*3600000?{state:'failed' as const}:await sendDelivery(msg,{
     apiKey:process.env.REDFOX_RESEND_KEY!,from:process.env.REDFOX_EMAIL_FROM!,
     idempotencyKey:`redfox-email/${msg.reference}/${msg.channel}`,
    });
    const state=result.state==='retry' && msg.attempts<3 ? 'queued' : result.state==='accepted'?'accepted':'failed';
    this.store.atomic(()=>{
     this.store.db.prepare(`UPDATE notification_deliveries SET state=?,next_at=?,provider_id=?,updated_at=?
      WHERE outbox_id=? AND channel=?`).run(state,at+60_000*2**msg.attempts,('id' in result?result.id:null)??null,Date.now(),msg.outboxId,msg.channel);
     const states=this.store.db.prepare("SELECT state FROM notification_deliveries WHERE outbox_id=?").all(msg.outboxId);
     if(states.length&&states.every(r=>r.state==='accepted'||r.state==='failed'))
      this.store.db.prepare("UPDATE outbox SET status=? WHERE id=?").run(states.some(r=>r.state==='failed')?'attention':'accepted',msg.outboxId);
    });
   }
  }finally{this.draining=false;}
 }
}

@Module({providers:[NotificationWorker]})
export class NotificationsModule{}
