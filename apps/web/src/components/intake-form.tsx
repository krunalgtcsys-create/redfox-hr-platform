"use client";
import {useState,useEffect,type FormEvent} from "react";import {request} from "@/lib/api/client";import {Icon} from "./icon";
type Question={id:string;prompt:string;required:boolean};
type Kind="vacancy"|"callback"|"shortlist"|"cv"|"apply"|"alerts"|"contact";
const configs:Record<Kind,{title:string;hint:string;cta:string}>={vacancy:{title:"Post a vacancy",hint:"Tell us what you’re hiring for. A recruiter will review the brief before any job is published.",cta:"Submit vacancy"},callback:{title:"Request a callback",hint:"Leave a number and a short note so the right person can get back to you.",cta:"Request callback"},shortlist:{title:"Request a shortlist",hint:"Tell us the role and the skills you’re looking for. RedFox won’t share candidate details without review.",cta:"Request shortlist"},cv:{title:"Drop your CV",hint:"Send us your experience so we can consider you for suitable openings. No account needed.",cta:"Submit CV"},apply:{title:"Apply for this role",hint:"Your application will be linked to this opening. No account needed.",cta:"Send application"},alerts:{title:"Get job alerts",hint:"Opt in to receive updates about openings when RedFox job alerts are available.",cta:"Register interest"},contact:{title:"Send an enquiry",hint:"Send a note to the RedFox team.",cta:"Send enquiry"}};
function Input({name,label,type="text",required=true,maxLength=120,min,max}:{name:string;label:string;type?:string;required?:boolean;maxLength?:number;min?:number;max?:number}){return <label className="field">{label}{!required&&<small>Optional</small>}<input name={name} type={type} required={required} maxLength={maxLength} min={min} max={max} autoComplete={name==="name"?"name":name==="email"?"email":name==="phone"?"tel":name==="companyName"?"organization":undefined}/></label>}
export function IntakeForm({kind,slug,id}:{kind:Kind;slug?:string;id?:string}){
 const {title,hint,cta}=configs[kind];const [busy,setBusy]=useState(false),[error,setError]=useState(""),[reference,setReference]=useState("");
 const isCandidate=kind==="cv"||kind==="apply";
 const [screen,setScreen]=useState<{questions:Question[]}|null>(null),[questionError,setQuestionError]=useState(false),[questionRetry,retryQuestions]=useState(0);
 useEffect(()=>{
  if(kind!=="apply"||!slug)return;
  let active=true;setScreen(null);setQuestionError(false);
  request<{questions:Question[]}>("/jobs/"+encodeURIComponent(slug)+"/questions").then(q=>{if(active)setScreen(q);},()=>{if(active)setQuestionError(true);});
  return ()=>{active=false;};
 },[kind,slug,questionRetry]);
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();if(busy)return;setBusy(true);setError("");
  const form=e.currentTarget,d=new FormData(form);
  const json=Object.fromEntries([...d].filter(([,v])=>typeof v==="string"&&v.trim()!==""));
  let path="/intake/"+kind;let payload:unknown=json;
  if(kind==="vacancy")payload={...json,openings:Number(json.openings)};
  if(kind==="alerts")payload={phone:json.phone,consent:d.has("consent")};
  if(kind==="shortlist"||kind==="contact"){path="/intake/callback";payload={...json,reason:(kind==="shortlist"?"Shortlist request: ":"General enquiry: ")+String(json.reason??"")};}
  if(kind==="apply"&&!screen){setError("Wait until the screening questions are available.");setBusy(false);return;}
  if(isCandidate){const file=d.get("resume");if(!(file instanceof File)||!file.size||file.size>5*1024*1024){setError("Choose a PDF, JPEG or PNG file no larger than 5 MB.");setBusy(false);return;}if(!d.get("email"))d.delete("email");
   if(screen?.questions.length){const values=Object.fromEntries(screen.questions.map(q=>{const key="screening-"+q.id,value=String(d.get(key)??"");d.delete(key);return [q.id,value];}));d.set("screeningAnswers",JSON.stringify(values));}
   path=slug?"/jobs/"+encodeURIComponent(slug)+"/applications":"/intake/cv";payload=d;}
  try{const result=await request<{reference:string}>(path,payload);if(!result.reference)throw new Error("We could not confirm that your submission was saved.");setReference(result.reference);form.reset();}catch(ex){setError(ex instanceof Error?ex.message:"Unable to submit. Please try again.");}finally{setBusy(false);}
 }
 return <section className="panel form-panel" id={id}><div className="eyebrow">{kind==="vacancy"||kind==="shortlist"?"FOR EMPLOYERS":isCandidate||kind==="alerts"?"FOR CANDIDATES":"CONTACT REDFOX"}</div><h2>{title}</h2><p>{hint}</p>{reference?<div className="success" role="status"><Icon name="check"/><div><strong>Thank you. We received your request.</strong><p>Reference: {reference}</p><button className="text-link" onClick={()=>setReference("")} type="button">Send another request</button></div></div>:<form onSubmit={submit} aria-label={title}><fieldset disabled={busy} className="fields"><legend className="sr-only">{title}</legend>{kind==="vacancy"?<><Input name="companyName" label="Company name"/><Input name="role" label="Job role"/><Input name="openings" label="Number of openings" type="number" min={1} max={1000}/><Input name="salaryRange" label="Salary range" maxLength={80}/></>:kind!=="alerts"&&<Input name="name" label="Full name" maxLength={100}/>}<Input name="phone" label={kind==="vacancy"?"WhatsApp number (with country code)":"Mobile number (with country code)"} type="tel" maxLength={24}/>{kind!=="alerts"&&<Input name="email" label="Email" type="email" required={false} maxLength={254}/>}
 {isCandidate&&<><Input name="city" label="Current city" maxLength={80}/><label className="field">Experience<input name="experience" placeholder="e.g. 3 years in sales" required maxLength={80}/></label><label className="field span-full">Resume<input type="file" name="resume" accept=".pdf,.jpg,.jpeg,.png" required aria-describedby="upload-help"/><small id="upload-help">PDF, JPEG or PNG, up to 5 MB.</small></label></>}
 {["callback","contact","shortlist"].includes(kind)&&<><label className="field span-full">{kind==="shortlist"?"What are you hiring for?":"How can we help?"}<textarea name="reason" rows={4} required maxLength={kind==="callback"?320:298}/></label>{kind!=="contact"&&<Input name="preferredTime" label="Preferred callback time" required={false} maxLength={80}/>}</>}
 {kind==="apply"&&!screen&&!questionError&&<p role="status" className="muted span-full">Checking for screening questions…</p>}
 {questionError&&<p role="alert" className="error span-full">Screening questions could not load. <button type="button" className="text-link" onClick={()=>retryQuestions(x=>x+1)}>Try again</button></p>}
 {screen?.questions.map(q=><label key={q.id} className="field span-full">{q.prompt}{!q.required&&<small>Optional</small>}<textarea name={"screening-"+q.id} required={q.required} maxLength={500} rows={3}/></label>)}
 {(isCandidate||kind==="alerts")&&<label className="check-field span-full"><input name="consent" value="true" type="checkbox" required/><span>{kind==="alerts"?"I agree to receive job alerts on WhatsApp and understand that I can opt out.":"I agree to RedFox using these details and my CV to review suitable recruitment opportunities."} <a href="/privacy">Privacy information</a></span></label>}
 </fieldset>{error&&<p role="alert" className="error">{error}</p>}<button className="btn btn-red" disabled={busy||(kind==="apply"&&!screen)} type="submit">{busy?"Submitting…":cta}<Icon name="arrow" size={17}/></button></form>}</section>;
}
