import { UnprocessableEntityException } from '@nestjs/common';
import { z } from 'zod';
import { parse,str } from '../common/validation';
import { Store } from '../storage/database';
export type Question={id:string;prompt:string;required:boolean};
export const questionsForm=z.strictObject({questions:z.array(z.strictObject({id:z.uuid().optional(),prompt:str(8,250),required:z.boolean()})).max(8)});
export const screeningSettings=(store:Store,job:string):Question[]=>{
 const row=store.db.prepare('SELECT questions FROM talent_screening_jobs WHERE job_id=?').get(job);
 return row?JSON.parse(String(row.questions)) as Question[]:[];
};
export function parseAnswers(store:Store,job:string,raw:unknown){
 let input:unknown={};
 if(raw!==undefined){
  if(typeof raw!=='string'||raw.length>5000)throw new UnprocessableEntityException('Invalid screening answers.');
  try{input=JSON.parse(raw);}catch{throw new UnprocessableEntityException('Invalid screening answers.');}
 }
 const questions=screeningSettings(store,job),byId=new Map(questions.map(x=>[x.id,x]));
 const values=parse(z.record(z.uuid(),str(0,500)).refine(x=>Object.keys(x).length<=8),input);
 for(const key of Object.keys(values))if(!byId.has(key))throw new UnprocessableEntityException('The job questions changed. Refresh before applying.');
 return questions.flatMap(x=>{
  const answer=values[x.id]??'';
  if(x.required&&!answer)throw new UnprocessableEntityException('Answer all required screening questions.');
  return answer?[{questionId:x.id,prompt:x.prompt,answer}]:[];
 });
}
