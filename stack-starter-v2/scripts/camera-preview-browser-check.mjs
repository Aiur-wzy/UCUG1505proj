import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
const {chromium}=createRequire(import.meta.url)(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
const checks=[],errors=[]; const out='test-results/camera-preview'; await mkdir(out,{recursive:true});
const watch = context => context.on('page', p => p.on('pageerror', e => errors.push(e.message)));
async function countCamera(context) {
  await context.addInitScript(()=>{
    if (!navigator.mediaDevices) return;
    const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); window.cameraRequests=0;
    navigator.mediaDevices.getUserMedia=(...args)=>{window.cameraRequests++;return original(...args);};
  });
}
try{
  const context=await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN'}); watch(context); await countCamera(context);
  const page=await context.newPage();
  await page.goto('http://127.0.0.1:4173/dev/game.html');await page.locator('#start-game:not([disabled])').waitFor();
  const popup=page.waitForEvent('popup');await page.locator('#start-game').click();let panel=await popup;await panel.waitForLoadState();
  await panel.locator('[data-input-source="motion"]').click();
  await page.locator('#rink-camera[data-live="true"]').waitFor({timeout:20000});assert.equal(await page.evaluate(()=>window.cameraRequests),1);
  assert.equal(await panel.locator('[data-role="mode"]').inputValue(),'green-green');
  assert.equal(await panel.locator('[data-color="guide"]').inputValue(),'120');
  assert.equal(await panel.locator('[data-role="source-label"]').textContent(),'摄像头 · 镜像预览');
  assert.equal(await panel.locator('#aim-range').isVisible(),true);
  assert.equal(await panel.locator('#power-range').isVisible(),true);
  assert.equal(await panel.locator('.contact-panel').isVisible(),true);
  assert.equal(await panel.locator('[data-input-source="motion"]').getAttribute('aria-pressed'),'true');
  assert.equal(await panel.locator('#player-actions,#contact-test,#contact-virtual,#deck-guide,.motion-slots,[data-role=simulation]').count(),0);
  assert.equal(await panel.locator('.control-footer').count(),0);
  assert.equal(await page.locator('[data-input-source="motion"]').getAttribute('aria-pressed'),'true');
  await panel.locator('[data-language]').selectOption('en');
  assert.equal(await page.locator('html').getAttribute('lang'),'en');assert.equal(await page.evaluate(()=>window.cameraRequests),1);
  assert.equal(await panel.locator('[data-role="mode"] option:checked').textContent(),'Two green gloves');
  await page.waitForFunction(() => window.__flockDebug.host.getContext().scene === 'play');
  await panel.locator('[data-action=recalibrate]').click();
  await panel.locator('[data-role=calibration]').waitFor();
  for (const lang of ['en','zh-CN']) {
    await panel.locator('[data-language]').selectOption(lang);
    await panel.setViewportSize({width:680,height:900});
    const boxes = await panel.evaluate(() => ['.control-toolbar','.control-panel','.contact-panel','.motion-heading','.motion-view','[data-role=timing]','[data-role=calibration]','[data-role=colors]'].map(q=>{
      const r=document.querySelector(q).getBoundingClientRect();return {q,top:r.top+scrollY,bottom:r.bottom+scrollY};
    }));
    for(let i=1;i<boxes.length;i++) assert.ok(boxes[i].top>=boxes[i-1].bottom-1, JSON.stringify(boxes));
    assert.ok(await panel.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.equal(await panel.locator('[data-role=colors]').getAttribute('open'),null);
    await panel.screenshot({path:out+'/ordered-gloves-'+lang+'.png',fullPage:true});
  }
  await page.screenshot({path:out+'/camera-granted.png'});
  await panel.close(); await page.waitForFunction(()=>!document.querySelector('#app').classList.contains('controls-detached'));
  assert.equal(await page.locator('#control-deck').isVisible(),false);
  const reopened=page.waitForEvent('popup'); await page.locator('#open-controls').click(); panel=await reopened; await panel.waitForLoadState();
  await page.locator('#rink-camera[data-live="true"]').waitFor(); assert.equal(await page.evaluate(()=>window.cameraRequests),1);
  assert.equal(await panel.locator('[data-role="mode"]').inputValue(),'green-green');
  checks.push('Main glove switch automatically starts one shared camera with two green gloves; language changes and independent-window reopening preserve it');
  await page.locator('[data-input-source="keyboard"]').click(); await page.locator('#rink-camera').waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>window.__flockDebug.host.getContext().previewSource),'keyboard');
  assert.equal(await panel.locator('#deck-guide').isVisible(),false);
  await page.locator('#inventory [data-ball="normal"]').click();
  assert.equal(await page.evaluate(()=>window.__flockDebug.host.getContext().phase),'adjust');
  checks.push('Ordered glove setup remains available; the main keyboard switch exits calibration and restores compact controls');
  await context.close();

  const menuContext=await browser.newContext({viewport:{width:1366,height:768},locale:'en-US'}); watch(menuContext); await countCamera(menuContext);
  const menu=await menuContext.newPage();await menu.goto('http://127.0.0.1:4173/dev/game.html');await menu.locator('#start-game:not([disabled])').waitFor();
  await menu.locator('#input-select').selectOption('motion');await menu.waitForTimeout(200);
  assert.equal(await menu.locator('#menu-screen').isVisible(),true);assert.equal(await menu.evaluate(()=>window.cameraRequests),0);
  const menuPopup=menu.waitForEvent('popup');await menu.locator('#start-game').click();const menuPanel=await menuPopup;
  await menu.locator('#rink-camera[data-live="true"]').waitFor({timeout:20000});
  assert.equal(await menu.evaluate(()=>window.cameraRequests),1);
  assert.equal(await menuPanel.locator('[data-role="mode"]').inputValue(),'green-green');
  await menu.locator('[data-input-source="keyboard"]').click();await menu.waitForFunction(()=>window.__flockDebug.host.getContext().scene==='play');
  assert.equal(await menu.locator('#input-select').inputValue(),'keyboard');
  checks.push('Selecting gloves only stages the menu choice; Start opens the independent console and camera, and keyboard fallback resumes play');
  await menuContext.close();

  for (const language of ['en-US','zh-CN']) {
    const denied=await browser.newContext({viewport:{width:1366,height:768},locale:language}); watch(denied);
    await denied.addInitScript(()=>{if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia=()=>Promise.reject(new DOMException('Camera permission denied','NotAllowedError'));});
    const p=await denied.newPage();await p.goto('http://127.0.0.1:4173/dev/game.html');await p.locator('#start-game:not([disabled])').waitFor();
    await p.locator('#start-game').click();await p.locator('[data-input-source="motion"]').click();
    await p.locator('#toast').filter({hasText:language==='zh-CN'?'手套尚未就绪':'Gloves are not ready'}).waitFor();
    await p.locator('[data-input-source="keyboard"]').click();await p.locator('#inventory [data-ball="normal"]').click();
    assert.equal(await p.evaluate(()=>window.__flockDebug.host.getContext().phase),'adjust');
    await denied.close();
  }
  checks.push('Denied camera permission explains the problem in both languages and the left sidebar restores keyboard play');

  const production=await browser.newContext({viewport:{width:1366,height:768},locale:'zh-CN'}); watch(production);
  const game=await production.newPage(); await game.goto('http://127.0.0.1:4173/');await game.locator('#start-game:not([disabled])').waitFor();
  assert.equal(await game.evaluate(()=>window.__flockDebug),undefined);
  assert.equal(await game.locator('.hero-subtitle').count(),0);
  for(const lang of ['zh-CN','en']) {
    await game.locator('.site-header [data-language]').selectOption(lang);
    await game.screenshot({path:out+'/production-menu-'+lang+'.png'});
  }
  await game.locator('#input-select').selectOption('motion');
  const opening=game.waitForEvent('popup');await game.locator('#start-game').click();const consolePage=await opening;
  await consolePage.locator('[data-calibrated-player=A]').filter({hasText:/default calibration|默认校准/}).waitFor();
  assert.equal(await consolePage.locator('[data-role=calibration]').isVisible(),false);
  for(const lang of ['zh-CN','en']) {
    await consolePage.locator('[data-language]').selectOption(lang);
    for(const width of [680,380]) {
      await consolePage.setViewportSize({width,height:900});
      assert.ok(await consolePage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.equal(await consolePage.locator('#aim-range,#power-range,#landing-preview').count(),3);
      assert.equal(await consolePage.locator('#deck-guide,#player-actions,#contact-test,[data-sim],.control-footer,.debug-preview-toggle').count(),0);
      await consolePage.screenshot({path:out+'/production-gloves-'+lang+'-'+width+'.png',fullPage:true});
    }
  }
  assert.equal(await consolePage.locator('#contact-port').isVisible(),false);
  await consolePage.locator('#contact-source').selectOption('real');
  assert.equal(await consolePage.locator('#contact-port').isVisible(),true);
  await consolePage.locator('#contact-source').selectOption('virtual');
  assert.equal(await consolePage.locator('#contact-port').isVisible(),false);
  checks.push('The production console contains only the requested sections, fits narrow windows in both languages, and retains real serial-port setup');
  await production.close();
  assert.deepEqual(errors,[]); checks.forEach(s=>console.log('PASS '+s));
}finally{await writeFile(out+'/report.json',JSON.stringify({checks,errors},null,2));await browser.close();}
