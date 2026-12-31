"use client";
import {useEffect,useState} from "react";
import {request} from "@/lib/api/client";
type Report={days:number;from:string;to:string;totals:{applications:number;cv:number;vacancies:number;callbacks:number;placed:number;openJobs:number};stages:{status:string;count:number}[];weekly:{week:string;applications:number;vacancies:number}[]};
const titles:Record<keyof Report["totals"],string>={applications:"Applications",cv:"General CVs",vacancies:"Vacancy leads",callbacks:"Callback requests",placed:"Placements",openJobs:"Open jobs"};
const amount=(n:number)=>new Intl.NumberFormat().format(n);
export function RecruitmentReports(){
 const [days,setDays]=useState(30),[data,setData]=useState<Report|null>(null),[error,setError]=useState("");
 useEffect(()=>{let active=true;setData(null);setError("");request<Report>("/admin/reports/pipeline?days="+days).then(r=>{if(active)setData(r)}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Could not open the report.")});return()=>{active=false;};},[days]);
 return <section aria-label="Recruitment reports"><div className="section-head"><div><h2>Recruitment reports</h2><p className="muted">Track incoming work and recruitment progress without exporting contact details or CVs.</p></div><label className="field">Report period<select value={days} onChange={event=>setDays(Number(event.target.value))}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select></label></div>
 {error&&<p className="error" role="alert">{error}</p>}{!data&&!error&&<p role="status">Loading report…</p>}
 {data&&<><div className="staff-summary">{Object.entries(data.totals).map(([key,count])=><article className="panel" key={key}><strong>{amount(count)}</strong><p>{titles[key as keyof Report["totals"]]??key}</p></article>)}</div><div className="split"><section className="panel"><h3>Recruitment stages</h3><dl className="report-list">{data.stages.map(s=><div key={s.status}><dt>{s.status}</dt><dd>{amount(s.count)}</dd></div>)}</dl></section><section className="panel"><h3>Weekly activity</h3><table className="report-table"><caption className="sr-only">Applications and vacancies by week</caption><thead><tr><th scope="col">Week</th><th scope="col">Applications</th><th scope="col">Vacancies</th></tr></thead><tbody>{data.weekly.map(w=><tr key={w.week}><td>{w.week}</td><td>{amount(w.applications)}</td><td>{amount(w.vacancies)}</td></tr>)}</tbody></table></section></div><p className="staff-forms"><a className="btn btn-outline" href={"/api/admin/reports/pipeline.csv?days="+data.days}>Download pipeline CSV</a></p></>}
 </section>;
}
