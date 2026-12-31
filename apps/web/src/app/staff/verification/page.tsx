import type {Metadata} from 'next';
import Link from 'next/link';
import {VerificationWorkspace} from './workspace';
export const metadata:Metadata={title:'Assessments and checks',robots:{index:false,follow:false}};
export default function Page(){
 return <div className="container section">
  <Link href="/staff" className="text-link">Back to staff workspace</Link>
  <h1>Assessments and checks</h1>
  <p className="muted">Review resumes, record assessments and request candidate permission before a background check. Nothing here changes the hiring stage automatically.</p>
  <VerificationWorkspace/>
 </div>;
}
