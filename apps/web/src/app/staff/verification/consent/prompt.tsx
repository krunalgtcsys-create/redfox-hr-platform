'use client';
import {useEffect,useRef,useState} from 'react';
import {request} from '@/lib/api/client';
type Preview={kind:string;purpose:string;dataUse:string;expiresAt:string};
export function CandidateConsent(){
 const key=useRef('');
 const [preview,setPreview]=useState<Preview|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[outcome,setOutcome]=useState<boolean|null>(null);
 useEffect(()=>{
  const fragment=location.hash.slice(1);
  if(fragment&&/^[a-f0-9]{64}$/.test(fragment)){
   key.current=fragment;
   history.replaceState(history.state,'',location.pathname);
  }
  if(!key.current){setError('Open the one-time consent link provided by RedFox.');return;}
  let alive=true;
  request<Preview>('/verification/consent/preview',{token:key.current}).then(v=>{if(alive)setPreview(v);}).catch(e=>{if(alive)setError(e.message);});
  return ()=>{alive=false;};
 },[]);
 async function respond(accept:boolean){
  if(!preview||busy)return;
  setBusy(true);setError('');
  try{
   const answer=await request<{accepted:boolean}>('/verification/consent',{token:key.current,accept});
   key.current='';setOutcome(answer.accepted);
  }catch(e){setError(e instanceof Error?e.message:'Could not save your response.');}finally{setBusy(false);}
 }
 return <section className="panel form-panel">
  <h1>Recruitment verification consent</h1>
  {error&&<p className="error" role="alert">{error}</p>}
  {!preview&&!error&&<p role="status">Validating your consent request…</p>}
  {outcome!==null?<p className="success" role="status">{outcome?'Your permission has been recorded.':'Your decision to decline has been recorded.'}</p>:preview&&<>
   <h2>{preview.kind}</h2><p>{preview.purpose}</p><p>{preview.dataUse}</p><p>You can decline. To ask about withdrawal or information handling, <a href="/contact">contact RedFox</a>.</p>
   <div className="button-row"><button className="btn btn-red" type="button" disabled={busy} onClick={()=>void respond(true)}>I give permission</button><button className="btn btn-outline" type="button" disabled={busy} onClick={()=>void respond(false)}>Decline</button></div>
  </>}
 </section>;
}
