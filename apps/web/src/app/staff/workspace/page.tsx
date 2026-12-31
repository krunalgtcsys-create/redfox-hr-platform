import type {Metadata} from "next";
import Link from "next/link";
import {Heading} from "@/components/sections";
export const metadata:Metadata={title:"Recruitment tools",robots:{index:false,follow:false}};
const tools=[
 ["Portal access and shortlists","Issue secure access and share case progress with employers and candidates.","/portal/manage"],
 ["Talent CRM and scorecards","Review talent pools, candidate imports, skills and screening feedback.","/staff/talent"],
 ["Offers, placements and billing","Review client agreements, offer decisions, placements and invoices.","/staff/commercial"],
 ["Recruitment insights","Analyze conversion, recruiting time and workload; review public metric visibility.","/staff/insights"],
 ["Integrations and referrals","Manage job feeds, referral attribution and approved metadata exports.","/staff/integrations"],
 ["Assessments and verification","Review candidate consent, assessments and verification cases.","/staff/verification"],
] as const;
export default function Page(){return <><Heading eyebrow="STAFF WORKSPACE" title="Recruitment tools">Go straight to the area you need. Access is checked against your staff role.</Heading><div className="container section"><Link className="text-link" href="/staff">Back to staff dashboard</Link><div className="card-grid">{tools.map(([title,sub,href])=><article className="panel" key={href}><h2><Link href={href}>{title}</Link></h2><p>{sub}</p></article>)}</div></div></>;}
