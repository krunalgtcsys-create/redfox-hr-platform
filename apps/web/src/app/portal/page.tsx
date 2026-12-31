import {Heading} from '@/components/sections';
import {PortalAccess} from './portal-access';
export const metadata={title:'Private client and candidate portal',robots:{index:false,follow:false}};
export default function PortalPage(){return <><Heading eyebrow="PRIVATE ACCESS" title="RedFox portal">Check a vacancy or application using the access key provided by your RedFox recruiter.</Heading><section className="container section"><PortalAccess/></section></>;}
