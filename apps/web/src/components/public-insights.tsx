import Link from "next/link";
import {api} from "@/lib/api/server";
type Snapshot={published:boolean;placements:number|null;groups:{city:string;skill:string;count:number}[]};
export async function PublicInsights({showTalent=false}:{showTalent?:boolean}){
 const {data}=await api<Snapshot>("/public/insights");
 if(!data?.published)return null;
 if(showTalent&&data.groups.length)return <section className="container section"><div className="eyebrow">TALENT AVAILABILITY</div><h2>Explore screened talent</h2><p>Availability changes over time. Ask our recruiters to verify fit and readiness for your role.</p><div className="card-grid">{data.groups.map(g=><article className="panel" key={g.city+"-"+g.skill}><h3>{g.skill}</h3><p>{g.city} · {g.count} available</p></article>)}</div><Link className="text-link" href="/employers#shortlist">Request a shortlist</Link></section>;
 if(!showTalent&&data.placements!==null&&data.placements>0)return <section className="container section"><div className="eyebrow">PLACEMENT RESULTS</div><div className="panel"><h2>{new Intl.NumberFormat("en-IN").format(data.placements)} confirmed starts</h2><p>Based on joining records confirmed by the RedFox team.</p></div></section>;
 return null;
}
