type Event={reference:string;kind:string;email:string|null};
export type PendingMessage={channel:'team'|'confirmation';recipient:string};
const email=(v:unknown):v is string=>typeof v==='string'&&v.length<=254&&/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v);
export function buildMessages(event:Event,team?:string,confirm=false):PendingMessage[]{
 const messages:PendingMessage[]=[];
 if(email(team))messages.push({channel:'team',recipient:team});
 if(confirm&&event.kind!=='alert'&&email(event.email))messages.push({channel:'confirmation',recipient:event.email});
 return messages;
}
type ProviderResult={state:'accepted';id:string}|{state:'failed'|'retry'};
export async function sendDelivery(msg:PendingMessage&EventLike,options:{apiKey:string;from:string;idempotencyKey:string},request:typeof fetch=fetch):Promise<ProviderResult>{
 const confirmation=msg.channel==='confirmation';
 const subject=confirmation?'RedFox received your submission':'New RedFox item to review';
 const text=confirmation
  ? `RedFox HR Consultancies has received your submission. Your reference is ${msg.reference}. The recruitment team will follow up if further information is needed.`
  : `A new ${msg.kind} item is ready in the RedFox staff dashboard. Reference: ${msg.reference}. Sign in to view it.`;
 try{
  const r=await request('https://api.resend.com/emails',{
   method:'POST',headers:{Authorization:`Bearer ${options.apiKey}`,'Content-Type':'application/json','Idempotency-Key':options.idempotencyKey},
   body:JSON.stringify({from:options.from,to:[msg.recipient],subject,text}),signal:AbortSignal.timeout(8000),
  });
  if(r.status===408||r.status===429||r.status>=500)return {state:'retry'};
  if(!r.ok)return {state:'failed'};
  const data=await r.json() as {id?:unknown};
  return typeof data.id==='string'?{state:'accepted',id:data.id}:{state:'retry'};
 }catch{return {state:'retry'};}
}
type EventLike={reference:string;kind:string};
