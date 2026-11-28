import { startSimulation } from './glove-test-input.mjs';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const base = process.env.FLOCK_TEST_URL || 'http://127.0.0.1:4173';
const out = process.env.FLOCK_TEST_OUTPUT || 'test-results/stage'; await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
const errors = [], checks = [], sizes = [];
context.on('page', p => p.on('pageerror', e => errors.push(e.message)));
const page = await context.newPage(); let panel;
const record = s => { checks.push(s); console.log(`PASS ${s}`); };
async function geometry(label) {
  await page.waitForTimeout(250);
  const data = await page.evaluate(() => {
    const box = s => document.querySelector(s).getBoundingClientRect().toJSON();
    const c=document.querySelector('#game canvas'); return { pixels:{width:c.width,height:c.height,scale:Number(c.dataset.renderScale)}, rink: box('#game canvas'), info: box('.match-sidebar'), flight: box('.flight-sidebar'), width: innerWidth, height: innerHeight, scroll: document.documentElement.scrollWidth };
  });
  sizes.push({label, ...data});
  assert.ok(data.pixels.scale >= 2 && data.pixels.width >= 960, 'Rink uses an actual high-resolution backing buffer');
  assert.ok(data.rink.width > 30 && Math.abs(data.rink.width / data.rink.height - 2/3) < .005, JSON.stringify(data));
  assert.ok(data.rink.top >= 0 && data.rink.bottom <= data.height + 1, JSON.stringify(data));
  assert.ok(data.scroll <= data.width + 1, JSON.stringify(data));
  assert.ok(data.info.right <= data.rink.left, 'Match overview stays beside the rink');
  assert.ok(data.flight.left >= data.rink.right - 1, 'Flight rail stays beside the rink');
  if (data.width >= 900) {
    for (const selector of ['#inventory', '.play-tools']) { const box = await page.locator(selector).boundingBox(); assert.ok(box.y+box.height <= data.height+1, selector+' stays visible'); }
  }
  await page.screenshot({ path: `${out}/${label}.png` });
}
try {
  await page.goto(`${base}/dev/game.html`); await page.locator('#start-game:not([disabled])').waitFor();
  const popup = page.waitForEvent('popup'); await page.locator('#start-game').click(); panel = await popup; await panel.waitForLoadState();
  await page.waitForTimeout(2500); await geometry('01-keyboard');
  for (const mode of ['solo','duel']) {
    await page.evaluate(mode=>window.__flockDebug.host.start(mode,4,'keyboard'),mode);
    for (const [width,height] of [[1707,1067],[2560,1600]]) {
      await page.setViewportSize({width,height});
      const before=await page.evaluate(()=>window.__flockDebug.host.getSnapshot());
      await page.locator('#fullscreen').click();await page.waitForFunction(()=>document.fullscreenElement);
      await geometry(`fullscreen-detached-${mode}-${width}`);
      const layout=await page.evaluate(()=>({width:innerWidth,height:innerHeight,content:document.querySelector('.arena-column').getBoundingClientRect().toJSON(),rink:document.querySelector('#game canvas').getBoundingClientRect().toJSON()}));
      assert.ok(layout.content.width>=layout.width-50,'Fullscreen uses the entire viewport width with detached controls');
      assert.ok(layout.rink.height>=layout.height-34,'Fullscreen rink uses the available height');
      assert.deepEqual(await page.evaluate(()=>window.__flockDebug.host.getSnapshot()),before);
      await page.locator('#fullscreen').click();await page.waitForFunction(()=>!document.fullscreenElement);
    }
  }
  await page.evaluate(()=>window.__flockDebug.host.start('solo',0,'keyboard'));
  record('Detached solo and duel fullscreen fill wide displays without changing game state');
  for (const [w,h] of [[2422,1368],[1366,768],[1024,768],[800,600],[390,844]]) { await page.setViewportSize({width:w,height:h}); await geometry(`keyboard-${w}`); }
  record('Desktop, laptop and compact layouts keep the complete portrait rink and side information');
  await page.setViewportSize({width:1440,height:900});
  await page.evaluate(() => {
    const {host}=window.__flockDebug; host.submit(host.command('SELECT_BALL',{ballTypeId:'normal'})); host.submit(host.command('ARM_SHOT',{})); host.submit(host.command('FIRE',{}));
    const s=host.getSnapshot(); host.completeShot(s.context.sessionId,s.currentShotId,[{id:s.currentShotId,ownerId:'A',typeId:'normal',x:240,y:100,radius:18,inPlay:true}]);
  });
  assert.match(await page.locator('#turn-announcement[data-kind="score"]').textContent(), /\+4/);
  await geometry('02-score');
  await panel.locator('[data-language]').selectOption('en');
  assert.match(await page.locator('#turn-announcement').textContent(), /Points gained/);
  await panel.locator('[data-language]').selectOption('zh-CN');
  await page.locator('#turn-announcement').waitFor({state:'hidden', timeout:6000});
  assert.equal(await page.locator('#shot-recap').count(),0);
  assert.equal(await page.locator('#field-guide').isVisible(),false);
  await page.evaluate(() => { window.__flockDebug.host.retry(); });
  record('Central score/phase notices expire without leaving a permanent card and translate live');
  await page.evaluate(() => window.__flockDebug.host.requestCalibration()); await startSimulation(page);
  await page.locator('#rink-camera[data-live="true"]').waitFor();
  const camera = await page.locator('#rink-camera').boundingBox(), birds=await page.locator('#inventory').boundingBox(), rink=await page.locator('#game canvas').boundingBox();
  assert.ok(camera.x >= rink.x+rink.width, 'Camera stays beside rink');
  assert.ok(birds.y+birds.height < camera.y, 'Four birds sit above the camera');
  assert.ok(Math.abs(birds.x-camera.x)<2 && Math.abs(birds.width-camera.width)<2, 'Bird row and camera have the same width');
  const uniquePixels = await page.locator('#rink-camera-image').evaluate(c => { const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data; return new Set(d.filter((_v,i)=>i%4===0)).size; });
  assert.ok(uniquePixels > 20, 'Main window receives real frame pixels');
  await geometry('03-camera');
  await panel.screenshot({path:`${out}/04-controls.png`,fullPage:true});
  await panel.close(); await page.waitForFunction(() => !document.querySelector('#app').classList.contains('controls-detached'));
  const reopened = page.waitForEvent('popup'); await page.locator('#open-controls').click(); panel = await reopened;
  await page.locator('#rink-camera[data-live="true"]').waitFor();
  await page.locator('#game canvas').scrollIntoViewIfNeeded();
  record('One tracked camera preview remains live when the independent control window is closed and reopened');
  await page.locator('[data-input-source="keyboard"]').click();
  await page.evaluate(() => { window.__flockDebug.host.start('duel',0,'keyboard'); scrollTo(0,0); });
  for (const [w,h] of [[1440,900],[1366,768],[1024,768]]) { await page.setViewportSize({width:w,height:h}); await geometry(`duel-${w}`); }
  await page.setViewportSize({width:1440,height:900}); await page.locator('#fullscreen').click(); await page.waitForFunction(()=>document.fullscreenElement); await geometry('05-fullscreen');
  await page.locator('#fullscreen').click(); record('Duel inventories, side scores and fullscreen remain usable');
  assert.deepEqual(errors, []);
} catch(e) { errors.push(String(e)); await page.screenshot({path:`${out}/failure.png`,fullPage:true}); throw e; }
finally { await writeFile(`${out}/report.json`,JSON.stringify({checks,sizes,errors},null,2)); await browser.close(); }
