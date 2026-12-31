import {expect,test} from "@playwright/test";

for (const entry of [
 {path:"/staff",endpoint:"**/api/admin/session",heading:"Staff sign in",button:"Sign in"},
 {path:"/portal",endpoint:"**/api/portal/case",heading:"Enter your access key",button:"Open my case"},
]) {
 test(`${entry.path} reserves sign-in layout while checking an unauthenticated session`,async({page})=>{
  await page.setViewportSize({width:390,height:844});
  let release!:()=>void;
  const waitForRelease=new Promise<void>(resolve=>{release=resolve});
  await page.route(entry.endpoint,async route=>{
   await waitForRelease;
   await route.fulfill({status:401,json:{message:"Sign in required"}});
  });
  try{
   await page.goto(entry.path,{waitUntil:"domcontentloaded"});
   await expect(page.getByRole("heading",{name:entry.heading})).toBeVisible();
   const button=page.getByRole("button",{name:entry.button,exact:true});
   await expect(button).toBeDisabled();
   const before=await button.boundingBox();
   release();
   await expect(button).toBeEnabled();
   const after=await button.boundingBox();
   expect(before).not.toBeNull();
   expect(after).not.toBeNull();
   expect(Math.abs(before!.y-after!.y)).toBeLessThanOrEqual(1);
  }finally{release()}
 });
}
