import type { Metadata } from "next";
import Link from "next/link";
import { IntegrationsPanel } from "./integrations-panel";

export const metadata:Metadata={title:"Staff Integrations",robots:{index:false,follow:false}};
export default function IntegrationsPage(){
 return <section className="container section"><Link href="/staff" className="text-link">Back to staff dashboard</Link>
  <h1>Integrations &amp; distribution</h1><p>Manage approved feeds, review sources, and check the private Sheets mirror.</p>
  <IntegrationsPanel/>
 </section>;
}
