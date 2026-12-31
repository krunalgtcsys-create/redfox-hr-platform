'use client';
import {useCallback,useEffect,useState,type FormEvent} from 'react';
import Link from 'next/link';
import {request} from '@/lib/api/client';

type Candidate={id:string;reference:string;name:string};
type Check={id:string;recordId:string;reference:string;kind:'resume'|'assessment'|'background';mode:'local'|'external';purpose:string;status:string;createdAt:string;consentAt?:string;expiresAt?:string;providerCase?:string;score?:number|null;reviewedBy?:string;notes?:string;extract?:string};
type Page<T>={items:T[];total:number;page:number;pageSize:number;pages:number};
type Caps={broker:boolean;pdfExtraction:boolean};
const endpoint='/admin/verification';
const kindNames={resume:'Resume review',assessment:'Assessment',background:'Background check'};
const statusLabel=(s:string)=>s.replace(/-/g,' ');
const value=(f:FormData,k:string)=>String(f.get(k)??'').trim();
const date=(text:string)=>new Date(text).toLocaleString();
const errors=(e:unknown)=>e instanceof Error?e.message:'Unable to save. Please try again.';

export function VerificationWorkspace(){
 const [caps,setCaps]=useState<Caps|null>(null),[cases,setCases]=useState<Page<Check>|null>(null),[active,setActive]=useState<Check|null>(null);
 const [candidates,setCandidates]=useState<Candidate[]>([]),[search,setSearch]=useState(''),[p,setP]=useState(1),[filter,setFilter]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState(''),[link,setLink]=useState(''),[confirm,setConfirm]=useState(''),[kind,setKind]=useState<'resume'|'assessment'|'background'>('resume');
 const load=useCallback(async()=>{
   const q=new URLSearchParams({page:String(p),pageSize:'10'});
   if(filter)q.set('status',filter);
   setCases(await request<Page<Check>>(endpoint+'?'+q));
 },[p,filter]);
 useEffect(()=>{load().catch(e=>setError(errors(e)));},[load]);
 useEffect(()=>{request<Caps>(endpoint+'/capabilities').then(setCaps).catch(e=>setError(errors(e)));},[]);
 const find=async(term:string)=>{
  const tail='&pageSize=20&q='+encodeURIComponent(term);
  const results=await Promise.all(['application','cv'].map(k=>request<Page<Candidate>>('/admin/records?kind='+k+tail)));
  setCandidates(results.flatMap(r=>r.items));
 };
 useEffect(()=>{find('').catch(()=>{});},[]);
 const share=(secret?:string|null)=>setLink(secret?location.origin+'/staff/verification/consent#'+secret:'');
 const run=async(fn:()=>Promise<void>)=>{
  if(busy)return;setError('');setStatus('');setBusy(true);
  try{await fn();}catch(e){setError(errors(e));}finally{setBusy(false);}
 };
 const show=(id:string)=>run(async()=>{
  setConfirm('');setLink('');setActive(await request<Check>(endpoint+'/'+encodeURIComponent(id)));
 });
 const create=(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();const form=e.currentTarget,f=new FormData(form);
  void run(async()=>{
   const result=await request<{case:Check;consentToken:string|null}>(endpoint,{recordId:value(f,'recordId'),kind:value(f,'kind'),mode:value(f,'mode'),purpose:value(f,'purpose')});
   setActive(result.case);share(result.consentToken);setConfirm('');setStatus('Verification case created.');form.reset();setKind('resume');await load();
  });
 };
 const send=(verb:string,payload:unknown={},message='Verification case updated.')=>{
  if(!active)return;
  const id=active.id;
  void run(async()=>{
   const result=await request<Check|{case:Check;consentToken:string}>(endpoint+'/'+encodeURIComponent(id)+'/'+verb,payload);
   if('case' in result){setActive(result.case);share(result.consentToken);}else{setActive(result);setLink('');}
   setConfirm('');setStatus(message);await load();
  });
 };
 const review=(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();const f=new FormData(e.currentTarget),n=value(f,'score');
  send('review',{notes:value(f,'notes'),...(n!==''?{score:Number(n)}:{})},'Human review recorded.');
 };
 if(error&&!caps)return <div className="panel"><p className="error" role="alert">{error}</p><Link href="/staff" className="btn btn-outline">Staff sign in</Link></div>;
 if(!caps)return <p role="status">Loading verification tools…</p>;
 return <div className="content-stack">
  {!caps.broker&&<p className="muted">External provider sending is disabled. Local and manual review remain available.</p>}
  {error&&<p className="error" role="alert">{error}</p>}{status&&<p className="success" role="status">{status}</p>}
  <section className="panel">
   <h2>New verification case</h2>
   <form aria-label="Find an applicant" className="staff-toolbar" onSubmit={e=>{e.preventDefault();void run(async()=>find(search));}}>
    <label className="field">Applicant name or reference<input value={search} onChange={e=>setSearch(e.target.value)} maxLength={120}/></label>
    <button type="submit" className="btn btn-outline" disabled={busy}>Find applicant</button>
   </form>
   <form aria-label="Create verification case" onSubmit={create} className="staff-forms">
    <fieldset disabled={busy} className="fields"><legend className="sr-only">Verification details</legend>
     <label className="field">Applicant<select name="recordId" aria-label="Applicant" required defaultValue=""><option value="" disabled>Choose an applicant</option>{candidates.map(c=><option key={c.id} value={c.id}>{c.reference} · {c.name}</option>)}</select></label>
     <label className="field">Check type<select name="kind" aria-label="Check type" value={kind} onChange={e=>setKind(e.target.value as typeof kind)}>{Object.entries(kindNames).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>
     <label className="field">Process<select name="mode" aria-label="Process" defaultValue="local"><option value="local">Local or manual</option><option value="external">Approved provider (requires consent)</option></select></label>
     <label className="field span-full">Staff purpose<textarea required name="purpose" minLength={8} maxLength={400} rows={2} placeholder="Why is this action needed for the application?"/></label>
    </fieldset>
    {kind==='background'&&<p className="muted">Candidate consent is required for manual and provider background checks.</p>}
    <button className="btn btn-red" disabled={busy}>Create case</button>
   </form>
  </section>
  {active&&<section className="panel" aria-label="Selected verification case">
   <h2>{kindNames[active.kind]} · {active.reference}</h2>
   <p><span className="chip">{statusLabel(active.status)}</span> · {active.mode==='external'?'Approved provider':'Local or manual'}</p>
   <p>{active.purpose}</p>
   {active.consentAt&&<p>Consent recorded {date(active.consentAt)}.</p>}
   {active.providerCase&&<p>Provider case: <strong>{active.providerCase}</strong></p>}
   {active.status==='awaiting-consent'&&<div className="content-stack">
    <p>Share the consent link directly with the intended candidate. RedFox does not send it automatically. Creating a replacement invalidates the previous link.</p>
    {link&&<><label className="field">One-time candidate consent link<input value={link} readOnly onFocus={e=>e.target.select()}/></label>{active.expiresAt&&<small>Expires {date(active.expiresAt)}</small>}</>}
    <div className="button-row"><button type="button" className="btn btn-outline" disabled={busy} onClick={()=>send('consent',{},'New consent link generated.')}>{link?'Replace consent link':'Generate consent link'}</button></div>
   </div>}
   {active.extract&&<details><summary>Extracted PDF text for review</summary><pre className="pre-line" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:360,overflow:'auto'}}>{active.extract}</pre></details>}
   {active.status==='ready'&&active.mode==='local'&&active.kind==='resume'&&caps.pdfExtraction&&<button type="button" className="btn btn-outline" disabled={busy} onClick={()=>send('extract',{},'PDF text extracted for human review.')}>Extract PDF text</button>}
   {active.mode==='external'&&['ready','submission-error'].includes(active.status)&&caps.broker&&(confirm==='provider'?<div className="panel">
    <p>Send only the case reference and check type to the configured broker? This will not send contact details, the CV or documents.</p>
    <div className="button-row"><button type="button" className="btn btn-red" disabled={busy} onClick={()=>send('submit',{},'Provider accepted the case.')}>Confirm provider request</button><button type="button" className="btn btn-outline" onClick={()=>setConfirm('')}>Go back</button></div>
   </div>:<button type="button" className="btn btn-outline" disabled={busy} onClick={()=>setConfirm('provider')}>Send to approved provider</button>)}
   {(active.mode==='local'?['ready','review'].includes(active.status):active.status==='submitted')&&<form aria-label="Record human review" className="staff-forms" onSubmit={review}>
    <fieldset className="fields" disabled={busy} key={active.id}><legend className="sr-only">Verification review</legend>
    <label className="field span-full">Review summary<textarea name="notes" required minLength={5} maxLength={1400} rows={3} placeholder="Record a minimal review summary, not personal documents."/></label>
    {active.kind==='assessment'&&<label className="field">Manual score (optional)<input name="score" type="number" min={0} max={100} step="any"/></label>}
    </fieldset><button className="btn btn-red" disabled={busy}>Save human review</button>
   </form>}
   {active.notes&&<p className="pre-line"><strong>Reviewed:</strong> {active.notes}{active.score!=null&&<> · Score {active.score}/100</>}</p>}
   {['awaiting-consent','ready','review'].includes(active.status)&&<p><button type="button" className="btn btn-outline" disabled={busy} onClick={()=>{if(confirm==='cancel')send('cancel');else setConfirm('cancel');}}>{confirm==='cancel'?'Confirm cancellation':'Cancel case'}</button></p>}
  </section>}
  <section className="panel">
   <h2>Verification queue</h2>
   <label className="field">Case status<select value={filter} onChange={e=>{setFilter(e.target.value);setP(1);}}>
    <option value="">All statuses</option>{['awaiting-consent','ready','submitted','submission-error','review','complete','cancelled','declined'].map(k=><option value={k} key={k}>{statusLabel(k)}</option>)}
   </select></label>
   {cases?.items.length===0&&<p>No verification cases match this view.</p>}
   {cases?.items.map(c=><article key={c.id} className="staff-card"><h3>{c.reference} · {kindNames[c.kind]}</h3><p className="muted">{statusLabel(c.status)} · {date(c.createdAt)}</p><button type="button" className="btn btn-outline" onClick={()=>void show(c.id)} disabled={busy}>Review {c.reference} {kindNames[c.kind].toLowerCase()}</button></article>)}
   {cases&&cases.pages>1&&<nav className="staff-tabs" aria-label="Verification pages">
    <button type="button" className="btn btn-outline" onClick={()=>setP(cases.page-1)} disabled={cases.page===1}>Previous</button>
    <span>Page {cases.page} of {cases.pages}</span>
    <button type="button" className="btn btn-outline" onClick={()=>setP(cases.page+1)} disabled={cases.page===cases.pages}>Next</button>
   </nav>}
  </section>
 </div>;
}
