"use client";
import Link from "next/link";
import {useEffect,useState,type FormEvent,type ReactNode} from "react";
import {request} from "@/lib/api/client";
import type {Page} from "@/types/platform";

const api="/admin/commercial";
type Role="admin"|"recruiter"|"publisher";
type Agreement={id:string;client:string;reference:string;startDate:string;renewalDate:string;defaultFeePaise:number;terms:string;status:string;renewalDue:boolean};
type Offer={id:string;applicationId:string;agreementId:string|null;candidate?:string;client?:string;jobTitle?:string;salaryPaise:number;feePaise:number;offerExpires:string;plannedJoin:string;joinedDate:string|null;guaranteeDays:number;status:string;note:string};
type Application={id:string;reference:string;candidate?:string;jobTitle?:string};
type Invoice={id:string;offerId:string;reference:string;issuedDate:string;dueDate:string;paidDate:string|null;amountPaise:number;status:string;note:string;overdue:boolean};
type Audit={actor:string;event:string;at:string;status:string;note?:string};
type Tab="Offers and placements"|"Agreements"|"Invoices";
const day=()=>new Date().toISOString().slice(0,10);
const label=(s:string)=>s.replaceAll("_"," ").replace(/^./,c=>c.toUpperCase());
const amount=(n:number)=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"}).format(n/100);
function value(f:FormData,k:string){return String(f.get(k)??"").trim();}
function paise(v:string){if(!/^\d{1,9}(?:\.\d{1,2})?$/.test(v))throw new Error("Use a non-negative amount with up to two decimal places.");
 const [whole,dec=""]=v.split(".");return Number(whole)*100+Number(dec.padEnd(2,"0"));}
