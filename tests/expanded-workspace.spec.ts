import {test,expect} from "@playwright/test";

test("staff workspace links every expanded feature area; private data requires sign-in",async({page,request})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto("/staff/workspace");
 await expect(page.getByRole("heading",{name:"Recruitment tools"})).toBeVisible();
 for(const label of ["Portal access and shortlists","Talent CRM and scorecards","Offers, placements and billing","Recruitment insights","Integrations and referrals","Assessments and verification"]){
  const link=page.getByRole("link",{name:label,exact:true});await expect(link).toBeVisible();
  const target=await link.getAttribute("href");expect((await request.get(target!)).ok()).toBeTruthy();
 }
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
 expect((await request.get("/api/admin/insights")).status()).toBe(401);
 expect((await request.get("/api/public/insights")).ok()).toBeTruthy();
});

test("authorized staff can open advanced analytics and manage publish visibility",async({page})=>{
 await page.goto("/staff");
 await page.getByLabel("Work email").fill("qa@example.test");
 await page.getByLabel("Password").fill("RedFox_QA_Only-2026!");
 await page.getByRole("button",{name:"Sign in",exact:true}).click();
 await expect(page.getByText("Signed in as")).toBeVisible();
 await page.getByRole("link",{name:"Explore recruitment tools"}).click();
 await page.getByRole("link",{name:"Recruitment insights",exact:true}).click();
 await expect(page.getByRole("heading",{name:"Source conversion"})).toBeVisible();
 await page.getByLabel("Reporting period").selectOption("7");
 await expect(page.getByRole("heading",{name:"Recruiter workload"})).toBeVisible();
 await expect(page.getByRole("checkbox",{name:"Publish public insights"})).not.toBeChecked();
});
