import {Heading} from "@/components/sections";import {StaffConsole} from "@/components/staff-console";
export const metadata={title:"Staff workspace",robots:{index:false,follow:false}};
export default function Page(){return <><Heading eyebrow="REDFOX STAFF" title="Recruitment workspace">Manage employer enquiries, applications and published jobs.</Heading><section className="container section"><StaffConsole/></section></>}
