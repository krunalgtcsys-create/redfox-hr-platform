import {expect,test} from '@playwright/test';

test('staff requests private consent, candidate responds, and staff records the review',async({page,browser})=>{
 const application=await page.request.post('/api/jobs/sales-executive/applications',{multipart:{
  name:'Consent browser fixture',phone:'+12025550137',city:'Ahmedabad',experience:'Three years',consent:'true',
  resume:{name:'synthetic-resume.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nSynthetic application fixture only.\n%%EOF\n')},
 }});
 expect(application.status()).toBe(201);
 const {reference}=await application.json();
 await page.goto('/staff');
 await page.getByLabel('Work email').fill('qa@example.test');
 await page.getByLabel('Password').fill('RedFox_QA_Only-2026!');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page.getByText('Signed in as')).toBeVisible();
 await page.goto('/staff/verification');
 const search=page.getByRole('form',{name:'Find an applicant'});
 await search.getByLabel('Applicant name or reference').fill(reference);
 await search.getByRole('button',{name:'Find applicant'}).click();
 const form=page.getByRole('form',{name:'Create verification case'});
 await form.locator('select[name="recordId"]').selectOption({label:reference+' · Consent browser fixture'});
 await form.getByLabel('Check type').selectOption('background');
 await form.getByLabel('Staff purpose').fill('Synthetic test to verify consent and staff reviews.');
 await form.getByRole('button',{name:'Create case'}).click();
 const consentLink=page.getByLabel('One-time candidate consent link');
 await expect(consentLink).toBeVisible();
 const href=await consentLink.inputValue();
 expect(new URL(href).hash).toMatch(/^#[a-f0-9]{64}$/);
 const candidate=await browser.newContext();
 try{
  const view=await candidate.newPage();
  await view.goto(href);
  await expect(view.getByRole('heading',{name:'Background check'})).toBeVisible();
  expect(new URL(view.url()).hash).toBe('');
  await expect(view.getByText('Consent browser fixture')).toHaveCount(0);
  await view.getByRole('button',{name:'I give permission',exact:true}).click();
  await expect(view.getByRole('status')).toHaveText('Your permission has been recorded.');
 }finally{await candidate.close();}
 await page.getByRole('button',{name:new RegExp('Review '+reference+' background check','i')}).click();
 const review=page.getByRole('form',{name:'Record human review'});
 await review.getByLabel('Review summary').fill('Synthetic human review; no candidate documents or data shared.');
 await review.getByRole('button',{name:'Save human review'}).click();
 await expect(page.getByText('Human review recorded.',{exact:true})).toBeVisible();
});
