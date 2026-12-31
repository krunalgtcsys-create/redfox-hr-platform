import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildMessages,sendDelivery} from '../dist/notifications/notifications.service.js';

const event={reference:'RF-EXAMPLE',kind:'application',email:'candidate@example.test'};
test('notification destinations are validated; applicant acknowledgement requires explicit configuration',()=>{
 assert.deepEqual(buildMessages(event),[]);
 assert.deepEqual(buildMessages(event,'invalid\nrecipient',false),[]);
 assert.deepEqual(buildMessages(event,'team@example.test',true),[
  {channel:'team',recipient:'team@example.test'}, {channel:'confirmation',recipient:'candidate@example.test'},
 ]);
 assert.equal(buildMessages({...event,kind:'alert'},undefined,true).length,0);
});
test('provider uses idempotency and never sends a CV or phone',async()=>{
 const config={apiKey:'synthetic-key',from:'RedFox <alerts@example.test>',idempotencyKey:'redfox/email/RF-EXAMPLE/team'};
 const message={...event,recipient:'team@example.test',channel:'team',phone:'+919000000001',resume:'PRIVATE_SAMPLE'};
 const outcome=await sendDelivery(message,config,async(url,request)=>{
  assert.equal(url,'https://api.resend.com/emails');
  assert.equal(request.headers['Idempotency-Key'],config.idempotencyKey);
  assert.match(request.body,/RF-EXAMPLE/);
  assert.doesNotMatch(request.body,/PRIVATE_SAMPLE|9000000001|candidate@example/);
  return Response.json({id:'provider-example'});
 });
 assert.deepEqual(outcome,{state:'accepted',id:'provider-example'});
 for(const [status,state] of [[429,'retry'],[503,'retry'],[422,'failed']]){
  assert.deepEqual(await sendDelivery(message,config,async()=>new Response(null,{status})),{state});
 }
});
