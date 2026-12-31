import { expect,test } from "@playwright/test";

test("staff can preview CSV, review screening answers and save a human scorecard",async({page,request})=>{
 const login=await page.request.post("/api/admin/login",{data:{email:"qa@example.test",password:"RedFox_QA_Only-2026!"}});
 expect(login.ok()).toBeTruthy();
 await page.goto("/staff/talent");
 await page.getByRole("button",{name:"CSV import"}).click();
 const csv="name,phone,city,experience,skills\nImported E2E Talent,+12025550151,Ahmedabad,4 years,Python;SQL";
 await page.getByLabel("CSV data").fill(csv);
 await page.getByRole("button",{name:"Preview reconciliation"}).click();
 await expect(page.getByText("Preview ready. No records created.")).toBeVisible();
 expect((await (await page.request.get("/api/admin/talent?q=Imported%20E2E%20Talent")).json()).total).toBe(0);
 await page.getByText("I have permission to import these candidates and reviewed the preview.").click();
 await page.getByRole("button",{name:"Commit authorized import"}).click();
 await expect(page.getByText("Candidate import processed.")).toBeVisible();
 await page.getByRole("button",{name:"Talent directory"}).click();
 await page.getByLabel("Candidate or city").fill("Imported E2E Talent");
 await page.getByRole("button",{name:"Search talent"}).click();
 await expect(page.getByRole("heading",{name:"Imported E2E Talent"})).toBeVisible();

 const jobs=await (await page.request.get("/api/jobs")).json();
 const job=jobs.items.find((x:{slug:string})=>x.slug==="frontend-engineer");
 expect(job).toBeTruthy();
 await page.getByRole("button",{name:"Screening questions"}).click();
 await page.getByLabel("Select a job").selectOption(job.id);
 await page.getByRole("button",{name:"Add screening question"}).click();
 await page.getByLabel("Question 1",{exact:true}).fill("What relevant frontend feature did you build?");
 await page.getByLabel("Required answer").check();
 await page.getByRole("button",{name:"Save questions"}).click();
 await expect(page.getByText("Job screening questions saved.")).toBeVisible();

 await page.goto("/jobs/frontend-engineer");
 const form=page.getByRole("form",{name:"Apply for this role"});
 await expect(form.getByLabel("What relevant frontend feature did you build?")).toBeVisible();
 await form.getByLabel("Full name").fill("Synthetic Screening Candidate");
 await form.getByLabel(/Mobile number/).fill("+12025550152");
 await form.getByLabel("Current city").fill("Ahmedabad");
 await form.getByLabel("Experience").fill("Four years");
 await form.getByLabel("What relevant frontend feature did you build?").fill("A keyboard-friendly form with progressive validation.");
 await form.locator('input[name="resume"]').setInputFiles({
  name:"screening-fixture.pdf",mimeType:"application/pdf",buffer:Buffer.from("%PDF-1.4\nSynthetic screening fixture.\n%%EOF\n"),
 });
 await form.getByRole("checkbox").check();
 await form.getByRole("button",{name:"Send application"}).click();
 await expect(page.getByRole("status").filter({hasText:"Reference:"})).toBeVisible();

 await page.goto("/staff/talent");
 await page.getByLabel("Candidate or city").fill("Synthetic Screening Candidate");
 await page.getByRole("button",{name:"Search talent"}).click();
 const card=page.locator("article").filter({has:page.getByRole("heading",{name:"Synthetic Screening Candidate"})}).first();
 await card.locator("summary").filter({hasText:"Application screening & scorecard"}).click();
 await card.getByRole("button",{name:"Load application review"}).click();
 await expect(card.getByText("A keyboard-friendly form with progressive validation.")).toBeVisible();
 await card.getByLabel("Job-relevant skills").selectOption("meets");
 await card.getByLabel("Role requirements").selectOption("strong");
 await card.getByLabel("Strength of job-relevant evidence").selectOption("meets");
 await card.getByLabel("Recommendation").selectOption("continue");
 await card.getByLabel("Job-relevant evidence and reviewer feedback").fill("Relevant UI requirements were demonstrated.");
 await card.getByRole("button",{name:"Save scorecard"}).click();
 await expect(card.getByText("Scorecard saved. The candidate stage has not changed.")).toBeVisible();
 const privateReview=await request.get("/api/admin/talent?skill=python");
 expect(privateReview.status()).toBe(401);
});
