"use client";
import Link from "next/link";
import { useCallback,useEffect,useState,type FormEvent } from "react";
import { request } from "@/lib/api/client";
import type { Job,Page } from "@/types/platform";

type Candidate={id:string;reference:string;name:string;city:string;experience:string;kind:string;status:string;skills:string[];tags:string[];availability:string;screened:boolean};
type Pool={id:string;name:string;description:string;members:number};
type Question={id?:string;prompt:string;required:boolean};
type ReviewSettings={skills:string;roleFit:string;evidence:string;feedback:string;recommendation:string};
type Reviews={candidate:Candidate;answers:{questionId:string;prompt:string;answer:string}[];reviews:(ReviewSettings&{reviewer:string;updatedAt:string})[]};
type Outcome={rows:{row:number;status:string;reason?:string}[];counts:Record<string,number>};
const get=(data:FormData,key:string)=>String(data.get(key)??"").trim();
const tags=(x:string)=>x.split(",").map(v=>v.trim()).filter(Boolean);
const errorText=(err:unknown)=>err instanceof Error?err.message:"Could not complete this action.";
const choices=[["unconfirmed","Unconfirmed"],["available","Available"],["not-available","Not available"]];
const rubric=["not-reviewed","insufficient","meets","strong"];
const decisions=["continue","hold","do-not-progress"];
const title=(s:string)=>s.replace(/-/g," ").replace(/\b\w/g,x=>x.toUpperCase());
function reportCounts(v:Outcome){return Object.entries(v.counts).map(([key,n])=>`${n} ${key}`).join(" · ");}

