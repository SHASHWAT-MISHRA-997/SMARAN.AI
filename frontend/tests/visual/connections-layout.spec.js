import { test, expect } from '@playwright/test';
test.setTimeout(90000);

test('narrow connections layout fits and failed refresh can recover', async ({page})=>{
  await page.setViewportSize({width:360,height:780});
  let fail=true;
  await page.route('**/api/companion/devices', route=>route.fulfill(fail?{status:503,json:{detail:'Offline'}}:{json:{devices:[]}}));
  await page.goto('/tests/visual/connections.html',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('alert')).toContainText('Could not load linked devices');
  await expect(page.getByRole('button',{name:'Refresh linked devices'})).toBeEnabled();
  // The open section is named on the phone, not cut off at the edge.
  const picker=page.getByRole('combobox',{name:'Settings section'});
  await expect(picker).toHaveValue('connections');
  await expect(page.getByText('Connectors & Devices',{exact:true}).first()).toBeVisible();
  const controls=page.getByRole('button',{name:/Close settings|Refresh|Show Pairing QR Code/});
  for (const control of await controls.all()) {
    const box=await control.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x+box.width).toBeLessThanOrEqual(360);
  }
  fail=false;
  await page.getByRole('button',{name:'Refresh linked devices'}).click();
  await expect(page.getByText('No companion devices paired')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.screenshot({path:'test-results/screenshots/connections-mobile-fixed.png'});
  await picker.selectOption('memory');
  await expect(page.getByText('Memory',{exact:true}).first()).toBeVisible();
});

test('unlinked native phone does not request nonexistent backend',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.addInitScript(()=>{window.androidBridge={postMessage(){}};});
  let requests=0;
  await page.route('**/api/companion/devices',route=>{requests++;return route.fulfill({json:{devices:[]}});});
  await page.goto('/tests/visual/connections.html',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('alert')).toContainText('No PC is linked');
  await expect(page.getByRole('button',{name:'Open Device Connections',exact:true})).toBeVisible();
  expect(requests).toBe(0);
});
