import { UnprocessableEntityException } from '@nestjs/common';
const fail=(message:string):never=>{throw new UnprocessableEntityException(message);};
export function csvRows(input:string):string[][]{
 const source=input.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
 const rows:string[][]=[];let row:string[]=[],field='',quoted=false,closed=false;
 const push=()=>{row.push(field);field='';closed=false;if(row.length>20)fail('Too many CSV columns.');};
 const save=()=>{push();if(row.some(x=>x.trim()))rows.push(row);row=[];if(rows.length>201)fail('Import up to 200 candidates at a time.');};
 for(let i=0;i<source.length;i++){
  const ch=source[i];
  if(quoted){if(ch==='"'){if(source[i+1]==='"'){field+='"';i++;}else {quoted=false;closed=true;}}else field+=ch;continue;}
  if(closed&&ch!==','&&ch!=='\n')fail('Invalid text after a quoted field.');
  if(ch===',')push();else if(ch==='\n')save();
  else if(ch==='"'){if(field)fail('Invalid CSV quote.');quoted=true;}else field+=ch;
 }
 if(quoted)fail('CSV contains an unclosed quote.');
 save();
 if(rows.length<2)fail('Include a header and at least one candidate.');
 return rows;
}
