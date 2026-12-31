import type {MetadataRoute} from "next";
export default function robots():MetadataRoute.Robots{
 const origin=process.env.REDFOX_PUBLIC_ORIGIN;
 if(!origin)return {rules:{userAgent:"*",disallow:"/"}};
 return {rules:{userAgent:"*",allow:"/",disallow:["/staff","/admin","/api/"]},...(origin?{sitemap:new URL("/sitemap.xml",origin).href}:{})};
}
