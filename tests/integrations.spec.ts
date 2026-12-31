import { expect,test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const qaEmail="qa@example.test";
const qaPassword="RedFox_QA_Only-2026!";
test("staff can register a referral, receive intake and review its attributed source",async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto("/staff/integrations");
 await expect(page.getByText(/Sign in from the staff dashboard/)).toBeVisible();
 const login=await page.request.post("/api/admin/login",{data:{email:qaEmail,password:qaPassword}});
 expect(login.ok()).toBeTruthy();
 await page.goto("/staff/integrations");
 const form=page.getByRole("form",{name:"Referral link"});
 await form.getByLabel("Code",{exact:true}).fill("browser-qa");
 await form.getByLabel("Label",{exact:true}).fill("Browser QA");
 await form.getByRole("button",{name:"Save referral"}).click();
 await expect(page.getByRole("status")).toContainText("Referral saved.");
 await page.getByRole("link",{name:"/refer/browser-qa",exact:true}).click();
 await expect(page).toHaveURL(/\/jobs$/);
 const intake=await page.request.post("/api/intake/vacancy",{data:{companyName:"Synthetic browser employer",role:"Analyst",
  openings:1,salaryRange:"3 to 5 LPA",phone:"+12025550184"}});
 expect(intake.ok()).toBeTruthy();
 const saved=await intake.json();
 await page.goto("/staff/integrations");
 await page.getByRole("button",{name:"Accept "+saved.reference,exact:true}).click();
 await expect(page.getByRole("status")).toContainText("Attribution reviewed.");
 await expect(page.locator("article").filter({hasText:saved.reference})).toContainText("accepted");
 await expect(page.getByRole("button",{name:"Reconcile now"})).toBeDisabled();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 const audit=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa"]).analyze();
 expect(audit.violations.filter(x=>x.impact==="serious"||x.impact==="critical")).toEqual([]);
});
