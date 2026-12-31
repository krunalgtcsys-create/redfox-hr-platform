import type {MetadataRoute} from "next";import {jobs} from "@/lib/api/server";import {isDemoJob} from "@/lib/job-visibility";
export default async function sitemap():Promise<MetadataRoute.Sitemap>{
 const origin=process.env.REDFOX_PUBLIC_ORIGIN;
 if(!origin)return [];
 const {data}=await jobs("pageSize=100");const entries=["","/employers","/jobs","/candidates","/industries","/about","/contact","/privacy","/terms"].map(path=>({url:new URL(path||"/",origin).href}));
 for(const job of data?.items??[]){if(job.companyName!=="Demo opening"&&!isDemoJob(job))entries.push({url:new URL("/jobs/"+encodeURIComponent(job.slug),origin).href});}
 return entries;
}
