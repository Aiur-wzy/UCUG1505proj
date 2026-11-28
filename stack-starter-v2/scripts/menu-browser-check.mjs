import { createRequire } from 'node:module';
import { mkdir,writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const out='test-results/menu';await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
const context=await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN'});
const errors=[],checks=[],sizes=[];
context.on('page',p=>{p.on('pageerror',e=>errors.push(e.message));p.on('console',e=>{if(e.type()==='error')errors.push(e.text());});});
await context.addInitScript(()=>{
  if(!navigator.mediaDevices)return;
  const media=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  window.mediaCalls=0;window.tracks=[];window.holdMedia=false;window.releaseMedia=null;
  navigator.mediaDevices.getUserMedia=async(...args)=>{
    window.mediaCalls++;if(window.holdMedia)await new Promise(resolve=>{window.releaseMedia=resolve;});
    const stream=await media(...args);window.tracks.push(...stream.getTracks());return stream;
  };
});
const page=await context.newPage();let panel;
const state=()=>page.evaluate(()=>window.__flockDebug.host.getSnapshot());
const record=s=>{checks.push(s);console.log('PASS '+s);};
try{
  await page.goto('http://127.0.0.1:4173/dev/game.html');await page.locator('#start-game:not([disabled])').waitFor();
  assert.equal(await page.locator('#menu-guide,.menu-footnote,.hero-subtitle').count(),0);
  assert.equal(await page.locator('.how-to > li').count(),3);
  for(const lang of ['zh-CN','en']){
    await page.locator('.site-header [data-language]').selectOption(lang);
    const fixed = await page.locator('[data-no-i18n][lang=en]').allTextContents();
    assert.deepEqual(fixed.map(s=>s.trim()), ['flock & flick','Feathers on ice, joy in flight.','✳ A LITTLE GATHERING ON ICE','Flock& Flick.','a little aim.a little flock.','Small birds. Big personalities.','FLOCK & FLICK © 2026Creative Coding & Interactive Art · UCUG1505Make every little flick count.']);
    for(const [width,height] of [[1440,900],[1366,768],[1920,1080],[390,844]]){
      await page.setViewportSize({width,height});await page.waitForTimeout(100);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      const row=await page.locator('.how-to').boundingBox();
      sizes.push({lang,width,height,bottom:row.y+row.height});
      if(width>=900)assert.ok(row.y+row.height<=height,'Desktop instructions stay fully visible');
      const cards=await page.locator('.how-to > li').evaluateAll(items=>items.map(e=>({scroll:e.scrollWidth,width:e.clientWidth})));
      assert.ok(cards.every(c=>c.scroll<=c.width));
      await page.screenshot({path:out+'/menu-'+lang+'-'+width+'.png',fullPage:width<600});
    }
    const before=await state();
    await page.locator('#input-select').selectOption('motion');
    await page.waitForTimeout(350);
    assert.deepEqual(await state(),before);
    assert.equal(context.pages().length,1);
    assert.equal(await page.evaluate(()=>window.mediaCalls),0);
    assert.equal(await page.locator('#menu-screen').isVisible(),true);
    assert.equal(await page.locator('#start-game').textContent(),lang==='en'?'Start a flight':'开始游戏');
    await page.locator('#input-select').selectOption('keyboard');
  }
  record('The menu removes both extra text blocks; all three instruction cards fit in Chinese/English on desktop and mobile; selecting input never starts play or camera');
  await page.setViewportSize({width:1440,height:900});
  await page.locator('[data-mode="duel"]').click();await page.locator('#level-select').selectOption('2');await page.locator('#input-select').selectOption('motion');
  await page.evaluate(()=>{
    window.canvasFocusCalls=0;
    const canvas=document.querySelector('#game canvas'), focus=canvas.focus.bind(canvas);
    canvas.focus=(...args)=>{window.canvasFocusCalls++;return focus(...args);};
    const open=window.open.bind(window);
    window.open=(...args)=>{const w=open(...args);if(w)w.document.hasFocus=()=>false;return w;};
  });
  const opened=page.waitForEvent('popup');await page.locator('#start-game').click();panel=await opened;await panel.waitForLoadState();
  await page.locator('#rink-camera[data-live="true"]').waitFor({timeout:20000});
  await page.waitForTimeout(700);
  assert.equal(panel.isClosed(),false);assert.equal(await panel.locator('#control-deck').isVisible(),true);
  assert.equal(await page.locator('#control-deck').count(),0);
  assert.equal(await page.evaluate(()=>window.canvasFocusCalls),0,'Start must not pull focus back to the game, even if native popup focus arrives late');
  assert.equal((await state()).mode,'duel');assert.equal((await state()).levelIndex,2);
  assert.equal((await state()).context.scene,'calibration');assert.equal((await state()).paused,false);
  assert.equal(await page.evaluate(()=>window.mediaCalls),1);
  await panel.locator('[data-input-source="keyboard"]').click();
  await page.locator('#inventory-a [data-ball="normal"]').click();
  await panel.locator('body').focus();await panel.keyboard.press('Enter');await panel.keyboard.press('Space');
  await page.waitForFunction(()=>window.__flockDebug.host.getContext().phase==='resolving');
  await page.evaluate(()=>window.__flockDebug.stepFrames(3000));
  assert.equal((await state()).shotsTaken,1);
  assert.equal((await state()).context.phase,'select');
  assert.equal(panel.isClosed(),false);
  record('Start opens one persistent console, keeps its focus, honors the selected map/mode, and supports a full throw after keyboard fallback');
  await page.locator('.play-tools [data-action="menu"]').click();
  await page.locator('#input-select').selectOption('motion');
  assert.equal((await state()).context.scene,'menu');
  await page.evaluate(()=>{window.holdMedia=true;});
  await page.locator('#start-game').click();
  await page.waitForFunction(()=>typeof window.releaseMedia==='function');
  await page.locator('.play-tools [data-action="menu"]').click();
  assert.equal((await state()).context.scene,'menu');
  await page.locator('#input-select').selectOption('keyboard');await page.locator('#start-game').click();
  await page.evaluate(()=>{window.releaseMedia();window.holdMedia=false;});
  await page.waitForFunction(()=>window.tracks.length>=2 && window.tracks.every(t=>t.readyState==='ended'));
  assert.equal((await state()).context.scene,'play');assert.equal((await state()).context.previewSource,'keyboard');
  assert.equal((await state()).paused,false);assert.equal(context.pages().length,2);
  assert.equal(await panel.locator('#control-deck').isVisible(),true);
  await panel.close();await page.waitForFunction(()=>!document.querySelector('#app').classList.contains('controls-detached'));
  const reopened=page.waitForEvent('popup');await page.locator('#open-controls').click();panel=await reopened;await panel.waitForLoadState();
  assert.equal(await panel.locator('#control-deck').isVisible(),true);
  record('Returning to the menu cancels pending calibration; late camera permission cannot replace the new game, and the console remains reusable');
  await page.locator('.play-tools [data-action="menu"]').click();
  await panel.close();await page.waitForFunction(()=>!document.querySelector('#app').classList.contains('controls-detached'));
  await page.locator('#input-select').selectOption('motion');
  const calls=await page.evaluate(()=>{window.open=()=>null;return window.mediaCalls;});
  await page.locator('#start-game').click();
  await page.locator('#toast').filter({hasText:'Allow popups'}).waitFor();
  assert.equal((await state()).context.scene,'menu');
  assert.equal(await page.locator('#menu-screen').isVisible(),true);
  assert.equal(await page.evaluate(()=>window.mediaCalls),calls);
  record('A blocked control window keeps the player on the menu with a recovery message, instead of entering inaccessible calibration');
  assert.deepEqual(errors,[]);
}catch(e){errors.push(String(e));await page.screenshot({path:out+'/failure.png',fullPage:true});throw e;}
finally{await writeFile(out+'/report.json',JSON.stringify({checks,sizes,errors},null,2));await browser.close();}
