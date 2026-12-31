import {ServiceUnavailableException} from '@nestjs/common';
type Config={calendarId:string;clientId:string;clientSecret:string;refreshToken:string};
type CalendarEvent={id:string;date:string;minutes:number;cancelled:boolean};
const URL_BASE='https://www.googleapis.com/calendar/v3/calendars/';
const TOKEN='https://oauth2.googleapis.com/token';
export function googleCalendarConfig(env:NodeJS.ProcessEnv=process.env):Config|undefined{
 const {REDFOX_GOOGLE_CALENDAR_ENABLED:enabled,REDFOX_GOOGLE_CALENDAR_ID:calendarId,REDFOX_GOOGLE_CLIENT_ID:clientId,REDFOX_GOOGLE_CLIENT_SECRET:clientSecret,REDFOX_GOOGLE_REFRESH_TOKEN:refreshToken}=env;
 return enabled==='1'&&calendarId&&clientId&&clientSecret&&refreshToken?{calendarId,clientId,clientSecret,refreshToken}:undefined;
}
export async function syncGoogleCalendar(config:Config,event:CalendarEvent,fetcher:typeof fetch=fetch){
 const fail=()=>new ServiceUnavailableException('Google Calendar did not accept the change. Verify calendar access and try again.');
 try{
  const oauth=await fetcher(TOKEN,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},redirect:'error',signal:AbortSignal.timeout(8000),body:new URLSearchParams({client_id:config.clientId,client_secret:config.clientSecret,refresh_token:config.refreshToken,grant_type:'refresh_token'})});
  if(!oauth.ok)throw fail();
  const data=await oauth.json() as {access_token?:unknown};
  if(typeof data.access_token!=='string'||!data.access_token||/[\r\n]/.test(data.access_token))throw fail();
  if(!/^[a-f0-9-]{36}$/.test(event.id))throw fail();
  const token=data.access_token,id=event.id.replace(/-/g,''),collection=URL_BASE+encodeURIComponent(config.calendarId)+'/events',url=collection+'/'+id+'?sendUpdates=none';
  const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
  async function call(target:string,method:string,body?:unknown){return fetcher(target,{method,headers,redirect:'error',signal:AbortSignal.timeout(8000),...(body?{body:JSON.stringify(body)}:{})});}
  if(event.cancelled){
   const response=await call(url,'DELETE');
   if(!response.ok&&response.status!==404&&response.status!==410)throw fail();
   return {status:'removed' as const};
  }
  // Use the stable UUID-derived event ID to avoid duplicates following a retry.
  // Deliberately omit candidate name, contact details, notes, meeting location and attendees.
  const start=new Date(event.date),end=new Date(+start+event.minutes*60_000);
  const body={id,summary:'RedFox interview',visibility:'private',start:{dateTime:start.toISOString()},end:{dateTime:end.toISOString()},reminders:{useDefault:false,overrides:[{method:'popup',minutes:60}]}};
  let response=await call(url,'PUT',body);
  if(response.status===404||response.status===410){
   response=await call(collection+'?sendUpdates=none','POST',body);
   if(response.status===409)response=await call(url,'PUT',body);
  }
  if(!response.ok)throw fail();
  return {status:'synced' as const};
 }catch{throw fail();}
}
