"use client";
import {useEffect,useState,type FormEvent} from "react";
import {request} from "@/lib/api/client";
import type {Page} from "@/types/platform";
type Interview={id:string;applicationId:string;candidateName:string;jobTitle:string;scheduledAt:string;mode:"video"|"phone"|"onsite";location:string;notes?:string;updatedAt?:string;status:"scheduled"|"completed"|"cancelled"};
const modes={video:"Video",phone:"Phone",onsite:"On-site"} as const;
const datetime=new Intl.DateTimeFormat(undefined,{dateStyle:"medium",timeStyle:"short"});
export function localInput(value?:string|null){if(!value)return "";const d=new Date(value);return isNaN(+d)?"":new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16);}
export function displayDate(value:string){const d=new Date(value);return isNaN(+d)?"Unspecified time":datetime.format(d);}
function future(value:FormDataEntryValue|null){const d=new Date(String(value??""));if(!Number.isFinite(+d)||+d<=Date.now())throw new Error("Choose a scheduled time in the future.");return d.toISOString();}
function InterviewForm({applicationId,interview,onChanged}:{applicationId?:string;interview?:Interview;onChanged:()=>void}){
 const [pending,setPending]=useState(false),[error,setError]=useState(""),[saved,setSaved]=useState("");
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();if(pending)return;setError("");setSaved("");const form=e.currentTarget,d=new FormData(form);const intent=(e.nativeEvent as SubmitEvent).submitter?.getAttribute("data-intent");setPending(true);
 try{
  if(interview&&(intent==="completed"||intent==="cancelled")){
   await request("/admin/interviews/"+encodeURIComponent(interview.id),{status:intent},"PATCH");
   setSaved(intent==="completed"?"Interview marked completed.":"Interview cancelled.");
  }else{
   const fields={scheduledAt:future(d.get("scheduledAt")),mode:d.get("mode"),location:String(d.get("location")??"").trim(),notes:String(d.get("notes")??"").trim()};
   if(interview)await request("/admin/interviews/"+encodeURIComponent(interview.id),fields,"PATCH");
   else await request("/admin/interviews",{applicationId,...fields});
   setSaved(interview?"Interview updated.":"Interview scheduled.");
   if(!interview)form.reset();
  }
  onChanged();
 }catch(e){setError(e instanceof Error?e.message:"Could not save the interview.");}finally{setPending(false);}
 }
 return <form aria-label={interview?"Edit interview":"Schedule an interview"} className="staff-forms" onSubmit={submit}><fieldset disabled={pending} className="fields"><legend className="sr-only">{interview?"Edit interview":"Schedule an interview"}</legend><label className="field">Interview date and time<input type="datetime-local" name="scheduledAt" min={localInput(new Date().toISOString())} required defaultValue={localInput(interview?.scheduledAt)}/><small>Uses your device time zone.</small></label><label className="field">Interview mode<select name="mode" defaultValue={interview?.mode??"video"}>{Object.entries(modes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label className="field span-full">Location or meeting details<input name="location" required maxLength={300} defaultValue={interview?.location??""}/></label><label className="field span-full">Interview notes (optional)<textarea name="notes" rows={2} maxLength={1000} defaultValue={interview?.notes??""}/></label></fieldset><p className="muted">This saves an internal schedule only. No invitation or notification is sent.</p>{error&&<p className="error" role="alert">{error}</p>}{saved&&<p className="success" role="status">{saved}</p>}<div className="button-row"><button className="btn btn-red" type="submit" disabled={pending}>{pending?"Saving…":interview?"Save interview changes":"Schedule interview"}</button>{interview&&<><button className="btn btn-outline" type="submit" data-intent="completed" formNoValidate disabled={pending}>Mark completed</button><button className="btn btn-outline" type="submit" data-intent="cancelled" formNoValidate disabled={pending}>Cancel interview</button></>}</div></form>;
}
export function ScheduleInterview({applicationId,onChanged}:{applicationId:string;onChanged:()=>void}){return <details className="staff-card interview-schedule"><summary>Schedule an interview</summary><InterviewForm applicationId={applicationId} onChanged={onChanged}/></details>}
export function InterviewQueue(){
 const [section,setSection]=useState<"upcoming"|"all">("upcoming"),[page,setPage]=useState(1),[rev,setRev]=useState(0),[rows,setRows]=useState<Page<Interview>|null>(null),[error,setError]=useState("");
 useEffect(()=>{let active=true;setRows(null);setError("");request<Page<Interview>>("/admin/interviews?page="+page+"&pageSize=10"+(section==="upcoming"?"&upcoming=1":"")).then(data=>{if(active)setRows(data);}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Couldn’t load interviews.");});return()=>{active=false;};},[section,page,rev]);
 const refresh=()=>setRev(n=>n+1);
 return <section aria-label="Interviews"><div className="section-head"><div><h2>Interviews</h2><p className="muted">Schedule from an application, then manage interviews here. RedFox does not send invitations.</p></div></div><div className="staff-tabs" aria-label="Interview views">{(["upcoming","all"] as const).map(x=><button key={x} type="button" className={"btn "+(section===x?"btn-dark":"btn-outline")} aria-pressed={section===x} onClick={()=>{setPage(1);setSection(x);}}>{x==="all"?"All & history":"Upcoming"}</button>)}</div>
 {error&&<p role="alert" className="error">{error} <button type="button" className="btn btn-outline" onClick={refresh}>Try again</button></p>}{!rows&&!error&&<p role="status">Loading interviews…</p>}{rows?.items.length===0&&<p>No {section==="upcoming"?"upcoming ":""}interviews to show.</p>}
 {rows?.items.map(i=><article className="panel staff-card" key={i.id}><div className="section-head"><div><h3>{i.candidateName}</h3><p>{i.jobTitle} · {displayDate(i.scheduledAt)} · {modes[i.mode]}</p></div><span className="chip">{i.status}</span></div><p className="pre-line"><strong>Details:</strong> {i.location}</p>{i.notes&&<p className="pre-line"><strong>Notes:</strong> {i.notes}</p>}{i.status==="scheduled"&&<details><summary>Manage interview</summary><InterviewForm key={i.updatedAt??i.scheduledAt} interview={i} onChanged={refresh}/></details>}</article>)}
 {rows&&rows.pages>1&&<nav className="staff-tabs" aria-label="Interview pages">{Array.from(new Set([1,rows.page-1,rows.page,rows.page+1,rows.pages])).filter(n=>n>0&&n<=rows.pages).sort((a,b)=>a-b).map(n=><button key={n} className={"btn "+(n===rows.page?"btn-dark":"btn-outline")} aria-current={n===rows.page?"page":undefined} aria-label={"Interview page "+n} type="button" onClick={()=>setPage(n)}>{n}</button>)}</nav>}
 </section>;
}
