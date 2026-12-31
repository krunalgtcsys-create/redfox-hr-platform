import {Heading} from '@/components/sections';
import {PortalManage} from './portal-manage';
export const metadata={title:'Portal and interview access management',robots:{index:false,follow:false}};
export default function PortalManagePage(){return <><Heading eyebrow="RECRUITMENT WORKSPACE" title="Portal access and availability">Issue case access, review shortlists, and manage candidate interview availability.</Heading><section className="container section"><PortalManage/></section></>;}
