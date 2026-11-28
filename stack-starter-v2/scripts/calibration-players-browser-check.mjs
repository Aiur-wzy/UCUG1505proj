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
  const page = await context.newPage(); await page.goto('http://127.0.0.1:4173/dev/game.html');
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
    const profile = await page.evaluate(()=>window.__flockDebug.motion.controller.diagnostics.profileVersions);
    await panel.locator('[data-language]').selectOption('en');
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
    assert.equal(await panel.locator('[data-calibrated-player=A]').isVisible(),false);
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
    const reopened = page.waitForEvent('popup'); await panel.close();
    await page.waitForFunction(()=>!document.querySelector('#app').classList.contains('controls-detached'));
    await page.locator('#open-controls').click(); const next=await reopened;
    assert.equal(await next.locator('#calibration-complete p:visible').count(),2);
    assert.deepEqual(await page.evaluate(()=>Object.fromEntries(window.__flockDebug.motion.controller.profiles)),profiles);
    await next.locator('[data-role=mode]').selectOption('red-green');
    await next.locator('#calibration-complete').waitFor({state:'hidden'});
    assert.deepEqual(await page.evaluate(()=>window.__flockDebug.motion.preparation().saved),[]);
    record('Both profiles save independently, survive language/window changes, and completion badges clear when glove colors invalidate calibration');
    await context.close();
  }
  assert.deepEqual(errors,[]);
} finally {await writeFile(out+'/report.json',JSON.stringify({checks,errors},null,2));await browser.close();}
