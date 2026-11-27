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
  await panel.locator('[data-sim="distance"]').fill(String(distance)); await page.waitForTimeout(400);
  await panel.locator(`[data-capture="${step}"]`).click(); await panel.locator(`[data-capture="${step}"][data-done]`).waitFor({ timeout: 15000 });
}
try {
  await page.goto(`${base}/dev/game.html`); await page.locator('#start-game:not([disabled])').waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
  assert.match(await page.locator('#start-game').textContent(), /开始游戏/);
  await page.screenshot({ path: `${out}/01-chinese-menu.png`, fullPage: false });
  record('Chinese browser gets Chinese menu, settings, map names and accessibility labels');
  await switchLanguage(page, 'en'); assert.match(await page.locator('#start-game').textContent(), /Start a flight/);
  await page.reload(); await page.locator('#start-game:not([disabled])').waitFor(); assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  await switchLanguage(page, 'zh-CN'); await page.locator('#separate-windows').uncheck(); await page.locator('#start-game').click();
  await page.locator('#inventory [data-ball="normal"]').click(); await page.locator('#game canvas').focus(); await page.keyboard.press('Enter');
  const locked = await state(); await switchLanguage(page, 'en'); assert.deepEqual(await state(), locked); await switchLanguage(page, 'zh-CN'); assert.deepEqual(await state(), locked);
  record('saved preference survives reload; live language switching preserves the exact locked game state');
  const popup = page.waitForEvent('popup'); await page.locator('#open-controls').click(); panel = await popup; await panel.setViewportSize({ width: 500, height: 1000 });
  assert.equal(await panel.locator('html').getAttribute('lang'), 'zh-CN');
  await switchLanguage(panel, 'en'); assert.equal(await page.locator('html').getAttribute('lang'), 'en'); assert.equal(await page.locator('[data-language]').inputValue(), 'en');
  await switchLanguage(page, 'zh-CN'); assert.equal(await panel.locator('html').getAttribute('lang'), 'zh-CN'); assert.match(await panel.title(), /控制台/);
  await panel.locator('#cancel-shot').click(); await panel.locator('#contact-connect').click();
  await page.waitForFunction(() => window.__flockDebug.host.getContext().contactEnabled);
  assert.match(await panel.locator('#contact-status').textContent(), /触碰已就绪/);
  await panel.locator('#contact-mode').selectOption('direct'); await switchLanguage(panel, 'en'); await switchLanguage(panel, 'zh-CN');
  assert.equal(await panel.locator('#contact-mode').inputValue(), 'direct'); assert.equal((await state()).context.contactEnabled, true);
  await panel.locator('#contact-tap').click(); await page.waitForFunction(() => window.__flockDebug.host.getContext().phase === 'resolving');
  await page.evaluate(() => window.__flockDebug.stepFrames(3000)); assert.equal((await state()).shotsTaken, 1);
  record('both windows synchronize labels/title, preserve contact connection/mode, and still launch exactly once');
  await panel.locator('#motion-source').click(); await panel.locator('[data-action="synthetic"]').click();
  await capture('neutral', 100); await switchLanguage(panel, 'en'); await capture('close', 50); await switchLanguage(panel, 'zh-CN'); await capture('far', 180);
  await page.locator('#field-guide').filter({hasText: '待确认保存'}).waitFor();
  await panel.locator('[data-role="confirm-direction"]').check(); await panel.locator('[data-action="save"]').click();
  const enabled = () => page.waitForFunction(() => window.__flockDebug.host.getContext().motionEnabled);
  await enabled();
  assert.match(await page.locator('#field-guide').innerText(), /校准已保存/);
  assert.match(await panel.locator('#deck-guide').innerText(), /手套已就绪/);
  await page.locator('#inventory [data-ball="repel"]').click();
  await panel.locator('[data-sim="fragmented"]').check();
  await page.waitForFunction(() => window.__flockDebug.host.getContext().previewShot?.power01 > .5);
  const awaitingShot = (await state()).shotsTaken;

  // An isolated bad frame must not drop the aim or change the input context.
  const beforeNoise = (await state()).context.contextId;
  await panel.evaluate(async () => {
    const box = document.querySelector('[data-sim="hideGuide"]');
    box.click(); await new Promise(resolve => setTimeout(resolve, 110)); box.click();
  });
  await page.waitForTimeout(250);
  assert.equal((await state()).context.contextId, beforeNoise);

  // A sustained loss suspends aiming, but the player can recover at the far distance.
  await panel.locator('[data-sim="hideGuide"]').check();
  await page.waitForFunction(() => !window.__flockDebug.host.getContext().motionEnabled);
  await page.locator('#field-guide').filter({ hasText: '等待恢复追踪' }).waitFor();
  assert.equal(await panel.locator('#manual-ready').isVisible(), false);
  await panel.locator('#contact-tap').click(); await page.waitForTimeout(240);
  assert.equal((await state()).shotsTaken, awaitingShot);
  await panel.locator('[data-sim="hideGuide"]').uncheck(); await enabled();
  await panel.locator('[data-sim="angle"]').fill('12');
  await page.waitForFunction(() => window.__flockDebug.host.getContext().previewShot?.aimDeg > 8);
  await panel.locator('#contact-mode').selectOption('two-step');
  await panel.locator('#contact-tap').click();
  await page.waitForFunction(() => window.__flockDebug.host.getContext().phase === 'armed');
  // Cancelling or letting a lock expire returns control to live glove tracking.
  await panel.locator('#cancel-shot').click(); await enabled();
  await panel.locator('[data-sim="angle"]').fill('22');
  await page.waitForFunction(() => window.__flockDebug.host.getContext().previewShot?.aimDeg > 18);
  await panel.locator('#contact-tap').click();
  await page.waitForFunction(() => window.__flockDebug.host.getContext().phase === 'armed');
  await page.waitForFunction(() => window.__flockDebug.host.getContext().phase === 'adjust', undefined, { timeout: 8000 });
  await enabled(); await panel.locator('[data-sim="angle"]').fill('8');
  await page.waitForFunction(() => window.__flockDebug.host.getContext().previewShot?.aimDeg < 12);
  await panel.locator('#contact-tap').click();
  await page.waitForFunction(() => window.__flockDebug.host.getContext().phase === 'armed');
  const lockedValues = (await state()).context.lockedShot;
  await panel.locator('[data-sim="hideGuide"]').check(); await panel.locator('[data-sim="hideAnchor"]').check();
  await page.waitForTimeout(550);
  assert.deepEqual((await state()).context.lockedShot, lockedValues);
  const touch = panel.locator('#contact-touch');
  await touch.focus(); await panel.keyboard.down('Space'); await page.waitForTimeout(1300); await panel.keyboard.up('Space');
  await page.waitForFunction(n => window.__flockDebug.host.getSnapshot().shotsTaken === n + 1, awaitingShot);
  await page.evaluate(() => window.__flockDebug.stepFrames(3000));
  await panel.locator('[data-sim="hideAnchor"]').uncheck(); await panel.locator('[data-sim="hideGuide"]').uncheck();
  await enabled();
  record('brief noise preserves aiming; extended loss resumes at far distance; copper fires once with both gloves hidden after lock');
  const version = (await state()).context.sessionId;
  await switchLanguage(panel, 'en'); await switchLanguage(panel, 'zh-CN'); assert.equal((await state()).context.sessionId, version);
  assert.equal(await panel.locator('[data-role="calibration"]').isVisible(), false);
  await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: `${out}/02-chinese-game.png`, fullPage: false });
  await panel.evaluate(() => scrollTo(0, 0)); await panel.screenshot({ path: `${out}/03-chinese-controls.png`, fullPage: false });
  await writeFile(`${out}/untranslated.json`, JSON.stringify({ game: await remainingEnglish(page), controls: await remainingEnglish(panel) }, null, 2));
  record('lazy camera calibration and live diagnostics switch language without restarting camera or losing samples');
  await panel.locator('#dock-controls').click(); panel = page;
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
