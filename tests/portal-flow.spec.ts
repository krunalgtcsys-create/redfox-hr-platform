import {expect,test} from '@playwright/test';

test('staff issues a private employer key, shares a shortlist, and sees feedback submitted from the portal',async({page,request,browser})=>{
 const lead=await request.post('/api/intake/vacancy',{data:{companyName:'Synthetic Portal Employer',role:'QA Analyst',openings:1,salaryRange:'4–6 LPA',phone:'+12025550147'}});
 expect(lead.status()).toBe(201);
 const {reference}=await lead.json();
 await page.goto('/staff');
 await page.getByLabel('Work email').fill('qa@example.test');
 await page.getByLabel('Password').fill('RedFox_QA_Only-2026!');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page.getByText('Signed in as')).toBeVisible();
 await page.goto('/portal/manage');
 const lookup=page.getByRole('form',{name:'Find portal case'});
 await lookup.getByLabel('Case reference').fill(reference);
 await lookup.getByRole('button',{name:'Find case'}).click();
 await expect(page.getByRole('heading',{name:reference})).toBeVisible();
 const publish=page.getByRole('form',{name:'Share shortlist summary'});
 await publish.getByLabel('Candidate label').fill('Candidate QA-A');
 await publish.getByLabel('Employer-facing summary').fill('Anonymized synthetic shortlist summary.');
 await publish.getByRole('button',{name:'Share with employer'}).click();
 await expect(page.getByRole('heading',{name:'Candidate QA-A'})).toBeVisible();
 await page.getByRole('button',{name:'Create one-time access key'}).click();
 const access=page.getByLabel('One-time access key');
 await expect(access).toHaveValue(/^[a-f0-9]{64}$/);
 const isolation=await browser.newContext({viewport:{width:390,height:844}});
 try{
  const external=await isolation.newPage();
  await external.goto(new URL('/portal',page.url()).href);
  await external.getByLabel('Access key',{exact:true}).fill(await access.inputValue());
  await external.getByRole('button',{name:'Open my case'}).click();
  await expect(external.getByRole('heading',{name:'QA Analyst'})).toBeVisible();
  await expect(external.getByText('Anonymized synthetic shortlist summary.')).toBeVisible();
  const feedback=external.getByRole('form',{name:'Feedback for Candidate QA-A'});
  await feedback.getByLabel('Decision').selectOption('discuss');
  await feedback.getByLabel('Feedback notes').fill('Please discuss qualifications with us.');
  await feedback.getByRole('button',{name:'Save shortlist feedback'}).click();
  await expect(external.getByText(/Feedback:.*Discuss/)).toBeVisible();
  expect(await external.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 }finally{await isolation.close();}
 await lookup.getByRole('button',{name:'Find case'}).click();
 await expect(page.getByText('Please discuss qualifications with us.',{exact:true})).toBeVisible();
});
