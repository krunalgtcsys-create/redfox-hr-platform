import type {Metadata} from "next";
import {AdvancedInsights} from "@/components/advanced-insights";
import {Heading} from "@/components/sections";
export const metadata:Metadata={title:"Recruitment insights",robots:{index:false,follow:false}};
export default function Page(){return <><Heading eyebrow="STAFF WORKSPACE" title="Recruitment insights">Understand conversion, hiring speed and active workload.</Heading><div className="container section"><AdvancedInsights/></div></>;}
