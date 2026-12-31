import type {Metadata} from "next";
import type {ReactNode} from "react";
import {Header,Footer} from "@/components/site-chrome";
import {content} from "@/lib/api/server";
import "@/styles/globals.css";
export const metadata:Metadata={title:{default:"RedFox HR Consultancies | Recruitment made clearer",template:"%s | RedFox HR Consultancies"},description:"Find current opportunities or tell RedFox HR what your team needs. Recruitment and staffing enquiries in one place."};
export default async function Layout({children}:{children:ReactNode}){const {data}=await content();return <html lang="en"><body><Header/><main id="main-content">{children}</main><Footer instagram={data?.instagram}/></body></html>}
