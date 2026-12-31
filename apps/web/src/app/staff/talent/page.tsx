import Link from "next/link";
import { TalentWorkspace } from "@/components/talent-workspace";

export const metadata={title:"Talent & screening",robots:{index:false,follow:false}};
export default function Page(){
 return <section className="container section">
  <Link className="text-link" href="/staff">Back to staff workspace</Link>
  <h1>Talent &amp; screening</h1>
  <p>Organize candidate profiles and record transparent, human reviews.</p>
  <TalentWorkspace/>
 </section>;
}