function Field({name,title,type="text",required=true,defaultValue,min,max,step}:{name:string;title:string;type?:string;required?:boolean;defaultValue?:string|number;min?:number;max?:number;step?:string}){
 return <label className="field">{title}<input name={name} type={type} required={required} defaultValue={defaultValue} min={min} max={max} step={step} maxLength={180}/></label>;
}
function Select({name,title,children,required=true}:{name:string;title:string;children:ReactNode;required?:boolean}){
 return <label className="field">{title}<select name={name} required={required} defaultValue=""><option value="">{required?"Choose an option":"None"}</option>{children}</select></label>;
}
function Notes({name="note",title="Notes (optional)",required=false}:{name?:string;title?:string;required?:boolean}){
 return <label className="field span-full">{title}<textarea name={name} rows={3} maxLength={name==="terms"?3000:1200} required={required}/></label>;
}
function Editor({title,submit,children}:{title:string;submit:(f:FormData)=>Promise<void>;children:ReactNode}){
 const [pending,setPending]=useState(false),[error,setError]=useState(""),[saved,setSaved]=useState(false);
 async function onSubmit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(pending)return;setPending(true);setError("");setSaved(false);
  const form=e.currentTarget;
  try{await submit(new FormData(form));setSaved(true);form.reset();}
  catch(e){setError(e instanceof Error?e.message:"Unable to save. Please try again.");}
  finally{setPending(false);}
 }
 return <form className="staff-forms" aria-label={title} onSubmit={onSubmit}><fieldset className="fields" disabled={pending}><legend className="sr-only">{title}</legend>{children}</fieldset>
 {error&&<p className="error" role="alert">{error}</p>}{saved&&<p className="success" role="status">Saved.</p>}
 <button type="submit" className="btn btn-red" disabled={pending}>{pending?"Saving…":title}</button></form>;
}
function History({id}:{id:string}){
 const [rows,setRows]=useState<Audit[]|null>(null),[fail,setFail]=useState("");
 async function load(){setFail("");try{setRows(await request<Audit[]>(api+"/history/"+encodeURIComponent(id)));}catch(e){setFail(e instanceof Error?e.message:"Could not load history.");}}
 return <section className="stack"><button type="button" className="btn btn-outline" onClick={load}>Show audit history</button>{fail&&<p role="alert">{fail}</p>}
 {rows&&<ul>{rows.map((x,i)=><li key={i}><strong>{label(x.event.replace(/^commercial\./,""))}</strong> · {new Date(x.at).toLocaleString()} · {x.actor}{x.note&&<p>{x.note}</p>}</li>)}</ul>}</section>;
}
const offerActions:Record<string,string[]>={draft:["approve","withdraw"],approved:["accept","decline","withdraw"],accepted:["join","no_show","withdraw"],joined:["replacement_open"],replacement_open:["replacement_resolve"]};
const offerLabels:Record<string,string>={approve:"Approve",accept:"Record acceptance",decline:"Record decline",withdraw:"Withdraw offer",join:"Confirm joining",no_show:"Record no-show",replacement_open:"Open replacement case",replacement_resolve:"Resolve replacement case"};
function OfferCard({item,role,refresh}:{item:Offer;role:Role;refresh:()=>Promise<void>}){
 const actions=(offerActions[item.status]??[]).filter(x=>x!=="approve"||role==="admin");
 const [decision,setDecision]=useState("");
 return <article className="panel staff-card"><div className="section-head"><div><h3>{item.candidate??"Application"} {item.jobTitle&&"· "+item.jobTitle}</h3><p>{item.client??"No agreement selected"} · {label(item.status)}</p></div><span className="chip">{amount(item.feePaise)} fee</span></div>
 <dl className="detail-list"><dt>Proposed salary</dt><dd>{amount(item.salaryPaise)}</dd><dt>Offer expiry</dt><dd>{item.offerExpires}</dd><dt>Planned joining</dt><dd>{item.plannedJoin}</dd><dt>Actual joining</dt><dd>{item.joinedDate??"Not recorded"}</dd><dt>Replacement guarantee</dt><dd>{item.guaranteeDays} days</dd></dl>
 {item.note&&<p className="pre-line">{item.note}</p>}{actions.length>0&&<details><summary>Record offer or placement action</summary>
 <Editor title="Save offer action" submit={async d=>{await request(api+"/offers/"+item.id,{action:value(d,"action"),date:value(d,"date")||undefined,note:value(d,"note")||undefined},"PATCH");await refresh();}}>
 <label className="field">Action<select required name="action" value={decision} onChange={e=>setDecision(e.target.value)}><option value="">Choose an action</option>{actions.map(a=><option key={a} value={a}>{offerLabels[a]}</option>)}</select></label>
 {decision==="join"&&<Field name="date" title="Actual joining date" type="date" defaultValue={day()}/>}<Notes/>
 </Editor></details>}{role==="admin"&&<History id={item.id}/>}</article>;
}
function AgreementCard({item,role,refresh}:{item:Agreement;role:Role;refresh:()=>Promise<void>}){
 const actions=item.status==="draft"?["activate","end"]:item.status==="active"?["renew","end"]:[];
 const [decision,setDecision]=useState("");
 return <article className="panel staff-card"><div className="section-head"><div><h3>{item.client}</h3><p>{item.reference} · {label(item.status)}</p></div>{item.renewalDue&&<span className="chip">Renewal due</span>}</div>
 <dl className="detail-list"><dt>Starts</dt><dd>{item.startDate}</dd><dt>Renewal date</dt><dd>{item.renewalDate}</dd><dt>Default fee</dt><dd>{amount(item.defaultFeePaise)}</dd></dl><p className="pre-line">{item.terms}</p>
 {role==="admin"&&actions.length>0&&<details><summary>Manage agreement</summary><Editor title="Save agreement action" submit={async d=>{await request(api+"/agreements/"+item.id,{action:value(d,"action"),renewalDate:value(d,"renewalDate")||undefined,note:value(d,"note")||undefined},"PATCH");await refresh();}}>
 <label className="field">Action<select required name="action" value={decision} onChange={e=>setDecision(e.target.value)}><option value="">Choose an action</option>{actions.map(a=><option key={a} value={a}>{label(a)}</option>)}</select></label>{decision==="renew"&&<Field name="renewalDate" title="New renewal date" type="date"/>}<Notes/>
 </Editor></details>}{role==="admin"&&<History id={item.id}/>}</article>;
}
function InvoiceCard({item,refresh}:{item:Invoice;refresh:()=>Promise<void>}){
 const [decision,setDecision]=useState("");
 return <article className="panel staff-card"><div className="section-head"><div><h3>{item.reference}</h3><p>{label(item.status)} {item.overdue&&"· Overdue"}</p></div><span className="chip">{amount(item.amountPaise)}</span></div>
 <dl className="detail-list"><dt>Issued</dt><dd>{item.issuedDate}</dd><dt>Due</dt><dd>{item.dueDate}</dd><dt>Paid</dt><dd>{item.paidDate??"Not recorded"}</dd></dl>
 {item.note&&<p>{item.note}</p>}{item.status==="open"&&<details><summary>Record invoice action</summary><Editor title="Save invoice action" submit={async d=>{await request(api+"/invoices/"+item.id,{action:value(d,"action"),date:value(d,"date")||undefined,note:value(d,"note")||undefined},"PATCH");await refresh();}}>
 <label className="field">Action<select required name="action" value={decision} onChange={e=>setDecision(e.target.value)}><option value="">Choose an action</option><option value="record_paid">Record existing payment</option><option value="void">Void bookkeeping entry</option></select></label>{decision==="record_paid"&&<Field name="date" title="Date payment was received" type="date" defaultValue={day()}/>}<Notes/>
 </Editor></details>}<History id={item.id}/></article>;
}
export function CommercialWorkspace(){
 const [role,setRole]=useState<Role|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState("");
 const [tab,setTab]=useState<Tab>("Offers and placements"),[page,setPage]=useState(1),[count,setCount]=useState(1),[due,setDue]=useState(false);
 const [applicants,setApplicants]=useState<Application[]>([]),[agreementOptions,setAgreementOptions]=useState<Agreement[]>([]),[billable,setBillable]=useState<Offer[]>([]);
 const [offers,setOffers]=useState<Offer[]>([]),[agreements,setAgreements]=useState<Agreement[]>([]),[invoices,setInvoices]=useState<Invoice[]>([]);
 useEffect(()=>{request<{role:Role}>("/admin/session").then(x=>setRole(x.role)).catch(()=>setRole(null)).finally(()=>setLoading(false));},[]);
 const list=async<T,>(name:string)=>request<Page<T>>(api+"/"+name+(name.includes("?")?"&":"?")+"pageSize=100");
 async function refresh(){
  if(role!=="admin"&&role!=="recruiter")return;
  try{
   setError("");
   const query="?page="+page+"&pageSize=10";
   if(tab==="Offers and placements"){
    const [o,a,ag]=await Promise.all([request<Page<Offer>>(api+"/offers"+query),list<Application>("applications"),list<Agreement>("agreements")]);
    setOffers(o.items);setCount(o.pages);setApplicants(a.items);setAgreementOptions(ag.items.filter(x=>x.status==="active"));
   }else if(tab==="Agreements"){
    const a=await request<Page<Agreement>>(api+"/agreements"+query+(due?"&renewal=due":""));setAgreements(a.items);setCount(a.pages);
   }else if(role==="admin"){
    const [i,o]=await Promise.all([request<Page<Invoice>>(api+"/invoices"+query),list<Offer>("offers")]);setInvoices(i.items);setCount(i.pages);
    setBillable(o.items.filter(x=>x.agreementId&&x.feePaise>0&&["joined","replacement_open","replaced"].includes(x.status)));
   }
  }catch(e){setError(e instanceof Error?e.message:"Could not load commercial records.");}
 }
 useEffect(()=>{void refresh();},[role,tab,page,due]);
 if(loading)return <p role="status">Checking staff access…</p>;
 if(!role)return <p>Please <Link href="/staff">sign in to the staff workspace</Link>.</p>;
 if(role==="publisher")return <p>Your publisher role cannot access commercial operations.</p>;
 const tabs:Tab[]=role==="admin"?["Offers and placements","Agreements","Invoices"]:["Offers and placements","Agreements"];
 function show(t:Tab){setError("");setPage(1);setCount(1);setTab(t);}
 return <div className="staff-shell"><nav className="staff-tabs" aria-label="Commercial sections">{tabs.map(t=><button type="button" key={t} className={"btn "+(t===tab?"btn-dark":"btn-outline")} aria-pressed={t===tab} onClick={()=>show(t)}>{t}</button>)}</nav>
 {error&&<p className="error" role="alert">{error} <button type="button" onClick={refresh} className="btn btn-outline">Try again</button></p>}
 {tab==="Offers and placements"&&<>
 <details className="panel staff-card"><summary>Prepare an offer</summary><Editor title="Create offer draft" submit={async d=>{await request(api+"/offers",{applicationId:value(d,"applicationId"),agreementId:value(d,"agreementId")||undefined,salaryPaise:paise(value(d,"salary")),feePaise:paise(value(d,"fee")),offerExpires:value(d,"offerExpires"),plannedJoin:value(d,"plannedJoin"),guaranteeDays:Number(value(d,"guaranteeDays")),note:value(d,"note")||undefined});await refresh();}}>
 <Select name="applicationId" title="Candidate application">{applicants.map(x=><option key={x.id} value={x.id}>{x.candidate} · {x.jobTitle} · {x.reference}</option>)}</Select>
 <Select name="agreementId" title="Client agreement (optional)" required={false}>{agreementOptions.map(x=><option key={x.id} value={x.id}>{x.client} · {x.reference} · {amount(x.defaultFeePaise)} default fee</option>)}</Select>
 <Field name="salary" title="Proposed annual salary (INR)" type="number" min={0} step="0.01"/><Field name="fee" title="Placement fee (INR)" type="number" min={0} step="0.01" defaultValue={0}/>
 <Field name="offerExpires" title="Offer expiry" type="date"/><Field name="plannedJoin" title="Planned joining date" type="date"/><Field name="guaranteeDays" title="Replacement guarantee (days)" type="number" min={0} max={365} defaultValue={0}/><Notes/>
 </Editor></details>{offers.length?offers.map(x=><OfferCard key={x.id} item={x} role={role} refresh={refresh}/>):<p>No offers or placements found.</p>}</>}
 {tab==="Agreements"&&<>{role==="admin"&&<details className="panel staff-card"><summary>Draft a client agreement</summary><Editor title="Create agreement draft" submit={async d=>{await request(api+"/agreements",{client:value(d,"client"),reference:value(d,"reference"),startDate:value(d,"startDate"),renewalDate:value(d,"renewalDate"),defaultFeePaise:paise(value(d,"defaultFee")),terms:value(d,"terms")});await refresh();}}>
 <Field name="client" title="Client name"/><Field name="reference" title="Agreement reference"/><Field name="startDate" title="Start date" type="date" defaultValue={day()}/><Field name="renewalDate" title="Renewal date" type="date"/><Field name="defaultFee" title="Default placement fee (INR)" type="number" min={0} step="0.01" defaultValue={0}/><Notes name="terms" title="Agreed commercial terms" required/>
 </Editor></details>}<label className="check-field"><input type="checkbox" checked={due} onChange={e=>{setDue(e.target.checked);setPage(1);}}/>Show agreements due for renewal only</label>
 {agreements.length?agreements.map(x=><AgreementCard key={x.id} item={x} role={role} refresh={refresh}/>):<p>No agreements match this view.</p>}</>}
 {tab==="Invoices"&&role==="admin"&&<><p>These are internal fee records, not statutory tax invoices. Recording a payment here does not initiate or verify a transfer.</p>
 <details className="panel staff-card"><summary>Record a placement invoice</summary><Editor title="Create bookkeeping invoice" submit={async d=>{await request(api+"/invoices",{offerId:value(d,"offerId"),reference:value(d,"reference"),issuedDate:value(d,"issuedDate"),dueDate:value(d,"dueDate"),note:value(d,"note")||undefined});await refresh();}}>
 <Select name="offerId" title="Joined placement">{billable.map(x=><option key={x.id} value={x.id}>{x.candidate} · {x.client} · {amount(x.feePaise)}</option>)}</Select><Field name="reference" title="Invoice reference"/><Field name="issuedDate" title="Issue date" type="date" defaultValue={day()}/><Field name="dueDate" title="Due date" type="date"/><Notes/>
 </Editor></details>{invoices.length?invoices.map(x=><InvoiceCard key={x.id} item={x} refresh={refresh}/>):<p>No bookkeeping invoices found.</p>}</>}
 {count>1&&<nav className="staff-tabs" aria-label="Commercial pages">{Array.from(new Set([1,page-1,page,page+1,count])).filter(n=>n>0&&n<=count).sort((a,b)=>a-b).map(n=><button className="btn btn-outline" type="button" key={n} aria-current={n===page?"page":undefined} onClick={()=>setPage(n)}>{n}</button>)}</nav>}
 </div>;
}
