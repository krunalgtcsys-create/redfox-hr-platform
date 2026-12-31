import type {NextRequest} from "next/server";
export const runtime="nodejs";
const max=6*1024*1024;
type Context={params:Promise<{path:string[]}>};
async function relay(req:NextRequest,{params}:Context){
 const {path}=await params;
 if(!path.length||path.some(s=>!s||s==="."||s===".."||/[\\/]/.test(s)))return Response.json({message:"Unknown API route."},{status:404});
 const origin=process.env.REDFOX_API_ORIGIN||process.env.REDFOX_API_URL||"http://localhost:3001";
 const endpoint=new URL("/api/"+path.map(encodeURIComponent).join("/"),origin);endpoint.search=req.nextUrl.search;
 const headers=new Headers();for(const key of ["content-type","origin","cookie","accept","sec-fetch-site"]){const value=req.headers.get(key);if(value)headers.set(key,value);}
 try{
  let body:ArrayBuffer|undefined;
  if(req.method!=="GET"&&req.method!=="HEAD"){
   if(Number(req.headers.get("content-length")??0)>max)return Response.json({message:"Upload is too large."},{status:413});
   const reader=req.body?.getReader();const parts:Uint8Array[]=[];let size=0;
   if(reader)try{for(;;){const result=await reader.read();if(result.done)break;size+=result.value.byteLength;if(size>max){await reader.cancel();return Response.json({message:"Upload is too large."},{status:413});}parts.push(result.value);}}finally{reader.releaseLock();}
   const data=new Uint8Array(size);let offset=0;for(const part of parts){data.set(part,offset);offset+=part.byteLength;}if(size)body=data.buffer;
  }
  const r=await fetch(endpoint,{method:req.method,headers,body,redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(15000)});
  const responseHeaders=new Headers({"cache-control":"no-store","x-content-type-options":"nosniff"});
  for(const key of ["content-type","content-disposition"]){const value=r.headers.get(key);if(value)responseHeaders.set(key,value);}
  for(const cookie of r.headers.getSetCookie())responseHeaders.append("set-cookie",cookie);
  return new Response(r.body,{headers:responseHeaders,status:r.status});
 }catch{return Response.json({message:"The service is temporarily unavailable. Please try again."},{status:503});}
}
export {relay as GET,relay as POST,relay as PATCH};
