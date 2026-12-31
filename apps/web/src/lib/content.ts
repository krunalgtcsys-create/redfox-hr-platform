import type {Editorial} from "@/types/platform";
export const brand="RedFox HR Consultancies";
export const sectors=[
 {title:"Technology",label:"IT",description:"Engineering, product, data and technology operations."},
 {title:"Sales & Marketing",label:"Commercial",description:"Business development, customer growth and brand teams."},
 {title:"Manufacturing",label:"Industrial",description:"Production, quality, maintenance and plant operations."},
 {title:"Banking & Finance",label:"Financial services",description:"Finance, risk, operations and relationship teams."},
 {title:"Hospitality",label:"Guest experience",description:"Service, property operations and guest-facing teams."},
 {title:"Administration",label:"Business support",description:"Office administration, coordination and shared services."}
];
export const editorialTitle=(x:Editorial)=>typeof x==="string"?x:x.title??x.name??x.label??"";
export function whatsapp(value:string|undefined,message:string){
 const raw=(value??"").trim(); const m=raw.match(/^(?:https:\/\/wa\.me\/)?\+?([\d\s()-]{7,20})\/?$/); if(!m)return "";
 const number=m[1].replace(/\D/g,"");return /^\d{7,15}$/.test(number)?"https://wa.me/"+number+"?text="+encodeURIComponent(message):"";
}
export function safeSocial(value?:string){
 if(!value)return "";
 try{const u=new URL(value);return u.protocol==="https:"&&["instagram.com","www.instagram.com"].includes(u.hostname)?u.href:"";}catch{return "";}
}
