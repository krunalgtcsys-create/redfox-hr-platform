import type {Metadata} from 'next';
import {CandidateConsent} from './prompt';
export const metadata:Metadata={title:'Recruitment verification consent',robots:{index:false,follow:false},referrer:'no-referrer'};
export default function Page(){return <div className="container section"><CandidateConsent/></div>;}
