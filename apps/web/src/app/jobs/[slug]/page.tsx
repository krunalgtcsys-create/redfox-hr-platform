import {isDemoJob} from "@/lib/job-visibility";
import type {Metadata} from "next";import Link from "next/link";import {notFound} from "next/navigation";import {job,content} from "@/lib/api/server";import {IntakeForm} from "@/components/intake-form";import {Heading,Empty} from "@/components/sections";import {Icon} from "@/components/icon";import {salary} from "@/components/jobs";import {whatsapp} from "@/lib/content";
export async function generateMetadata({params}:{params:Promise<{slug:string}>}):Promise<Metadata>{const {data:j}=await job((await params).slug);return {title:j?.title??"Job details",description:j?.description.slice(0,150),...(!j||j.companyName==="Demo opening"?{robots:{index:false,follow:false}}:{})}}
export default async function Page({params}:{params:Promise<{slug:string}>}){
 const slug=(await params).slug;const [{data:j,status},{data:site}]=await Promise.all([job(slug),content()]);
 if(status===404||status===410)notFound();
 if(!j)return <div className="container section"><Empty title="This opening couldn’t load">Try again or return to the jobs page.</Empty></div>;
 const chat=whatsapp(site?.whatsapp,"Hello RedFox, I’m interested in "+j.title+" (ref: "+j.slug+").");
 return <><Heading eyebrow={j.industry || "CURRENT OPENING"} title={j.title}>{j.city} · {j.workMode}{j.experience?" · "+j.experience:""}</Heading><div className="container section split"><article className="content-stack"><Link className="text-link" href="/jobs">Back to all jobs <Icon name="arrow" size={16}/></Link><h2>About this role</h2><p className="pre-line">{j.description}</p><dl className="detail-list"><dt>Location</dt><dd>{j.city}</dd><dt>Work mode</dt><dd>{j.workMode}</dd><dt>Compensation</dt><dd>{salary(j)}</dd></dl>{chat&&<a className="btn btn-outline" href={chat} target="_blank" rel="noopener noreferrer">Apply via WhatsApp <Icon name="diagonal" size={16}/></a>}</article><IntakeForm kind="apply" slug={slug} id="apply"/></div></>;
}
