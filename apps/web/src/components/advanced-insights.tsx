"use client";
import Link from "next/link";
import {useEffect,useState,type FormEvent} from "react";
import {request} from "@/lib/api/client";
type Period="7"|"30"|"90";
type Duration={medianDays:number|null;sampleSize:number};
type Insights={days:number;sources:{source:string;applications:number;placed:number;conversion:number|null}[];timeToShortlist:Duration;timeToHire:Duration;workload:{assignee:string;active:number;overdue:number}[]};
type Settings={publish:boolean;groups:{city:string;skill:string}[]};
const number=new Intl.NumberFormat("en-IN");
const metric=(v:Duration)=>v.medianDays===null?"Not enough history":number.format(v.medianDays)+" days";
export function AdvancedInsights(){
 const [period,setPeriod]=useState<Period>("30"),[metrics,setMetrics]=useState<Insights>(),[settings,setSettings]=useState<Settings>(),[settingsError,setSettingsError]=useState(""),[reportError,setReportError]=useState(""),[saved,setSaved]=useState(false),[saving,setSaving]=useState(false);
 useEffect(()=>{let active=true;request<Settings>("/admin/insights/settings").then(s=>{if(active)setSettings(s);}).catch(()=>{});return()=>{active=false};},[]);
 useEffect(()=>{let active=true;setMetrics(undefined);setReportError("");request<Insights>("/admin/insights?days="+period).then(d=>{if(active)setMetrics(d);}).catch(e=>{if(active)setReportError(e.message);});return()=>{active=false};},[period]);
 async function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setSettingsError("");setSaved(false);setSaving(true);
  const d=new FormData(e.currentTarget);
  const groups=String(d.get("groups")??"").split("\n").map(s=>s.trim()).filter(Boolean).map(s=>{const parts=s.split("|").map(x=>x.trim());return {city:parts[0]??"",skill:parts[1]??""}});
  try{setSettings(await request<Settings>("/admin/insights/settings",{publish:d.has("publish"),groups},"PATCH"));setSaved(true);}catch(ex){setSettingsError(ex instanceof Error?ex.message:"Save failed.");}finally{setSaving(false);}
 }
 return <div className="content-stack"><Link className="text-link" href="/staff">Back to staff workspace</Link><label className="field">Reporting period<select value={period} onChange={e=>setPeriod(e.target.value as Period)}><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option></select></label>
 {reportError?<p role="alert" className="error">{reportError} <Link href="/staff">Staff sign in</Link></p>:!metrics?<p role="status">Loading recruitment insights…</p>:<>
 <div className="card-grid"><article className="panel"><h2>Time to shortlist</h2><p><strong>{metric(metrics.timeToShortlist)}</strong></p><p>{metrics.timeToShortlist.sampleSize} applications with recorded shortlist events.</p></article><article className="panel"><h2>Time to hire</h2><p><strong>{metric(metrics.timeToHire)}</strong></p><p>{metrics.timeToHire.sampleSize} applications with recorded placement events.</p></article></div>
 <section className="panel"><h2>Source conversion</h2><p>Only reviewed referral sources are attributed. Conversions reflect the current status of applications received in this period.</p>{metrics.sources.length?<ul>{metrics.sources.map(row=><li key={row.source}><strong>{row.source}</strong>: {row.applications} applications · {row.placed} placed · {row.conversion??0}% conversion</li>)}</ul>:<p>No applications in this period.</p>}</section>
 <section className="panel"><h2>Recruiter workload</h2><p>Current open queue; not limited to the reporting period.</p>{metrics.workload.length?<ul>{metrics.workload.map(row=><li key={row.assignee}><strong>{row.assignee||"Unassigned"}</strong>: {row.active} open · {row.overdue} due</li>)}</ul>:<p>No active work.</p>}</section></>}
 {settings&&<section className="panel"><h2>Public placement and talent preview</h2><p>Only reviewer-confirmed joining records and approved city/skill groups are eligible. Groups with fewer than three distinct people remain hidden.</p><form className="content-stack" onSubmit={save} key={JSON.stringify(settings)}><label className="check-field"><input type="checkbox" name="publish" defaultChecked={settings.publish}/>Publish public insights</label><label className="field">Approved groups (one city | skill per line)<textarea name="groups" rows={4} defaultValue={settings.groups.map(g=>g.city+" | "+g.skill).join("\n")} placeholder="Ahmedabad | Accounting"/></label>{settingsError&&<p role="alert" className="error">{settingsError}</p>}{saved&&<p role="status">Settings saved.</p>}<button className="btn btn-red" disabled={saving}>Save visibility settings</button></form></section>}</div>;
}
