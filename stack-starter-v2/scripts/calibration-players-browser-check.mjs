import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { startSimulation, setGloves } from './glove-test-input.mjs';
const { chromium } = createRequire(import.meta.url)(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const out = 'test-results/calibration-players'; await mkdir(out, { recursive: true });
const browser = await chromium.launch({headless:true, executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
const checks = [], errors = [];
const record = text => {checks.push(text); console.log('PASS ' + text);};
async function setup(mode) {
  const context = await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN'});
  context.on('page', p => p.on('pageerror', e => errors.push(e.message)));
  const page = await context.newPage(); await page.goto((process.env.FLOCK_TEST_URL || 'http://127.0.0.1:4173') + '/dev/game.html');
  await page.locator('#start-game:not([disabled])').waitFor();
  await page.locator('[data-mode="'+mode+'"]').click();
  const opened = page.waitForEvent('popup'); await page.locator('#start-game').click(); const panel = await opened;
  await panel.setViewportSize({width:640,height:900});
  await page.evaluate(()=>window.__flockDebug.host.requestCalibration()); await startSimulation(page);
  await panel.locator('[data-role=calibration]').waitFor();
  return {context,page,panel};
}
async function capture(page, panel, step, distance) {
  await setGloves(page, {distance}); await page.waitForTimeout(350);
  await panel.locator('[data-capture="'+step+'"]').click();
  await panel.locator('[data-capture="'+step+'"][data-done]').waitFor({timeout:15000});
}
async function save(panel) {await panel.locator('[data-role=confirm-direction]').check(); await panel.locator('[data-action=save]').click();}
try {
  {
    const {context,page,panel} = await setup('solo');
    const preset = panel.locator('[data-role=color-preset]');
    assert.equal(await preset.inputValue(), 'measured');
    assert.match(await preset.locator('option:checked').innerText(), /实测黄绿/);
    for (const [id, expected] of [['original',[120,120,18,.4,.25]],['wide',[120,120,25,.3,.2]],['measured',[99,99,25,.3,.2]]]) {
      await preset.selectOption(id);
      assert.deepEqual(await panel.locator('[data-color]').evaluateAll(inputs=>inputs.map(i=>Number(i.value))), expected);
      await page.waitForFunction(id=>localStorage.getItem('flock.gloveColorPreset')===id,id);
      await page.waitForFunction(()=>window.__flockDebug.motion.controller.diagnostics.feedback?.validPair);
    }
    record('All three glove presets apply both hues and thresholds and keep tracking in the detached panel');
    assert.equal(await panel.locator('[data-action=camera],[data-action=synthetic],[data-action=stop]').count(),0);
    assert.equal(await panel.locator('[data-role=calibration] > .motion-small').count(),0);
    assert.equal(await panel.locator('[data-role=calibration-title]').textContent(),'三个姿势校准');
    assert.equal(await panel.locator('[data-calibration-player=A]').getAttribute('aria-pressed'),'true');
    for(const player of ['A','B']) assert.equal(await panel.locator('[data-calibration-player='+player+']').isDisabled(),true);
    await panel.locator('[data-calibration-player=B]').dispatchEvent('click');
    assert.equal(await page.evaluate(()=>window.__flockDebug.motion.preparation().calibration.player),'A');
    await capture(page,panel,'neutral',100); await capture(page,panel,'close',50); await capture(page,panel,'far',180); await save(panel);
    await page.waitForFunction(()=>window.__flockDebug.host.getContext().motionEnabled);
    await panel.locator('[data-calibrated-player=A]:visible').waitFor();
    assert.equal(await panel.locator('[data-calibrated-player=A]').textContent(),'玩家A已完成校准');
    assert.equal(await panel.locator('[data-calibrated-player=B]').isVisible(),false);
    assert.equal(await panel.locator('[data-contact-channel="0"]').isVisible(),true);
    assert.equal(await panel.locator('[data-contact-channel="1"]').isVisible(),true);
    assert.equal(await panel.locator('[data-monitor-only]').textContent(),'仅监测');
    await panel.locator('#contact-connect').click();
    await page.waitForFunction(() => window.__flockDebug.host.getContext().contactEnabled);
    await page.evaluate(() => window.__flockDebug.contact.simulateContact(true, 1));
    await panel.waitForFunction(() => document.querySelector('[data-contact-channel="1"] dd').textContent === '铜片已接触');
    await page.evaluate(() => window.__flockDebug.contact.simulateContact(false, 1));
    await panel.waitForFunction(() => document.querySelector('[data-contact-channel="1"] dd').textContent === '铜片已分开');
    assert.equal(await page.evaluate(() => window.__flockDebug.host.getContext().phase),'select');
    const profile = await page.evaluate(()=>window.__flockDebug.motion.controller.diagnostics.profileVersions);
    await panel.locator('[data-language]').selectOption('en');
    assert.equal(await panel.locator('[data-monitor-only]').textContent(),'Monitor only');
    assert.equal(await panel.locator('[data-calibrated-player=A]').textContent(),'Player A has completed calibration.');
    assert.deepEqual(await page.evaluate(()=>window.__flockDebug.motion.controller.diagnostics.profileVersions),profile);
    await panel.screenshot({path:out+'/solo-complete-en.png',fullPage:true});
    record('Solo locks calibration to A; removed controls stay absent and the saved-player status is bilingual');
    await context.close();
  }
  {
    const {context,page,panel} = await setup('duel');
    const identity = await page.evaluate(()=>{const s=window.__flockDebug.host.getSnapshot();return {session:s.context.sessionId,player:s.context.activePlayerId,shots:s.shotsTaken,inventory:s.inventories};});
    await capture(page,panel,'neutral',100);
    await panel.locator('[data-role=invert]').check();
    await panel.locator('[data-capture=close]').click(); await page.waitForTimeout(120);
    await panel.locator('[data-calibration-player=B]').click();
    await page.waitForTimeout(250);
    assert.equal(await panel.locator('[data-capture][data-done]').count(),0);
    assert.equal(await panel.locator('[data-role=invert]').isChecked(),false);
    assert.equal(await page.evaluate(()=>window.__flockDebug.motion.preparation().calibration.player),'B');
    await capture(page,panel,'neutral',110); await capture(page,panel,'close',65); await capture(page,panel,'far',200);
    await save(panel);
    await panel.locator('[data-calibration-player=A][aria-pressed=true]').waitFor();
    await panel.locator('[data-calibrated-player=B]:visible').waitFor();
    assert.equal(await panel.locator('[data-capture=neutral]').getAttribute('data-done'),'true');
    assert.equal(await panel.locator('[data-capture=close]').getAttribute('data-done'),null);
    assert.equal(await panel.locator('[data-role=invert]').isChecked(),true);
    assert.equal(await page.evaluate(()=>window.__flockDebug.host.getContext().scene),'calibration');
    assert.equal(await panel.locator('[data-calibrated-player=A]').textContent(),'玩家A正在使用默认校准。');
    const snapshot = await page.evaluate(()=>{const s=window.__flockDebug.host.getSnapshot();return {session:s.context.sessionId,player:s.context.activePlayerId,shots:s.shotsTaken,inventory:s.inventories};});
    assert.deepEqual(snapshot,identity);
    record('Duel can calibrate B first without changing turns; A retains completed poses and inversion, while interrupted samples do not leak to B');
    for(const language of ['zh-CN','en']) {
      await panel.locator('[data-language]').selectOption(language);
      for(const width of [640,380]) {
        await panel.setViewportSize({width,height:900});
        assert.ok(await panel.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        assert.equal(await panel.locator('[data-calibration-player=A]').isEnabled(),true);
        await panel.screenshot({path:out+'/duel-'+language+'-'+width+'.png',fullPage:true});
      }
    }
    await capture(page,panel,'close',50); await capture(page,panel,'far',180); await save(panel);
    await page.waitForFunction(()=>window.__flockDebug.host.getContext().scene==='play' && window.__flockDebug.host.getContext().motionEnabled);
    await panel.locator('[data-calibrated-player=A]:visible').waitFor();
    assert.equal(await panel.locator('#calibration-complete p:visible').count(),2);
    const profiles=await page.evaluate(()=>Object.fromEntries(window.__flockDebug.motion.controller.profiles));
    assert.equal(profiles.A.sign,-1); assert.equal(profiles.B.sign,1);
    assert.ok(profiles.B.dClose>profiles.A.dClose && profiles.B.dFar>profiles.A.dFar);
    await panel.locator('[data-language]').selectOption('zh-CN');
    assert.deepEqual(await panel.locator('#calibration-complete p').allTextContents(),['玩家A已完成校准','玩家B已完成校准']);
    await panel.locator('#contact-connect').click();
    await panel.locator('#contact-mode').selectOption('direct');
    await page.waitForFunction(() => window.__flockDebug.host.getContext().contactEnabled);
    const pulse = async channel => {
      await page.evaluate(async ch => {
        const device = window.__flockDebug.contact;
        device.simulateContact(true, ch);
        await new Promise(done => setTimeout(done, 100));
        device.simulateContact(false, ch);
      }, channel);
      await page.waitForTimeout(180);
    };
    const phase = () => page.evaluate(() => window.__flockDebug.host.getContext().phase);
    await setGloves(page, {midpointX:120, midpointY:40, angle:0, distance:0, hideGuide:true});
    await page.waitForFunction(() => window.__flockDebug.host.getSnapshot().feedback?.focusedBallId === 'repel');
    const levels = panel.locator('#contact-levels dd');
    await page.evaluate(() => window.__flockDebug.contact.simulateContact(true, 1));
    await panel.waitForFunction(() => document.querySelector('[data-contact-channel="1"] dd')?.textContent === '铜片已接触');
    assert.deepEqual(await levels.allTextContents(), ['铜片已分开','铜片已接触']);
    await page.evaluate(() => window.__flockDebug.contact.simulateContact(false, 1));
    await panel.waitForFunction(() => document.querySelector('[data-contact-channel="1"] dd')?.textContent === '铜片已分开');
    assert.equal(await phase(), 'select');
    await pulse(0); assert.equal(await phase(), 'adjust');
    await setGloves(page, {midpointX:160, midpointY:120, angle:0, distance:100, hideAnchor:false, hideGuide:false});
    await page.waitForTimeout(400);
    await pulse(1); assert.equal(await phase(), 'adjust');
    await pulse(0); assert.equal(await phase(), 'resolving');
    await page.evaluate(() => window.__flockDebug.contact.simulateContact(true, 1));
    await setGloves(page, {hideGuide:true, hideAnchor:true});
    await page.evaluate(() => window.__flockDebug.stepFrames(3000));
    await page.waitForFunction(() => window.__flockDebug.host.getContext().activePlayerId === 'B');
    await page.evaluate(() => window.__flockDebug.contact.simulateContact(false, 1));
    await page.waitForTimeout(400); assert.equal(await phase(), 'select');
    await setGloves(page, {midpointX:200, midpointY:40, angle:0, distance:0, hideAnchor:true, hideGuide:false});
    await page.waitForFunction(() => window.__flockDebug.host.getSnapshot().feedback?.focusedBallId === 'attract' && window.__flockDebug.host.getContext().contactEnabled);
    await pulse(0); assert.equal(await phase(), 'select');
    await pulse(1); assert.equal(await phase(), 'adjust');
    await setGloves(page, {midpointX:160, midpointY:120, angle:0, distance:100, hideAnchor:false, hideGuide:false});
    await page.waitForTimeout(400);
    await pulse(0); assert.equal(await phase(), 'adjust');
    await pulse(1); assert.equal(await phase(), 'resolving');
    await page.evaluate(() => window.__flockDebug.stepFrames(3000));
    record('Two independent copper channels: each player enters the shared camera, selects and throws; inactive taps and a held contact across turns do nothing');
    const reopened = page.waitForEvent('popup'); await panel.close();
    await page.waitForFunction(()=>!document.querySelector('#app').classList.contains('controls-detached'));
    await page.locator('#open-controls').click(); const next=await reopened;
    assert.equal(await next.locator('#calibration-complete p:visible').count(),2);
    assert.deepEqual(await page.evaluate(()=>Object.fromEntries(window.__flockDebug.motion.controller.profiles)),profiles);
    await next.locator('[data-language]').selectOption('en');
    await next.waitForFunction(() => document.querySelector('[data-contact-channel="1"] dd')?.textContent === 'Pads apart');
    await next.locator('#contact-disconnect').click();
    await next.waitForFunction(() => [...document.querySelectorAll('#contact-levels dd')].every(el => el.textContent === 'Not connected'));
    record('One connection shows independent A/D2 and B/D3 pad levels on inactive taps, window reopening, language change and disconnect');
    await next.locator('[data-role=mode]').selectOption('red-green');
    await next.waitForFunction(() => [...document.querySelectorAll('#calibration-complete p')].every(el => el.textContent.includes('default calibration')));
    assert.deepEqual(await page.evaluate(()=>window.__flockDebug.motion.preparation().saved),[]);
    record('Both profiles save independently, survive language/window changes, and completion badges clear when glove colors invalidate calibration');
    await context.close();
  }
  assert.deepEqual(errors,[]);
} finally {await writeFile(out+'/report.json',JSON.stringify({checks,errors},null,2));await browser.close();}
