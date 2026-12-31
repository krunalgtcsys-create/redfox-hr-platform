import Link from "next/link";
import {PublicInsights} from "@/components/public-insights";
import {content,jobs} from "@/lib/api/server";
import {HeroArt} from "@/components/hero-art";
import {Icon} from "@/components/icon";
import {JobCard} from "@/components/jobs";
import {Action} from "@/components/sections";
import {editorialTitle,safeSocial,sectors} from "@/lib/content";
export default async function Home(){
 const [{data:list},{data:site}]=await Promise.all([jobs("pageSize=3"),content()]);
 const instagram=safeSocial(site?.instagram);
 return <><section className="hero"><div className="container hero-grid"><div className="hero-copy"><div className="eyebrow"><i/> HUMAN-FIRST RECRUITMENT</div><h1>Find the right<br/>people. <em>Go further.</em></h1><p>Hiring for your team or looking for your next role? RedFox offers a clear way to start.</p><div className="button-row"><Action href="/employers">Hire talent</Action><Action href="/jobs" secondary>Explore jobs</Action></div></div><HeroArt/></div></section>
 <div className="container dual"><Link href="/employers" className="path-card"><span className="path-icon"><Icon name="case"/></span><div><strong>For employers</strong><p>Share a vacancy or request a shortlist.</p></div><Icon name="diagonal"/></Link><Link href="/candidates" className="path-card"><span className="path-icon"><Icon name="people"/></span><div><strong>For candidates</strong><p>Find a live role or send us your CV.</p></div><Icon name="diagonal"/></Link></div>
 <section className="container section"><div className="section-head"><div><div className="eyebrow">THE JOB BOARD</div><h2>Open opportunities</h2></div><Link className="text-link" href="/jobs">View all jobs <Icon name="arrow"/></Link></div>{list?.items.length?<div className="card-grid">{list.items.slice(0,3).map(j=><JobCard job={j} key={j.id} contact={site?.whatsapp}/>)}</div>:<p className="muted">{list?"No roles are open right now. You can still submit your CV.":"Live openings couldn’t load. Try the job board again shortly."} <Link className="text-link" href="/candidates#cv">Drop your CV</Link></p>}</section>
 <section className="tinted"><div className="container section"><div className="section-head"><div><div className="eyebrow">INDUSTRIES</div><h2>Find expertise in your sector</h2></div><Link className="text-link" href="/industries">Explore industries <Icon name="arrow"/></Link></div><div className="sector-grid">{(site?.industries?.length?site.industries:sectors).slice(0,6).map((s,i)=><Link className="sector-pill" href="/industries" key={i}><span>{editorialTitle(s)}</span><Icon name="diagonal" size={16}/></Link>)}</div></div></section>
 {(!!site?.highlights?.length||!!site?.socialPosts?.length)&&<section className="container section"><div className="eyebrow">REDFOX UPDATES</div><h2>What’s new</h2><div className="card-grid">{(site?.highlights??[]).map((h,i)=><article className="panel" key={i}><h3>{editorialTitle(h)}</h3>{typeof h!=="string"&&<p>{h.description}</p>}</article>)}{(site?.socialPosts??[]).filter(item=>safeSocial(item.url)).map(item=><article className="panel" key={item.url}><h3>{item.title}</h3><a className="text-link" href={safeSocial(item.url)} target="_blank" rel="noopener noreferrer">View on Instagram <Icon name="diagonal" size={16}/></a></article>)}</div>{instagram&&<a className="text-link" href={instagram}>Follow RedFox on Instagram <Icon name="diagonal" size={16}/></a>}</section>}
 <PublicInsights/>
 <section className="container section"><div className="dark-cta"><div><div className="eyebrow">LET’S TALK</div><h2>What are you hiring for?</h2><p>Send a short brief and give our team the information they need to follow up.</p></div><Action href="/employers#vacancy">Post a vacancy</Action></div></section></>;
}
