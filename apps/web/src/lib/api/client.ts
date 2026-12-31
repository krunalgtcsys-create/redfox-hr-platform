export async function request<T>(path:string,body?:unknown,method?:string):Promise<T>{
 const json=body!==undefined&&!(body instanceof FormData);
 const res=await fetch("/api"+path,{credentials:"same-origin",method:method??(body===undefined?"GET":"POST"),headers:json?{"Content-Type":"application/json"}:undefined,body:json?JSON.stringify(body):body as FormData|undefined,cache:"no-store"});
 const value=await res.json().catch(()=>null);
 if(!res.ok){const why=value?.message;throw new Error(Array.isArray(why)?why.join(" "):typeof why==="string"?why:"Please try again.");}
 return value as T;
}
