import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { startSimulation, setGloves } from './glove-test-input.mjs';
const { chromium } = createRequire(import.meta.url)(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const out = 'test-results/power'; await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
const errors = [], checks = []; context.on('page', p => p.on('pageerror', e => errors.push(e.message)));
const page = await context.newPage(); let panel;
const state = () => page.evaluate(() => window.__flockDebug.host.getSnapshot());
const record = text => { checks.push(text); console.log('PASS ' + text); };
async function power(value) {
  await panel.locator('#power-range').evaluate((el, value) => { el.value = String(value); el.dispatchEvent(new Event('input', { bubbles: true })); }, value);
  await page.waitForFunction(value => document.querySelector('#rink-power-value').textContent === String(value), value);
  assert.equal(await page.locator('#rink-power').getAttribute('aria-valuenow'), String(value));
}
async function layout(name) {
  await page.waitForTimeout(250);
  const box = await page.evaluate(() => {
    const rect = s => document.querySelector(s).getBoundingClientRect().toJSON();
    return { card: rect('#rink-power'), rink: rect('#game canvas'), birds: rect('#inventory'), width: innerWidth, height: innerHeight,
      overflow: document.querySelector('#rink-power').scrollWidth > document.querySelector('#rink-power').clientWidth };
  });
  assert.ok(box.card.left >= box.rink.right - 1 && box.card.right <= box.width + 1 && box.card.top >= 0);
  assert.ok(box.card.bottom <= box.birds.top + 1, JSON.stringify(box));
  assert.equal(box.overflow, false); assert.ok(box.rink.bottom <= box.height + 1);
  await page.screenshot({ path: `${out}/${name}.png` });
}
try {
  await page.goto('http://127.0.0.1:4173/dev/game.html'); await page.locator('#start-game:not([disabled])').waitFor();
  const popup = page.waitForEvent('popup'); await page.locator('#start-game').click(); panel = await popup; await panel.waitForLoadState();
  assert.equal(await page.locator('#rink-power').isHidden(), true);
  await page.locator('#inventory [data-ball="normal"]').click(); await page.locator('#rink-power').waitFor();
  for (const value of [0, 42, 100, 42]) await power(value);
  await page.locator('#game canvas').focus(); await page.keyboard.press('ArrowUp');
  assert.equal(await page.locator('#rink-power-value').textContent(), '47');
  await page.keyboard.press('Enter'); assert.equal(await page.locator('#rink-power').getAttribute('data-locked'), 'true');
  assert.equal(await page.locator('#rink-power-lock').isVisible(),true);
  assert.equal(await page.locator('#turn-announcement').isHidden(),true);
  assert.equal(await page.locator('.notice-card[data-phase=armed]').count(),0);
  const locked = (await state()).context.lockedShot;
  await page.keyboard.press('ArrowUp'); assert.deepEqual((await state()).context.lockedShot, locked);
  assert.equal(await page.locator('#rink-power-value').textContent(), '47');
  await panel.locator('[data-language]').first().selectOption('en');
  assert.match(await page.locator('#rink-power').textContent(), /Power.*Locked/s);
  assert.deepEqual((await state()).context.lockedShot, locked);
  await page.locator('[data-language]').first().selectOption('zh-CN');
  await layout('locked');
  await page.locator('#game canvas').focus(); await page.keyboard.press('Escape'); await power(100);
  assert.equal(await page.locator('#rink-power-lock').isHidden(),true);
  for (const [width, height] of [[1440,900],[1366,768],[1024,768],[800,600],[390,844]]) {
    await page.setViewportSize({width,height}); await layout(`keyboard-${width}`);
    await page.locator('#game canvas').focus(); await page.keyboard.press('Enter');
    assert.equal(await page.locator('#rink-power-lock').isVisible(),true);
    assert.equal(await page.locator('#turn-announcement').isHidden(),true);
    await layout(`locked-${width}`);
    await page.keyboard.press('Escape'); assert.equal(await page.locator('#rink-power-lock').isHidden(),true);
  }
  await page.locator('#game canvas').focus(); await page.keyboard.press('Enter');
  await page.waitForFunction(()=>window.__flockDebug.host.getContext().phase==='adjust',undefined,{timeout:8000});
  assert.equal(await page.locator('#rink-power-lock').isHidden(),true);
  await page.setViewportSize({width:1440,height:900}); await page.locator('#fullscreen').click();
  await page.waitForFunction(()=>document.fullscreenElement); await layout('fullscreen'); await page.locator('#fullscreen').click();
  await page.locator('#pause').click(); assert.equal(await page.locator('#rink-power').isHidden(),true);
  await page.locator('#pause-overlay [data-action="pause"]').click(); assert.equal(await page.locator('#rink-power-value').textContent(),'100');
  await page.locator('#game canvas').focus(); await page.keyboard.press('Enter'); await page.keyboard.press('Space');
  assert.equal((await state()).context.phase,'resolving'); assert.equal(await page.locator('#rink-power').isHidden(),true);
  await page.evaluate(()=>{const {host,world}=window.__flockDebug,s=host.getSnapshot();world.rollback(s.currentShotId);host.completeShot(s.context.sessionId,s.currentShotId,[]);});
  assert.equal(await page.locator('#rink-power').isHidden(),true);
  record('Power follows control sliders and keyboard, preserves the locked shot across languages, and hides outside aiming');
  record('The power card stays above the birds and outside the full rink on desktop, mobile and fullscreen');
  record('Lock status appears only on the right, remains visible while armed, and clears on cancel, timeout, pause and launch');
  await page.evaluate(() => window.__flockDebug.host.requestCalibration()); await startSimulation(page);
  await page.locator('#rink-power-calibration').waitFor();
  assert.equal(await page.locator('#rink-power').getAttribute('aria-valuenow'),null);
  assert.equal(await page.locator('#rink-power .power-card-value').isVisible(),false);
  await page.locator('#turn-announcement').waitFor({state:'hidden'});
  for (const lang of ['en','zh-CN']) {
    await panel.locator('[data-language]').first().selectOption(lang);
    await page.locator('#rink-camera[data-live=true]').waitFor();
    assert.equal(await page.locator('#rink-power-calibration').textContent(),lang === 'en' ? 'Calibrate in controls' : '请在控制台完成校准');
    const fonts = await page.locator('#rink-camera').evaluate(el => ['header strong','#rink-camera-source','#rink-camera-status'].map(q => parseFloat(getComputedStyle(el.querySelector(q)).fontSize)));
    assert.deepEqual(fonts,[13,12,15]);
    await page.screenshot({path:`${out}/calibration-${lang}.png`});
  }
  for (const [step,distance] of [['neutral',100],['close',50],['far',180]]) {
    await setGloves(page,{distance}); await page.waitForTimeout(400);
    await panel.locator(`[data-capture=${step}]`).click(); await panel.locator(`[data-capture=${step}][data-done]`).waitFor({timeout:15000});
  }
  await panel.locator('[data-role=confirm-direction]').check(); await panel.locator('[data-action=save]').click();
  await page.waitForFunction(() => window.__flockDebug.host.getContext().motionEnabled);
  await setGloves(page,{distance:50,midpointX:120,midpointY:45});
  await page.waitForFunction(() => window.__flockDebug.host.getContext().phase === 'adjust');
  await setGloves(page,{distance:140,angle:15,midpointX:160,midpointY:130});
  await page.waitForFunction(() => window.__flockDebug.host.getContext().previewShot.power01 > .45);
  await page.waitForFunction(() => Number(document.querySelector('#rink-power-value').textContent) === Math.round(window.__flockDebug.host.getContext().previewShot.power01*100));
  assert.equal(await page.locator('#rink-power').isVisible(),true);
  await page.evaluate(() => { const {host}=window.__flockDebug;host.submit(host.command('ARM_SHOT',{})); });
  const gloveLocked = (await state()).context.lockedShot;
  assert.equal(await page.locator('#rink-power-value').textContent(),String(Math.round(gloveLocked.power01*100)));
  await setGloves(page,{distance:70,angle:-20});
  assert.deepEqual((await state()).context.lockedShot,gloveLocked);
  for (const lang of ['en','zh-CN']) {
    await panel.locator('[data-language]').first().selectOption(lang);
    await layout(`gloves-${lang}`);
  }
  await page.evaluate(() => { const {host}=window.__flockDebug;host.submit(host.command('CANCEL_SHOT',{})); });
  for (const [width,height] of [[1366,768],[800,600],[390,844]]) {
    await page.setViewportSize({width,height}); await layout(`gloves-${width}`);
  }
  record('Real glove calibration shows a readable bilingual reminder, then hand distance drives visible power; locking freezes it across languages and viewport sizes');
  assert.deepEqual(errors, []);
} catch (e) { errors.push(String(e)); await page.screenshot({ path: `${out}/failure.png`, fullPage: true }); throw e; }
finally { await writeFile(`${out}/report.json`, JSON.stringify({checks, errors},null,2)); await browser.close(); }
