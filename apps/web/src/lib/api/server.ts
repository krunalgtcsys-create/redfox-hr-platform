import type {Content,Job,Jobs} from "@/types/platform";
const origin=process.env.REDFOX_API_ORIGIN || process.env.REDFOX_API_URL || "http://localhost:3001";
export async function api<T>(path:string):Promise<{data:T|null;status:number}>{
 try{const r=await fetch(origin+"/api"+path,{cache:"no-store",signal:AbortSignal.timeout(3500)});return {data:r.ok?await r.json():null,status:r.status};}catch{return {data:null,status:0};}
}
export const jobs=(q="")=>api<Jobs>("/jobs"+(q?"?"+q:""));
export const job=(slug:string)=>api<Job>("/jobs/"+encodeURIComponent(slug));
export const content=()=>api<Content>("/content");
