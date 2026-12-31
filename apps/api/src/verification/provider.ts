export type CheckKind='resume'|'assessment'|'background';
export type BrokerConfig={endpoint:URL;token:string};
export function brokerConfig(env:NodeJS.ProcessEnv=process.env):BrokerConfig|null{
 if(env.REDFOX_ENABLE_CHECK_BROKER!=='1'||!env.REDFOX_CHECK_BROKER_URL||!env.REDFOX_CHECK_BROKER_HOST||!env.REDFOX_CHECK_BROKER_TOKEN)return null;
 try{
  const endpoint=new URL(env.REDFOX_CHECK_BROKER_URL);
  if(endpoint.protocol!=='https:'||endpoint.hostname!==env.REDFOX_CHECK_BROKER_HOST||endpoint.username||endpoint.password||endpoint.search||endpoint.hash||endpoint.port||
   !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(endpoint.hostname)||/\.(local|localhost|internal|test|invalid|example)$/.test(endpoint.hostname))return null;
  return {endpoint,token:env.REDFOX_CHECK_BROKER_TOKEN};
 }catch{return null;}
}
export async function askBroker(check:Readonly<{id:string;kind:CheckKind}>,cfg:BrokerConfig,transport:typeof fetch=fetch):Promise<string>{
 const response=await transport(cfg.endpoint,{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(7000),headers:{
   Authorization:'Bearer '+cfg.token,'Content-Type':'application/json','Idempotency-Key':'redfox-verification/'+check.id,
  },
  body:JSON.stringify({externalReference:check.id,kind:check.kind}),
 });
 if(!response.ok){await response.body?.cancel().catch(()=>{});throw new Error('Provider could not accept the case.');}
 const reader=response.body?.getReader();
 if(!reader)throw new Error('Provider response was invalid.');
 let size=0;const chunks:Uint8Array[]=[];
 try{
  for(;;){
   const r=await reader.read();if(r.done)break;
   size+=r.value.length;
   if(size>2048){await reader.cancel();throw new Error('Provider response was too large.');}
   chunks.push(r.value);
  }
 }finally{reader.releaseLock();}
 const body=JSON.parse(Buffer.concat(chunks).toString('utf8')) as {caseId?:unknown};
 if(typeof body?.caseId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(body.caseId))throw new Error('Provider response was invalid.');
 return body.caseId;
}
