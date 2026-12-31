import Link from "next/link";
import type { Metadata } from "next";
import { CommercialWorkspace } from "./workspace";
export const metadata:Metadata={title:"Offers and commercial operations",robots:{index:false,follow:false}};
export default function CommercialPage(){
 return <section className="container section"><Link className="text-link" href="/staff">← Staff workspace</Link><div className="section-head"><div><p className="eyebrow">REDFOX STAFF</p><h1>Offers and commercial operations</h1><p>Track offer decisions, placements, agreements and bookkeeping invoices without sending documents or moving money.</p></div></div><CommercialWorkspace/></section>;
}
