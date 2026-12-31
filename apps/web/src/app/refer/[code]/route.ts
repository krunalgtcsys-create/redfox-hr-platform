import type { NextRequest } from "next/server";

export async function GET(_request:NextRequest,{params}:{params:Promise<{code:string}>}) {
 const {code}=await params;
 const headers=new Headers({Location:"/jobs","Cache-Control":"no-store","X-Robots-Tag":"noindex"});
 if(/^[a-z0-9][a-z0-9-]{1,39}$/.test(code)){
  const api=process.env.REDFOX_API_ORIGIN||process.env.REDFOX_API_URL||"http://localhost:3001";
  try{
   const result=await fetch(new URL("/api/referrals/"+encodeURIComponent(code),api),{
    cache:"no-store",redirect:"error",signal:AbortSignal.timeout(2500)
   });
   if(result.ok){
    const secure=process.env.REDFOX_PUBLIC_ORIGIN?.startsWith("https://")?"; Secure":"";
    headers.set("Set-Cookie","redfox_referral="+code+"; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800"+secure);
   }
  }catch{}
 }
 return new Response(null,{status:303,headers});
}