function ProfileCard({record,me,selected,onSelect,onChanged}:{record:Candidate;me:string;selected:boolean;onSelect:(checked:boolean)=>void;onChanged:()=>void}){
 const [notice,message]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const [dupes,setDupes]=useState<(Candidate&{matchedBy:string})[]|null>(null);
 const [review,setReview]=useState<Reviews|null>(null);
 const run=async(action:()=>Promise<void>)=>{message("");setError("");setBusy(true);try{await action();}catch(e){setError(errorText(e));}finally{setBusy(false);}};
 const handle=(e:FormEvent<HTMLFormElement>,action:(d:FormData)=>Promise<void>)=>{e.preventDefault();const d=new FormData(e.currentTarget);void run(()=>action(d));};
 const myReview=review?.reviews.find(item=>item.reviewer===me);
 return <article className="panel staff-card">
  <div className="section-head"><div><h3>{record.name}</h3><p>{record.city} · {record.experience} · {record.reference}</p></div>
   <label className="check-field"><input type="checkbox" checked={selected} onChange={e=>onSelect(e.target.checked)}/> <span>Select <span className="sr-only">{record.name}</span></span></label>
  </div>
  <p>{record.skills.length?record.skills.join(", "):"No skills tagged"} · {title(record.availability)}{record.screened?" · Screened":""}{record.tags.length&&<> · Tags: {record.tags.join(", ")}</>}</p>
  {notice&&<p role="status" className="success">{notice}</p>}{error&&<p role="alert" className="error">{error}</p>}
  <details><summary>Edit talent profile</summary>
   <form onSubmit={e=>handle(e,async d=>{
    await request(`/admin/talent/profiles/${record.id}`,{skills:tags(get(d,"skills")),tags:tags(get(d,"tags")),availability:get(d,"availability"),screened:d.has("screened")},"PATCH");
    message("Talent profile saved.");onChanged();
   })}><fieldset className="fields" disabled={busy}>
    <label className="field">Skills, separated by commas<input name="skills" defaultValue={record.skills.join(", ")} maxLength={820}/></label>
    <label className="field">Tags, separated by commas<input name="tags" defaultValue={record.tags.join(", ")} maxLength={820}/></label>
    <label className="field">Availability<select name="availability" defaultValue={record.availability}>{choices.map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
    <label className="check-field"><input name="screened" type="checkbox" defaultChecked={record.screened}/> <span>Confirm recruiter screening</span></label>
    <button className="btn btn-red" type="submit">Save talent profile</button>
   </fieldset></form>
  </details>
  <details><summary>Review possible duplicates</summary>
   <p>Links keep the original applications and their history. Only staff can link candidates who share a contact detail.</p>
   <button type="button" className="btn btn-outline" disabled={busy} onClick={()=>void run(async()=>setDupes(await request(`/admin/talent/profiles/${record.id}/duplicates`)))}>Find matching records</button>
   {dupes?.length===0&&<p>No matching candidates found.</p>}
   {dupes?.map(d=><form key={d.id} onSubmit={e=>handle(e,async()=>{
    await request("/admin/talent/merge",{primaryId:record.id,duplicateId:d.id,confirmed:true});
    setDupes(null);message("Linked as a duplicate. The original application remains on file.");onChanged();
   })}><fieldset disabled={busy}>
    <legend>{d.name} · {d.reference} · matching {d.matchedBy}</legend>
    <label className="check-field"><input required type="checkbox"/> <span>These records represent the same person. Keep {record.reference} as primary.</span></label>
    <button className="btn btn-outline" type="submit">Confirm duplicate link</button>
   </fieldset></form>)}
  </details>
  {record.kind==="application"&&<details><summary>Application screening &amp; scorecard</summary>
   <button type="button" className="btn btn-outline" disabled={busy} onClick={()=>void run(async()=>setReview(await request(`/admin/talent/applications/${record.id}/review`)))}>Load application review</button>
   {review&&<>
    <h4>Candidate answers</h4>
    {review.answers.length?<dl>{review.answers.map(a=><div key={a.questionId}><dt>{a.prompt}</dt><dd className="pre-line">{a.answer}</dd></div>)}</dl>:<p>No screening answers were captured.</p>}
    <h4>Reviewer scorecards</h4>
    {review.reviews.map(r=><div key={r.reviewer}><strong>{r.reviewer} · {title(r.recommendation)}</strong><p>Skills: {title(r.skills)} · Role fit: {title(r.roleFit)} · Evidence: {title(r.evidence)}</p><p className="pre-line">{r.feedback}</p></div>)}
    <form onSubmit={e=>handle(e,async d=>{
     setReview(await request(`/admin/talent/applications/${record.id}/review`,{skills:get(d,"skills"),roleFit:get(d,"roleFit"),evidence:get(d,"evidence"),feedback:get(d,"feedback"),recommendation:get(d,"recommendation")},"PATCH"));
     message("Scorecard saved. The candidate stage has not changed.");
    })}><fieldset className="fields" disabled={busy}>
     <legend>My decision support scorecard</legend>
     {([["skills","Job-relevant skills"],["roleFit","Role requirements"],["evidence","Strength of job-relevant evidence"]] as const).map(([key,label])=><label key={key} className="field">{label}
      <select name={key} defaultValue={myReview?.[key]||"not-reviewed"}>{rubric.map(v=><option key={v} value={v}>{title(v)}</option>)}</select></label>)}
     <label className="field">Recommendation<select name="recommendation" defaultValue={myReview?.recommendation||"hold"}>{decisions.map(v=><option key={v} value={v}>{title(v)}</option>)}</select></label>
     <label className="field span-full">Job-relevant evidence and reviewer feedback<textarea name="feedback" defaultValue={myReview?.feedback} required minLength={12} maxLength={2000} rows={3}/></label>
     <small className="span-full">The scorecard does not shortlist, reject or change the candidate stage automatically.</small>
     <button type="submit" className="btn btn-red">Save scorecard</button>
    </fieldset></form>
   </>}
  </details>}
 </article>;
}

function QuestionsEditor(){
 const [jobs,setJobs]=useState<Job[]>([]),[job,setJob]=useState(""),[draft,setDraft]=useState<Question[]>([]);
 const [busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 useEffect(()=>{let live=true;request<Page<Job>>("/admin/jobs?pageSize=100").then(v=>{if(live)setJobs(v.items);},e=>{if(live)setError(errorText(e));});return ()=>{live=false;};},[]);
 useEffect(()=>{
  let live=true;setLoaded(false);setDraft([]);setError("");setNotice("");
  if(job)request<{questions:Question[]}>(`/admin/talent/jobs/${job}/questions`).then(v=>{if(live){setDraft(v.questions);setLoaded(true);}},e=>{if(live)setError(errorText(e));});
  return ()=>{live=false;};
 },[job]);
 async function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setBusy(true);setError("");setNotice("");
  try{const v=await request<{questions:Question[]}>(`/admin/talent/jobs/${job}/questions`,{questions:draft},"PATCH");setDraft(v.questions);setNotice("Job screening questions saved.");}catch(e){setError(errorText(e));}finally{setBusy(false);}
 }
 return <section className="panel">
  <h2>Job screening questions</h2><p>Ask for evidence relevant to the role. Existing application answers retain the wording shown to candidates at submission.</p>
  <label className="field">Select a job<select value={job} onChange={e=>setJob(e.target.value)}><option value="">Choose…</option>{jobs.map(j=><option value={j.id} key={j.id}>{j.title} · {title(j.status)}</option>)}</select></label>
  {job&&!loaded&&!error&&<p role="status">Loading screening questions…</p>}
  {error&&<p className="error" role="alert">{error}</p>}{notice&&<p className="success" role="status">{notice}</p>}
  {job&&loaded&&<form onSubmit={save}><fieldset className="fields" disabled={busy}><legend>Questions for this job</legend>
   {draft.map((q,i)=><div key={q.id??i} className="span-full">
    <label className="field">Question {i+1}<input required minLength={8} maxLength={250} value={q.prompt} onChange={e=>setDraft(draft.map((v,j)=>j===i?{...v,prompt:e.target.value}:v))}/></label>
    <label className="check-field"><input type="checkbox" checked={q.required} onChange={e=>setDraft(draft.map((v,j)=>j===i?{...v,required:e.target.checked}:v))}/> <span>Required answer</span></label>
    <button type="button" className="text-link" onClick={()=>setDraft(draft.filter((_,j)=>i!==j))}>Remove question {i+1}</button>
   </div>)}
   {draft.length<8&&<button type="button" className="btn btn-outline" onClick={()=>setDraft([...draft,{prompt:"",required:false}])}>Add screening question</button>}
   <button type="submit" className="btn btn-red">Save questions</button>
  </fieldset></form>}
 </section>;
}

export function TalentWorkspace(){
 const [me,setMe]=useState<string|null|undefined>(),[section,setSection]=useState<"directory"|"screening"|"import">("directory");
 const [page,setPage]=useState(1),[rev,refresh]=useState(0),[filter,setFilter]=useState(""),[pool,setPool]=useState(""),[pools,setPools]=useState<Pool[]>([]);
 const [list,setList]=useState<Page<Candidate>|null>(null),[selected,setSelected]=useState<string[]>([]);
 const [notice,message]=useState(""),[error,setError]=useState(""),[listError,setListError]=useState(""),[busy,setBusy]=useState(false);
 const [outcome,setOutcome]=useState<Outcome|null>(null),[snapshot,setSnapshot]=useState(""),[csv,setCsv]=useState("");
 useEffect(()=>{let live=true;request<{email:string;role:string}>("/admin/session").then(x=>{if(live)setMe(x.role==="publisher"?null:x.email);},()=>{if(live)setMe(null);});return ()=>{live=false;};},[]);
 const load=useCallback(()=>refresh(v=>v+1),[]);
 useEffect(()=>{
  if(!me||section!=="directory")return;
  let alive=true;setListError("");
  const q=new URLSearchParams(filter);q.set("page",String(page));if(pool)q.set("pool",pool);
  Promise.all([request<Page<Candidate>>("/admin/talent?"+q),request<Pool[]>("/admin/talent/pools")]).then(([a,p])=>{if(alive){setList(a);setPools(p);}},e=>{if(alive)setListError(errorText(e));});
  return ()=>{alive=false;};
 },[me,section,page,rev,filter,pool]);
 const handle=(e:FormEvent<HTMLFormElement>,fn:(d:FormData)=>Promise<void>)=>{
  e.preventDefault();if(busy)return;setBusy(true);message("");setError("");
  void fn(new FormData(e.currentTarget,(e.nativeEvent as SubmitEvent).submitter)).catch(e=>setError(errorText(e))).finally(()=>setBusy(false));
 };
 if(me===undefined)return <p role="status">Checking staff access…</p>;
 if(me===null)return <p>Recruiter or administrator access is required. <Link href="/staff">Staff sign in</Link></p>;
 return <>
  <nav className="staff-tabs" aria-label="Talent tools">{([["directory","Talent directory"],["screening","Screening questions"],["import","CSV import"]] as const).map(([v,label])=><button key={v} className={"btn "+(section===v?"btn-dark":"btn-outline")} type="button" aria-pressed={section===v} onClick={()=>{setSection(v);message("");setError("");}}>{label}</button>)}</nav>
  {error&&<p role="alert" className="error">{error}</p>}{notice&&<p role="status" className="success">{notice}</p>}
  {section==="screening"&&<QuestionsEditor/>}
  {section==="import"&&<section className="panel"><h2>Import candidates from CSV</h2>
   <p>Use columns name, phone, city, experience, and optionally email and skills. Separate skills with semicolons. Existing candidate matches are skipped. Imports do not opt candidates into marketing or send any messages.</p>
   <form onSubmit={e=>handle(e,async d=>{
    const value=get(d,"csv"),commit=get(d,"commit")==="yes";
    if(commit&&snapshot!==value)throw new Error("Review the current file before committing the import.");
    const next=await request<Outcome>("/admin/talent/import",{csv:value,mode:commit?"commit":"preview",authorized:d.has("authorized")});
    setOutcome(next);setSnapshot(commit?"":value);message(commit?"Candidate import processed.":"Preview ready. No records created.");
   })}><fieldset className="fields" disabled={busy}>
    <label className="field">Read a CSV file<input type="file" accept=".csv,text/csv" onChange={e=>{const file=e.target.files?.[0];if(!file)return;if(file.size>100000){setError("The CSV must be 100 KB or smaller.");return;}void file.text().then(setCsv,e=>setError(errorText(e)));}}/></label>
    <label className="field span-full">CSV data<textarea name="csv" required maxLength={100000} value={csv} onChange={e=>setCsv(e.target.value)} rows={7} placeholder="name,phone,city,experience,email,skills"/></label>
    <button type="submit" className="btn btn-outline">Preview reconciliation</button>
    {snapshot&&snapshot===csv.trim()&&<><label className="check-field span-full"><input type="checkbox" name="authorized"/> <span>I have permission to import these candidates and reviewed the preview.</span></label>
      <button type="submit" name="commit" value="yes" className="btn btn-red">Commit authorized import</button></>}
   </fieldset></form>
   {outcome&&<><h3>Reconciliation result</h3><p>{reportCounts(outcome)}</p><ul>{outcome.rows.map(x=><li key={x.row}>Row {x.row}: {x.status}{x.reason?" — "+x.reason:""}</li>)}</ul></>}
  </section>}
  {section==="directory"&&<>
   <section className="panel"><h2>Find and organize candidates</h2>
    <form className="staff-toolbar" onSubmit={e=>{e.preventDefault();const d=new FormData(e.currentTarget),p=new URLSearchParams();for(const key of ["q","tag","skill","availability"]){const v=get(d,key);if(v)p.set(key,v);}setFilter(p.toString());setPage(1);setSelected([]);}}>
     <label className="field">Candidate or city<input name="q" maxLength={120}/></label><label className="field">Skill<input name="skill" maxLength={40}/></label>
     <label className="field">Tag<input name="tag" maxLength={40}/></label>
     <label className="field">Availability<select name="availability"><option value="">Any availability</option>{choices.map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
     <button className="btn btn-red" type="submit">Search talent</button>
    </form>
    <label className="field">Saved talent pool<select value={pool} onChange={e=>{setPool(e.target.value);setPage(1);setSelected([]);}}><option value="">All talent</option>{pools.map(x=><option key={x.id} value={x.id}>{x.name} ({x.members})</option>)}</select></label>
    <details><summary>Create a saved pool</summary><form onSubmit={e=>handle(e,async d=>{
     const p=await request<Pool>("/admin/talent/pools",{name:get(d,"poolName"),description:get(d,"description")});message("Saved talent pool created.");setPool(p.id);setPage(1);load();
    })}><fieldset disabled={busy} className="fields"><legend>New talent pool</legend><label className="field">Pool name<input name="poolName" minLength={2} maxLength={80} required/></label>
     <label className="field">Description<input name="description" maxLength={300}/></label><button className="btn btn-red" type="submit">Create pool</button></fieldset></form></details>
    {selected.length>0&&<><p>{selected.length} candidates selected</p>
     <form onSubmit={e=>handle(e,async d=>{
      const field=get(d,"bulkField"),value=get(d,"bulkValue");
      if(field==="availability"&&!choices.some(([id])=>id===value))throw new Error("Use unconfirmed, available, or not-available.");
      await request("/admin/talent/bulk",{ids:selected,changes:field==="tags"?{tags:tags(value)}:{availability:value}});
      message("Bulk update saved.");setSelected([]);load();
     })}><fieldset className="fields" disabled={busy}><legend>Bulk change</legend>
      <label className="field">Change<select name="bulkField"><option value="tags">Replace tags</option><option value="availability">Availability</option></select></label>
      <label className="field">New tags or availability<input name="bulkValue" maxLength={820} required/></label><button className="btn btn-outline" type="submit">Apply to selected</button></fieldset></form>
     {pools.length>0&&<form onSubmit={e=>handle(e,async d=>{
      await request("/admin/talent/pools/"+encodeURIComponent(get(d,"membershipPool"))+"/members",{ids:selected,action:get(d,"membershipAction")});
      message("Pool membership updated.");setSelected([]);load();
     })}><fieldset className="fields" disabled={busy}><legend>Pool membership</legend>
      <label className="field">Talent pool<select name="membershipPool" required>{pools.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      <label className="field">Action<select name="membershipAction"><option value="add">Add to pool</option><option value="remove">Remove from pool</option></select></label>
      <button className="btn btn-outline" type="submit">Update selected memberships</button>
     </fieldset></form>}
    </>}
   </section>
   {listError&&<p role="alert" className="error">{listError}</p>}
   {!list&&!listError&&<p role="status">Loading talent directory…</p>}
   {list&&<><p>{list.total} candidate records · page {list.page} of {list.pages}</p>
    {list.items.length===0&&<p>No matching candidates.</p>}
    {list.items.map(r=><ProfileCard key={r.id} record={r} me={me} selected={selected.includes(r.id)} onSelect={v=>setSelected(rows=>v?[...new Set([...rows,r.id])].slice(0,50):rows.filter(id=>id!==r.id))} onChanged={load}/>)}
    {list.pages>1&&<nav className="staff-tabs" aria-label="Talent directory pages">{[...new Set([1,list.page-1,list.page,list.page+1,list.pages])].filter(n=>n>=1&&n<=list.pages).sort((a,b)=>a-b).map(n=><button key={n} type="button" className={"btn "+(n===list.page?"btn-dark":"btn-outline")} aria-current={n===list.page?"page":undefined} onClick={()=>{setPage(n);setSelected([]);}}>{n}</button>)}</nav>}
   </>}
  </>}
 </>;
}
