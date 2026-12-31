"use client";
import {useEffect,useState,type FormEvent} from "react";
import {request} from "@/lib/api/client";

type Session={role:"admin"|"recruiter"|"publisher"};
type LinkRow={code:string;label:string;source:string;active:boolean};
type ReferralResponse={links:LinkRow[];attribution:{recordId:string;code:string;source:string;reference:string;kind:string;status:string}[]};
type Partner={code:string;label:string;active:boolean;jobIds:string[]};
type PartnerResponse={partners:Partner[];jobs:{id:string;title:string;city:string}[];feedEnabled:boolean};
type Sheets={configured:boolean;running:boolean;state:string;lastAttempt:string|null;lastOk:string|null;nextAt:number;lastError:string|null;counts:{tab:string;items:number}[]|null};
const kinds=["organic","direct","referral","partner","job-board","social","campaign"];
const display=(v:string|number)=>new Date(v).toLocaleString();
const err=(e:unknown)=>e instanceof Error?e.message:"Unable to complete the request.";

export function IntegrationsPanel(){
 const [session,setSession]=useState<Session|null|undefined>();
 const [sheets,setSheets]=useState<Sheets>(); const [referrals,setReferrals]=useState<ReferralResponse>(); const [partners,setPartners]=useState<PartnerResponse>();
 const [partner,setPartner]=useState<Partner>(); const [link,setLink]=useState<LinkRow>(); const [serial,setSerial]=useState(0);
 const [pending,setPending]=useState(false); const [saved,setSaved]=useState(""); const [error,setError]=useState("");
 useEffect(()=>{request<Session>("/admin/session").then(setSession).catch(()=>setSession(null));},[]);
 useEffect(()=>{
  if(!session)return;
  let active=true;
  if(session.role==="admin")void request<Sheets>("/admin/integrations/sheets").then(x=>active&&setSheets(x)).catch(e=>active&&setError(err(e)));
  if(session.role!=="publisher")void request<ReferralResponse>("/admin/integrations/referrals").then(x=>active&&setReferrals(x)).catch(e=>active&&setError(err(e)));
  if(session.role!=="recruiter")void request<PartnerResponse>("/admin/integrations/partners").then(x=>active&&setPartners(x)).catch(e=>active&&setError(err(e)));
  return()=>{active=false;};
 },[session,serial]);
 async function action(run:()=>Promise<unknown>,success:string){
  if(pending)return;
  setPending(true);setError("");setSaved("");
  try{await run();setSaved(success);setSerial(v=>v+1);}catch(e){setError(err(e));}finally{setPending(false);}
 }
 function saveReferral(e:FormEvent<HTMLFormElement>){
  e.preventDefault();const d=new FormData(e.currentTarget);
  void action(async()=>{await request("/admin/integrations/referrals",{code:d.get("code"),label:d.get("label"),source:d.get("source"),active:d.has("active")});setLink(undefined);},"Referral saved.");
 }
 function savePartner(e:FormEvent<HTMLFormElement>){
  e.preventDefault();const d=new FormData(e.currentTarget);
  void action(async()=>{await request("/admin/integrations/partners",{code:d.get("code"),label:d.get("label"),active:d.has("active"),jobIds:d.getAll("job")});setPartner(undefined);},"Partner feed settings saved.");
 }
 if(session===undefined)return <p role="status">Checking staff access…</p>;
 if(!session)return <p>Sign in from the staff dashboard to view integrations.</p>;
 return <div className="content-stack">
  {error&&<p className="error" role="alert">{error}</p>}{saved&&<p className="success" role="status">{saved}</p>}
  {session.role==="admin"&&<section className="panel">
   <h2>Google Sheets mirror</h2><p>Only reference, type, status and timestamps are mirrored. No names, phone numbers, emails or CVs are sent.</p>
   {!sheets?<p role="status">Loading the mirror status…</p>:<>
    <dl className="detail-list"><dt>Configuration</dt><dd>{sheets.configured?"Configured":"Not connected"}</dd>
    <dt>Status</dt><dd>{sheets.running?"Reconciliation in progress":sheets.state}</dd>
    <dt>Last successful sync</dt><dd>{sheets.lastOk?display(sheets.lastOk):"Not run"}</dd>
    {sheets.lastError&&<><dt>Last error</dt><dd>{sheets.lastError}</dd></>}
    {sheets.configured&&sheets.nextAt>0&&<><dt>Next automatic attempt, if enabled</dt><dd>{display(sheets.nextAt)}</dd></>}</dl>
    {sheets.counts&&<ul>{sheets.counts.map(t=><li key={t.tab}>{t.tab}: {t.items} records</li>)}</ul>}
    <button className="btn btn-red" disabled={pending||!sheets.configured||sheets.running} type="button" onClick={()=>void action(async()=>{const x=await request<Sheets>("/admin/integrations/sheets/reconcile",{});setSheets(x);if(x.state!=="synced")throw new Error("Reconciliation status: "+x.state+".");},"Mirror reconciled.")}>Reconcile now</button>
   </>}
  </section>}
  {session.role!=="publisher"&&<section className="panel">
   <h2>Referral tracking</h2><p>Only registered sources are accepted. A recruiter reviews attribution before it counts in reporting.</p>
   {session.role==="admin"&&<form className="staff-forms" key={link?.code??"new-referral"} onSubmit={saveReferral} aria-label="Referral link">
    <fieldset className="fields" disabled={pending}><legend>{link?"Edit referral":"Add referral"}</legend>
    <label className="field">Code<input name="code" required minLength={2} maxLength={40} pattern="[a-z0-9][a-z0-9\-]{1,39}" defaultValue={link?.code} readOnly={!!link}/></label>
    <label className="field">Label<input name="label" required minLength={2} maxLength={80} defaultValue={link?.label}/></label>
    <label className="field">Source<select name="source" defaultValue={link?.source??"referral"}>{kinds.map(k=><option key={k}>{k}</option>)}</select></label>
    <label className="check-field"><input type="checkbox" name="active" defaultChecked={link?.active??true}/> Active</label></fieldset>
    <div className="button-row"><button className="btn btn-red" type="submit" disabled={pending}>Save referral</button>{link&&<button className="btn btn-outline" type="button" onClick={()=>setLink(undefined)}>Cancel edit</button>}</div>
   </form>}
   {!referrals?<p role="status">Loading referrals…</p>:<>
    <h3>Registered links</h3>{!referrals.links.length&&<p>No approved links yet.</p>}
    <ul>{referrals.links.map(r=><li key={r.code}><strong>{r.label}</strong> · {r.source} · {r.active?<a href={"/refer/"+r.code} className="text-link">{"/refer/"+r.code}</a>:"Inactive"}
     {session.role==="admin"&&<> <button type="button" className="text-link" onClick={()=>setLink(r)} aria-label={"Edit referral "+r.label}>Edit</button></>}</li>)}</ul>
    <h3>Attribution review</h3>{!referrals.attribution.length&&<p>No attributed submissions yet.</p>}
    {referrals.attribution.map(r=><article key={r.recordId} className="staff-card"><h4>{r.reference} · {r.kind}</h4>
      <p>{r.source} ({r.code}) · {r.status}</p>{r.status==="pending"&&<div className="button-row">
       {(["accepted","rejected"] as const).map(status=><button key={status} className="btn btn-outline" type="button" disabled={pending}
        aria-label={(status==="accepted"?"Accept ":"Reject ")+r.reference} onClick={()=>void action(()=>request("/admin/integrations/attribution/"+r.recordId,{status},"PATCH"),"Attribution reviewed.")}>{status==="accepted"?"Accept":"Reject"}</button>)}</div>}</article>)}
   </>}
  </section>}
  {session.role!=="recruiter"&&<section className="panel">
   <h2>Partner job feeds</h2><p>Choose approved public listings. The feed is read-only and does not send or post jobs to another service.</p>
   {!partners?<p role="status">Loading partner feeds…</p>:<>
    {!partners.feedEnabled&&<p>Feed URLs stay disabled until the approved HTTPS public origin is configured.</p>}
    {session.role==="admin"&&<form className="staff-forms" key={partner?.code??"new-partner"} onSubmit={savePartner} aria-label="Partner feed">
     <fieldset className="fields" disabled={pending}><legend>{partner?"Edit partner":"Add partner"}</legend>
      <label className="field">Partner code<input name="code" required minLength={2} maxLength={40} pattern="[a-z0-9][a-z0-9\-]{1,39}" defaultValue={partner?.code} readOnly={!!partner}/></label>
      <label className="field">Partner label<input name="label" required minLength={2} maxLength={80} defaultValue={partner?.label}/></label>
      <label className="check-field"><input type="checkbox" name="active" defaultChecked={partner?.active??false}/> Enable public feed</label>
      <fieldset className="span-full"><legend>Approved jobs</legend>{!partners.jobs.length&&<p>No eligible published jobs.</p>}
       {partners.jobs.map(j=><label className="check-field" key={j.id}><input type="checkbox" name="job" value={j.id} defaultChecked={partner?.jobIds.includes(j.id)}/>{j.title} · {j.city}</label>)}</fieldset>
     </fieldset><div className="button-row"><button className="btn btn-red" type="submit" disabled={pending}>Save partner</button>{partner&&<button className="btn btn-outline" type="button" onClick={()=>setPartner(undefined)}>Cancel edit</button>}</div>
    </form>}
    <h3>Configured partners</h3>{!partners.partners.length&&<p>No partners configured.</p>}
    <ul>{partners.partners.map(p=><li key={p.code}><strong>{p.label}</strong> · {p.jobIds.length} approved · {p.active&&partners.feedEnabled
      ?<a className="text-link" href={"/api/feeds/jobs/"+p.code+".xml"}>Open XML feed</a>:"Feed inactive"}
      {session.role==="admin"&&<> <button type="button" className="text-link" onClick={()=>setPartner(p)} aria-label={"Edit partner "+p.label}>Edit</button></>}</li>)}</ul>
   </>}
  </section>}
 </div>;
}
