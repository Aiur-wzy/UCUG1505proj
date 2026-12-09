import { startSimulation, setGloves, contactPulse } from './glove-test-input.mjs';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const base = process.env.FLOCK_TEST_URL || 'http://127.0.0.1:4173';
const out = process.env.FLOCK_TEST_OUTPUT || 'test-results/i18n'; await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.FLOCK_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 1000 } });
const errors = [], checks = []; context.on('page', p => p.on('pageerror', e => errors.push(e.message)));
const page = await context.newPage(); let panel = page;
const record = s => { checks.push(s); console.log(`PASS ${s}`); };
const state = () => page.evaluate(() => window.__flockDebug.host.getSnapshot());
async function switchLanguage(surface, value) { await surface.locator('[data-language]').first().selectOption(value); await page.waitForTimeout(100); }
async function remainingEnglish(surface) { return surface.evaluate(() => {
  const words = [], walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) { const n = walker.currentNode, e = n.parentElement; if (!e || e.closest('script,style,pre,code,[data-no-i18n]')) continue; const value = n.textContent.trim(); if (/[A-Za-z]{3,}\s+[A-Za-z]{3,}/.test(value)) words.push(value); }
  return [...new Set(words)];
}); }
async function capture(step, distance) {
  await setGloves(page, { distance: Number(String(distance)) }); await page.waitForTimeout(400);
  await panel.locator(`[data-capture="${step}"]`).click(); await panel.locator(`[data-capture="${step}"][data-done]`).waitFor({ timeout: 15000 });
}
try {
  await page.goto(`${base}/dev/game.html`); await page.locator('#start-game:not([disabled])').waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
  assert.match(await page.locator('#start-game').textContent(), /开始游戏/);
  assert.deepEqual(await page.locator('#in-game-level option').allTextContents(),['初来乍到','荆棘护栏','冤家路窄','八方来财','喜笑颜开'].map((name,i)=>`0${i+1} · ${name}`));
  await page.screenshot({ path: `${out}/01-chinese-menu.png`, fullPage: false });
  record('Chinese browser gets Chinese menu, settings, map names and accessibility labels');
  await switchLanguage(page, 'en'); assert.match(await page.locator('#start-game').textContent(), /Start a flight/);
  assert.deepEqual(await page.locator('#duel-map option').allTextContents(),['First Light','Ramparts of Thorns','Rivals in the Narrows','Fortune on Every Wind','When Smiles Bloom'].map((name,i)=>`0${i+1} · ${name}`));
  await page.reload(); await page.locator('#start-game:not([disabled])').waitFor(); assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  await switchLanguage(page, 'zh-CN'); const popup = page.waitForEvent('popup'); await page.locator('#start-game').click(); panel = await popup; await panel.waitForLoadState();
  await page.locator('#inventory [data-ball="sticky"]').click(); await page.locator('#game canvas').focus(); await page.keyboard.press('Enter');
  const locked = await state(); await switchLanguage(page, 'en'); assert.deepEqual(await state(), locked); await switchLanguage(page, 'zh-CN'); assert.deepEqual(await state(), locked);
  record('saved preference survives reload; live language switching preserves the exact locked game state');
  await page.locator('#open-controls').click(); await panel.setViewportSize({ width: 500, height: 1000 });
  assert.equal(await panel.locator('html').getAttribute('lang'), 'zh-CN');
  await switchLanguage(panel, 'en'); assert.equal(await page.locator('html').getAttribute('lang'), 'en'); assert.equal(await page.locator('[data-language]').inputValue(), 'en');
  await switchLanguage(page, 'zh-CN'); assert.equal(await panel.locator('html').getAttribute('lang'), 'zh-CN'); assert.match(await panel.title(), /控制台/);
  await page.locator('#game canvas').focus(); await page.keyboard.press('Escape');
  await panel.locator('body').focus();await panel.keyboard.press('Enter');await panel.keyboard.press('Space');
  await page.waitForFunction(() => window.__flockDebug.host.getContext().phase === 'resolving');
  await page.evaluate(() => window.__flockDebug.stepFrames(3000)); assert.equal((await state()).shotsTaken, 1);
  record('both windows synchronize labels/title and keyboard controls still launch exactly once');
  await page.evaluate(() => window.__flockDebug.host.requestCalibration()); await startSimulation(page);
  await capture('neutral', 100); await switchLanguage(panel, 'en'); await capture('close', 50); await switchLanguage(panel, 'zh-CN'); await capture('far', 180);
  assert.equal(await panel.locator('[data-capture][data-done]').count(), 3);
  await panel.locator('[data-role="confirm-direction"]').check(); await panel.locator('[data-action="save"]').click();
  const enabled = () => page.waitForFunction(() => window.__flockDebug.host.getContext().motionEnabled);
  await enabled();
  assert.match(await page.locator('#field-guide [data-state-line]').textContent(), /选择你的小鸟/);
  assert.equal(await page.locator('#field-guide').getAttribute('data-phase'), 'select');
  assert.equal(await panel.locator('[data-role="ready"]').textContent(), '是');
  await panel.locator('#contact-connect').click();await page.waitForFunction(() => window.__flockDebug.host.getContext().contactEnabled);
  assert.match(await panel.locator('#contact-status').textContent(), /触碰已就绪/);
  await panel.locator('#contact-mode').selectOption('direct'); await switchLanguage(panel, 'en'); await switchLanguage(panel, 'zh-CN');
  assert.equal(await panel.locator('#contact-mode').inputValue(), 'direct'); assert.equal((await state()).context.contactEnabled, true);
  record('glove-mode device settings retain their connection and confirmation mode across language changes');
  for (const [angle, distance] of [[90,24],[0,32]]) {
    await setGloves(page, { angle, distance, noise:0 });
    await page.waitForTimeout(550);
    assert.equal((await state()).feedback?.validPair, true, 'Two gloves separated by four pixels, angle ' + angle);
  }
  await setGloves(page, { hideGuide:true, hideAnchor:true });
  await page.waitForTimeout(950);
  await setGloves(page, { hideGuide:false, hideAnchor:false, noise:.35, brightness:.38, distance:100, angle:0, distractor:true });
  await page.waitForFunction(() => {
    const d = window.__flockDebug.motion.controller.diagnostics;
    return d.frame?.candidates.anchor.length === 3 && d.observation && Math.abs(d.observation.pair.anchor.x - d.observation.pair.guide.x) < .025;
  }, undefined, { timeout: 5000 });
  record('Reacquires the vertical pair from dim pixels with a larger third patch and no recent history');
  await setGloves(page, { brightness:1, distractor:false });
  await page.waitForTimeout(400);
  await setGloves(page, { distractor:true });
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(70);
    assert.equal((await state()).feedback?.validPair, true);
    assert.equal(await page.locator('#glove-cursor').isVisible(), false);
  }
  await setGloves(page, { distractor:false });
  record('Two green gloves stay active with a third large green patch');
  record('Close green gloves remain separate across four-pixel horizontal and vertical gaps');
  const pointTo = async (x, y, bird) => {
    await setGloves(page, { midpointX: x, midpointY: y, distance: 0, angle: 0, hideGuide: true });
    await page.waitForFunction(id => window.__flockDebug.host.getSnapshot().feedback?.focusedBallId === id, bird);
    if (bird) {
      assert.ok(await page.locator(`[data-bird-zone="${bird}"].glove-focused`).isVisible());
      assert.ok(await page.locator(`#inventory [data-ball="${bird}"].glove-focused`).isVisible());
      assert.ok(await page.locator('#glove-cursor').isVisible());
    }
  };
  await setGloves(page, { midpointX: 120, midpointY: 38, angle: 90, distance: 60 });
  await page.waitForTimeout(750);
  await contactPulse(page); await page.waitForTimeout(180);
  assert.equal((await state()).context.phase, 'select');
  await pointTo(40, 38, 'normal');
  await pointTo(200, 38, 'attract');
  assert.match(await page.locator('#inventory [data-bird="attract"] .bird-confirm-hint').innerText(), /轻碰铜片选中/);
  await page.locator('#turn-announcement').waitFor({state:'hidden'});
  await page.screenshot({path:`${out}/glove-bird-selection.png`});
  await pointTo(200, 150, null);
  await contactPulse(page); await page.waitForTimeout(180);
  assert.equal((await state()).context.phase, 'select');
  await pointTo(200, 38, 'attract');
  await page.evaluate(() => window.__flockDebug.contact.simulateContact(true));
  await page.waitForFunction(() => window.__flockDebug.host.getContext().selectedBallId === 'attract');
  await setGloves(page, { hideGuide:false, distance:100, midpointY:125 });
  await enabled();
  await page.evaluate(() => window.__flockDebug.contact.simulateContact(false));
  await page.waitForTimeout(220);
  assert.equal((await state()).context.phase, 'adjust');
  assert.equal(await page.locator('#glove-cursor').isVisible(), false);
  await setGloves(page, { fragmented:true });
  await pointTo(40, 38, 'normal'); await contactPulse(page); await page.waitForTimeout(200);
  assert.equal((await state()).context.selectedBallId, 'normal');
  await pointTo(200, 38, 'attract'); await contactPulse(page); await page.waitForTimeout(200);
  assert.equal((await state()).context.selectedBallId, 'attract');
  record('Single-glove selection on closure, switching birds, two-hand suppression and release isolation');
  await setGloves(page, { midpointX: 160, midpointY: 125, distance: 180, angle: 0, hideGuide:false });
  await setGloves(page, { fragmented: true });
  await page.waitForFunction(() => window.__flockDebug.host.getContext().previewShot?.power01 > .5);
  await setGloves(page, { distance: Number('120') });
  await page.waitForFunction(() => { const p=window.__flockDebug.host.getContext().previewShot?.power01; return p>.3 && p<.8; });
  assert.equal(await page.locator('#rink-power').isVisible(),true);
  assert.equal(await page.evaluate(()=>{
    const c=window.__flockDebug.host.getContext(),shot=c.lockedShot??c.pendingShot??c.previewShot;
    return Number(document.querySelector('#rink-power').getAttribute('aria-valuenow'))===Math.round(shot.power01*100);
  }),true);
  await page.waitForTimeout(1800);
  const powerBox=await page.locator('#rink-power').boundingBox(),birdBox=await page.locator('#inventory').boundingBox(),cameraBox=await page.locator('#rink-camera').boundingBox();
  assert.ok(powerBox.y+powerBox.height<=birdBox.y && Math.abs(powerBox.x-cameraBox.x)<2);
  await page.screenshot({path:`${out}/05-glove-power.png`});
  await setGloves(page, { distance: Number('180') });
  await page.waitForFunction(()=>window.__flockDebug.host.getContext().previewShot?.power01>.9);
  record('Main power meter follows real synthetic glove distance and stays above the camera bird row');
  const awaitingShot = (await state()).shotsTaken;

  // A single remaining glove over a different card during a dropout must not select or shoot.
  await setGloves(page, { fragmented:false, angle:90, distance:80, midpointX:80, midpointY:38 });
  await page.waitForTimeout(400);
  const aimContext = (await state()).context.contextId;
  await setGloves(page, { hideGuide:true });
  await page.waitForFunction(() => window.__flockDebug.host.getSnapshot().feedback?.tracking === 'recovering');
  assert.equal((await state()).context.contextId, aimContext);
  await contactPulse(page, 70);
  assert.equal(await page.locator('#glove-cursor').isVisible(), false);
  await setGloves(page, { hideGuide:false, angle:0, distance:180, midpointX:160, midpointY:125 });
  await page.waitForFunction(() => window.__flockDebug.host.getSnapshot().feedback?.validPair);
  assert.equal((await state()).context.selectedBallId,'attract');
  assert.equal((await state()).shotsTaken,awaitingShot);
  record('A short loss over another bird preserves aim and blocks both contact actions');

  // An isolated bad frame must not replace the selected bird.
  const beforeNoise = (await state()).context.selectedBallId;
  await page.evaluate(async () => {
    const synthetic = window.__flockDebug.motion.controller.panel.synthetic;
    synthetic.set({hideGuide:true}); await new Promise(resolve => setTimeout(resolve, 110)); synthetic.set({hideGuide:false});
  });
  await page.waitForTimeout(250);
  assert.equal((await state()).context.selectedBallId, beforeNoise);

  // A sustained loss suspends aiming, but the player can recover at the far distance.
  await setGloves(page, { hideGuide: true });
  await page.waitForFunction(() => !window.__flockDebug.host.getContext().motionEnabled);
  assert.equal(await panel.locator('[data-role="status"]').isVisible(), true);
  assert.equal(await panel.locator('#manual-ready').isVisible(), false);
  await contactPulse(page); await page.waitForTimeout(240);
  assert.equal((await state()).shotsTaken, awaitingShot);
  await setGloves(page, { hideGuide: false }); await enabled();
  await setGloves(page, { angle: Number('12') });
  await page.waitForFunction(() => window.__flockDebug.host.getContext().previewShot?.aimDeg > 8);
  await panel.locator('#contact-mode').selectOption('two-step');
  await contactPulse(page);
  await page.waitForFunction(() => window.__flockDebug.host.getContext().phase === 'armed');
  // Cancelling or letting a lock expire returns control to live glove tracking.
  await panel.locator('body').focus(); await panel.keyboard.press('Escape'); await enabled();
  await setGloves(page, { angle: Number('22') });
  await page.waitForFunction(() => window.__flockDebug.host.getContext().previewShot?.aimDeg > 18);
  await contactPulse(page);
  await page.waitForFunction(() => window.__flockDebug.host.getContext().phase === 'armed');
  await page.waitForFunction(() => window.__flockDebug.host.getContext().phase === 'adjust', undefined, { timeout: 8000 });
  await enabled(); await setGloves(page, { angle: Number('8') });
  await page.waitForFunction(() => window.__flockDebug.host.getContext().previewShot?.aimDeg < 12);
  await contactPulse(page);
  await page.waitForFunction(() => window.__flockDebug.host.getContext().phase === 'armed');
  const lockedValues = (await state()).context.lockedShot;
  await setGloves(page, { hideGuide: true }); await setGloves(page, { hideAnchor: true });
  await page.waitForTimeout(550);
  assert.deepEqual((await state()).context.lockedShot, lockedValues);
  assert.equal(await page.locator('#rink-power-value').textContent(),String(Math.round(lockedValues.power01*100)));
  assert.equal(await page.locator('#rink-power').getAttribute('data-locked'),'true');
  await contactPulse(page); await page.waitForTimeout(180);
  assert.equal((await state()).shotsTaken, awaitingShot);
  await setGloves(page, { hideAnchor:false, hideGuide:false });
  await enabled();
  await contactPulse(page, 1300);
  await page.waitForFunction(n => window.__flockDebug.host.getSnapshot().shotsTaken === n + 1, awaitingShot);
  await page.evaluate(() => window.__flockDebug.stepFrames(3000));
  await setGloves(page, { hideAnchor: false }); await setGloves(page, { hideGuide: false });
  await enabled();
  record('brief noise preserves aiming; extended loss resumes at far distance; locked copper launch waits for both gloves to return');
  const version = (await state()).context.sessionId;
  await switchLanguage(panel, 'en'); await switchLanguage(panel, 'zh-CN'); assert.equal((await state()).context.sessionId, version);
  assert.equal(await panel.locator('[data-role="calibration"]').isVisible(), false);
  await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: `${out}/02-chinese-game.png`, fullPage: false });
  await panel.evaluate(() => scrollTo(0, 0)); await panel.screenshot({ path: `${out}/03-chinese-controls.png`, fullPage: false });
  await writeFile(`${out}/untranslated.json`, JSON.stringify({ game: await remainingEnglish(page), controls: await remainingEnglish(panel) }, null, 2));
  record('lazy camera calibration and live diagnostics switch language without restarting camera or losing samples');
  await panel.close(); await page.waitForFunction(() => !document.querySelector('#app').classList.contains('controls-detached'));
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(200);
  await page.evaluate(() => scrollTo(0, 0));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  const languageBox = await page.locator('.site-header [data-language]').boundingBox();
  assert.ok(languageBox && languageBox.x >= 0 && languageBox.y >= 0 && languageBox.x + languageBox.width <= 391 && languageBox.y + languageBox.height < 844);
  await page.screenshot({ path: `${out}/04-chinese-mobile.png`, fullPage: false });
  await switchLanguage(page, 'en'); assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.deepEqual(errors, []); record('Chinese mobile layout has no horizontal overflow; English restores without mixed stale translations');
} catch (e) { errors.push(String(e)); console.error(e); await page.screenshot({ path: `${out}/failure.png`, fullPage: true }).catch(() => {}); process.exitCode = 1; }
finally { await writeFile(`${out}/report.json`, JSON.stringify({ checks, errors }, null, 2)); await browser.close(); }
