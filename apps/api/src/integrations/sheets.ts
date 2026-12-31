import { createSign } from 'node:crypto';
import { Store } from '../storage/database';

export const managedTabs = [
 { id: 172511121, title: 'RedFox Employer Leads' },
 { id: 172511122, title: 'RedFox Candidates' },
] as const;
const header = ['reference','record_type','status','received_at','updated_at'] as const;
const spreadsheetScope = 'https://www.googleapis.com/auth/spreadsheets';
const credentialsUrl = 'https://oauth2.googleapis.com/token';
export type SheetsConfig = {id:string; email:string; key:string};
export function sheetsConfig(env: NodeJS.ProcessEnv = process.env): SheetsConfig | undefined {
 const id = env.REDFOX_SHEETS_ID?.trim(), email = env.REDFOX_SHEETS_SERVICE_EMAIL?.trim(),
       key = env.REDFOX_SHEETS_PRIVATE_KEY?.replace(/\\n/g,'\n').trim();
 if(env.REDFOX_ENABLE_SHEETS !== '1' || !id || !/^[a-zA-Z0-9_-]{15,120}$/.test(id) ||
  !email || !/^[^\s@]+@[^\s@]+$/.test(email) || !key || !key.startsWith('-----BEGIN PRIVATE KEY-----'))return;
 return {id,email,key};
}
export class SheetsError extends Error {
 constructor(public readonly code:string, public readonly retryable=false) {super(code);}
}
export function snapshots(store:Store) {
 return managedTabs.map(({id,title},i)=>{
  const data = store.db.prepare(`SELECT reference,kind,status,created_at,updated_at FROM records
   WHERE kind IN (${i===0 ? "'vacancy','callback'" : "'application','cv'"}) ORDER BY created_at,id LIMIT 5001`).all();
  if(data.length>5000) throw new SheetsError('snapshot-limit-exceeded');
  return {id,title,rows:[Array.from(header),...data.map(r=>[r.reference,r.kind,r.status,r.created_at,r.updated_at].map(String))]};
 });
}
type RemoteTab = {sheetId:number; title:string; gridProperties?:{rowCount?:number;columnCount?:number}};
type Transport = typeof fetch;
export class SheetsAdapter {
 private access?:{token:string;expires:number};
 constructor(private readonly config:SheetsConfig, private readonly send:Transport=fetch) {}
 private async token(){
  if(this.access&&Date.now()<this.access.expires)return this.access.token;
  const now=Math.floor(Date.now()/1000);
  const payload=Buffer.from(JSON.stringify({iss:this.config.email,scope:spreadsheetScope,aud:credentialsUrl,iat:now,exp:now+3600})).toString('base64url');
  const head=Buffer.from(JSON.stringify({alg:'RS256',typ:'JWT'})).toString('base64url');
  let assertion:string;
  try{
   const prefix=head+'.'+payload;
   assertion=prefix+'.'+createSign('RSA-SHA256').update(prefix).sign(this.config.key).toString('base64url');
  }catch{throw new SheetsError('invalid-service-key');}
  const response=await this.safeFetch(credentialsUrl,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
   body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})});
  const result=await response.json() as {access_token?:unknown;expires_in?:unknown};
  if(typeof result.access_token!=='string'||!result.access_token||typeof result.expires_in!=='number')throw new SheetsError('invalid-token-response');
  this.access={token:result.access_token,expires:Date.now()+Math.max(0,result.expires_in-45)*1000};
  return result.access_token;
 }
 private async safeFetch(url:string,input:RequestInit){
  let response:Response;
  try{response=await this.send(url,{...input,redirect:'error',signal:AbortSignal.timeout(8000)});}
  catch{throw new SheetsError('provider-unreachable',true);}
  if(!response.ok)throw new SheetsError('provider-http-'+response.status,response.status===429||response.status===408||response.status>=500);
  return response;
 }
 private request(path:string, token:string, body?:unknown){
  const root='https://sheets.googleapis.com/v4/spreadsheets/'+this.config.id;
  return this.safeFetch(root+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},
   body:body?JSON.stringify(body):undefined});
 }
 async reconcile(snapshot:ReturnType<typeof snapshots>){
  const token=await this.token();
  const raw=await (await this.request('?fields=sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))',token)).json() as {sheets?:{properties:RemoteTab}[]};
  const remote=(raw.sheets??[]).map(x=>x.properties);
  const requests:unknown[]=[];
  for(const tab of snapshot){
   const idMatch=remote.find(r=>r.sheetId===tab.id), nameMatch=remote.find(r=>r.title===tab.title);
   if((idMatch&&idMatch.title!==tab.title)||(nameMatch&&nameMatch.sheetId!==tab.id))throw new SheetsError('managed-tab-conflict');
   const rowCount=Math.max(1000,tab.rows.length,idMatch?.gridProperties?.rowCount??0);
   const columnCount=Math.max(header.length,idMatch?.gridProperties?.columnCount??0);
   if(!idMatch)requests.push({addSheet:{properties:{sheetId:tab.id,title:tab.title,gridProperties:{rowCount,columnCount,frozenRowCount:1}}}});
   else if(rowCount!==idMatch.gridProperties?.rowCount||columnCount!==idMatch.gridProperties?.columnCount)
    requests.push({updateSheetProperties:{properties:{sheetId:tab.id,gridProperties:{rowCount,columnCount}},fields:'gridProperties(rowCount,columnCount)'}});
   requests.push({updateCells:{range:{sheetId:tab.id,startRowIndex:0,endRowIndex:rowCount,startColumnIndex:0,endColumnIndex:header.length},
    rows:tab.rows.map(row=>({values:row.map(stringValue=>({userEnteredValue:{stringValue}}))})),fields:'userEnteredValue'}});
  }
  await this.request(':batchUpdate',token,{requests,includeSpreadsheetInResponse:false});
  return snapshot.map(t=>({tab:t.title,items:t.rows.length-1}));
 }
}
