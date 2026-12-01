import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const out = 'test-results/mode-switch'; await mkdir(out, {recursive:true});
const browser = await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
const errors=[], checks=[], measurements=[];
const context = await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN'});
context.on('page', p => {
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', e => { if(e.type()==='error') errors.push(e.text()); });
});
const page=await context.newPage(); let panel;
// Expose flashes that are normally masked by the local stylesheet cache.
await context.route('**/*.css', async route => {
  if (route.request().frame().page() !== page) await new Promise(resolve=>setTimeout(resolve,400));
  await route.continue();
});
await context.addInitScript(() => {
  if (!navigator.mediaDevices) return;
  const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  window.mediaCalls=0; window.testTracks=[]; window.holdMedia=false; window.releaseMedia=[];
  navigator.mediaDevices.getUserMedia=async (...args)=>{
    window.mediaCalls++;
    if(window.holdMedia) await new Promise(resolve=>window.releaseMedia.push(resolve));
    const stream=await original(...args);window.testTracks.push(...stream.getTracks());return stream;
  };
});
async function sampleStyles() {
  await panel.evaluate(()=>{
    window.styleSamples=[]; window.sampling=true;
    const sample=()=>{
      if(!window.sampling)return;
      const deck=document.querySelector('#control-deck');
      window.styleSamples.push({at:performance.now(),bg:getComputedStyle(deck).backgroundColor,border:getComputedStyle(deck).borderRadius,body:getComputedStyle(document.body).backgroundColor});
      requestAnimationFrame(sample);
    };sample();
  });
}
async function endSamples(label) {
  const samples=await panel.evaluate(()=>{window.sampling=false;return window.styleSamples;});
  const missing=samples.filter(s=>s.bg==='rgba(0, 0, 0, 0)' || s.border==='0px');
  measurements.push({label,frames:samples.length,missing:missing.length});
  assert.ok(samples.length>5, 'Control window continues painting');
  assert.equal(missing.length,0,label+' must never discard the loaded theme');
}
try {
  await page.goto('http://127.0.0.1:4173/dev/game.html');await page.locator('#start-game:not([disabled])').waitFor();
  const opened=page.waitForEvent('popup');await page.locator('#start-game').click();panel=await opened;await panel.waitForLoadState();
  await panel.waitForFunction(()=>getComputedStyle(document.querySelector('#control-deck')).borderRadius==='16px',undefined,{timeout:5000});
  await sampleStyles();
  await page.locator('[data-input-source="motion"]').click();
  await page.locator('#rink-camera[data-live="true"]').waitFor({timeout:20000});
  await endSamples('Lazy glove styles');
  checks.push('The console keeps its background and layout while glove assets load');
  for (const lang of ['en','zh-CN']) {
    await sampleStyles();await panel.locator('[data-language]').selectOption(lang);await page.waitForTimeout(600);await endSamples('Language '+lang);
    for(let i=0;i<3;i++) {
      await (i%2===0 ? page : panel).locator('[data-input-source="keyboard"]').click();
      await page.waitForFunction(()=>window.__flockDebug.host.getContext().previewSource==='keyboard' && window.__flockDebug.host.getContext().scene==='play');
      const previousRequests=await page.evaluate(()=>window.mediaCalls);
      await (i%2===0 ? panel : page).locator('[data-input-source="motion"]').click();
      await page.waitForFunction(()=>window.__flockDebug.host.getContext().scene==='play' && window.__flockDebug.motion.controller?.isRunning());
      assert.equal(await page.evaluate(()=>window.mediaCalls),previousRequests);
      await page.locator('#rink-camera[data-live="true"]').waitFor();
      assert.ok(await page.evaluate(()=>window.testTracks.filter(t=>t.readyState==='live').length<=1));
      assert.equal(await panel.locator('[data-input-source="motion"]').getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('[data-input-source="motion"]').getAttribute('aria-pressed'),'true');
      assert.ok((await panel.locator('.control-toolbar').boundingBox()).y<25);
    }
    await page.locator('[data-input-source="keyboard"]').click();
    await page.locator('#inventory [data-ball="normal"]').click();
    assert.equal(await page.evaluate(()=>window.__flockDebug.host.getContext().phase),'adjust');
    await page.locator('.play-tools [data-action="menu"]').click();
    await page.locator('[data-mode="duel"]').click();await page.locator('#start-game').click();
    assert.equal(await page.evaluate(()=>window.__flockDebug.host.getSnapshot().mode),'duel');
    await page.locator('.play-tools [data-action="menu"]').click();
    await page.locator('[data-mode="solo"]').click();await page.locator('#start-game').click();
  }
  checks.push('Repeated keyboard/glove and solo/duel switching remains playable in Chinese and English without extra live camera tracks');
  await page.locator('[data-input-source="motion"]').click();
  await panel.locator('[data-action=recalibrate]').click();
  await panel.locator('[data-role=calibration]').waitFor();
  await panel.locator('[data-input-source="keyboard"]').click();
  await page.evaluate(()=>{window.holdMedia=true;});
  await page.locator('[data-input-source="motion"]').click();
  await page.waitForFunction(()=>window.releaseMedia.length===1);
  await page.locator('[data-input-source="keyboard"]').click();
  await page.waitForFunction(()=>window.__flockDebug.host.getContext().scene==='play');
  await page.evaluate(()=>{window.holdMedia=false;});
  const requests=await page.evaluate(()=>window.mediaCalls);
  await page.locator('[data-input-source="motion"]').click();
  await page.waitForFunction(n=>window.mediaCalls>n && window.testTracks.filter(t=>t.readyState==='live').length===1,requests);
  const tracks=await page.evaluate(()=>window.testTracks.length);
  await page.evaluate(()=>window.releaseMedia.shift()());
  await page.waitForFunction(n=>window.testTracks.length>n && window.testTracks.slice(n).every(t=>t.readyState==='ended'),tracks);
  assert.equal(await page.evaluate(()=>window.__flockDebug.host.getContext().previewSource),'motion');
  assert.equal(await page.evaluate(()=>window.testTracks.filter(t=>t.readyState==='live').length),1);
  await page.locator('[data-input-source="keyboard"]').click();
  await page.evaluate(()=>{
    for(let i=0;i<6;i++) {
      document.querySelector('[data-input-source="motion"]').click();
      document.querySelector('[data-input-source="keyboard"]').click();
    }
  });
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(()=>window.__flockDebug.host.getContext().scene),'play');
  assert.equal(await page.evaluate(()=>window.__flockDebug.host.getContext().previewSource),'keyboard');
  await page.locator('#inventory [data-ball="normal"]').click();
  await page.locator('#game canvas').focus();await page.keyboard.press('Enter');await page.keyboard.press('Space');
  await page.waitForFunction(()=>window.__flockDebug.host.getContext().phase==='resolving');
  checks.push('Cancelling a pending camera request and switching rapidly leaves no stale stream, blocked controls or unhandled errors');
  await page.screenshot({path:out+'/game.png'});await panel.screenshot({path:out+'/controls.png'});
  assert.deepEqual(errors,[]);checks.forEach(s=>console.log('PASS '+s));
} catch(error) {
  errors.push(String(error));
  if(panel && !panel.isClosed()) await panel.screenshot({path:out+'/failure.png'}).catch(()=>{});
  throw error;
} finally {await writeFile(out+'/report.json',JSON.stringify({checks,measurements,errors},null,2));await browser.close();}
