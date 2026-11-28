import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const out = 'test-results/control-panel'; await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
const errors = [], checks = [];
context.on('page', p => p.on('pageerror', e => errors.push(e.message)));
const page = await context.newPage(); let panel;
const state = () => page.evaluate(() => window.__flockDebug.host.getSnapshot());
const record = text => { checks.push(text); console.log('PASS ' + text); };
try {
  await page.goto('http://127.0.0.1:4173/dev/game.html'); await page.locator('#start-game:not([disabled])').waitFor();
  assert.equal(await page.locator('#separate-windows').count(), 0);
  const opened = page.waitForEvent('popup'); await page.locator('#start-game').click(); panel = await opened; await panel.waitForLoadState();
  await panel.setViewportSize({ width: 500, height: 900 });
  const removed = ['.control-context','#deck-guide','#contact-focus','#player-actions','.step-indicator','#phase-kicker','#phase-title','#phase-description','#selection-reminder','.control-shot-context','#preview-note','#level-hint','#shot-action','#cancel-shot','.input-source','.controller-actions','.control-footer','.control-heading .eyebrow'];
  for (const language of ['zh-CN','en']) {
    const before = await state();
    await panel.locator('[data-language]').selectOption(language);
    await page.waitForTimeout(120);
    assert.deepEqual(await state(), before);
    assert.equal(await page.locator('html').getAttribute('lang'), language);
    assert.equal(await panel.locator('#control-deck').getAttribute('data-input'), 'keyboard');
    for (const selector of removed) assert.equal(await panel.locator(selector).isVisible(), false, selector);
    assert.equal(await panel.locator('#dock-controls').count(), 0);
    assert.equal(await panel.locator('.contact-panel').isVisible(), false);
    assert.equal(await panel.locator('#aim-range').isVisible(), true);
    assert.equal(await panel.locator('#power-range').isVisible(), true);
    assert.equal(await panel.locator('#landing-preview').isVisible(), true);
    assert.equal(await panel.locator('.control-heading h2').textContent(), language === 'en' ? 'Flight control' : '投掷控制台');
    assert.deepEqual(await page.locator('[data-input-source]').allTextContents(), language === 'en' ? ['Mouse & keys', 'Gloves'] : ['键鼠', '手套']);
    assert.deepEqual(await panel.locator('[data-input-source]').allTextContents(),await page.locator('[data-input-source]').allTextContents());
    assert.equal(await panel.locator('[data-input-source="keyboard"]').getAttribute('aria-pressed'),'true');
    const heading = await panel.locator('.control-heading').boundingBox(), modes = await panel.locator('.control-input-mode').boundingBox(), settings=await panel.locator('.control-panel').boundingBox();
    assert.ok(heading.y < 25 && heading.y + heading.height <= modes.y + 1 && modes.y+modes.height<=settings.y+1);
    const colors = await Promise.all([page,panel].map(p=>p.locator('[data-input-source="keyboard"]').evaluate(el=>getComputedStyle(el).backgroundColor)));
    assert.equal(colors[0],colors[1]);
    assert.equal(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await panel.screenshot({ path: out + '/controls-' + language + '.png', fullPage: true });
    await page.screenshot({ path: out + '/game-' + language + '.png' });
  }
  record('Chinese and English keyboard panels omit device/score blocks and place matching synchronized mode buttons below the title');
  await page.locator('#inventory [data-ball="normal"]').click();
  await panel.locator('#power-range').fill('68');
  assert.equal((await state()).context.previewShot.power01, .68);
  await panel.locator('#aim-range').fill('15');
  assert.equal((await state()).context.previewShot.aimDeg, 15);
  await panel.locator('#landing-preview').click(); assert.equal(await panel.locator('#landing-preview').getAttribute('aria-pressed'), 'true');
  const beforeClose = await state();
  await panel.close(); await page.waitForFunction(() => !document.querySelector('#app').classList.contains('controls-detached'));
  assert.equal(await page.locator('#control-deck').isVisible(), false);
  assert.deepEqual(await state(), beforeClose);
  const reopened = page.waitForEvent('popup'); await page.locator('#open-controls').click(); panel = await reopened; await panel.waitForLoadState();
  assert.equal(await panel.locator('#power-range').inputValue(), '68');
  assert.equal(await panel.locator('#landing-preview').getAttribute('aria-pressed'), 'true');
  await panel.locator('body').focus(); await panel.keyboard.press('Enter');
  assert.equal((await state()).context.phase, 'armed');
  await panel.keyboard.press('Space'); assert.equal((await state()).context.phase, 'resolving');
  for (const source of ['keyboard','motion']) for (const surface of [page,panel]) assert.equal(await surface.locator('[data-input-source="' + source + '"]').isDisabled(), true);
  await page.evaluate(() => { const {host,world} = window.__flockDebug, s = host.getSnapshot(); world.rollback(s.currentShotId); host.completeShot(s.context.sessionId,s.currentShotId,[]); });
  record('Sliders, prediction and keyboard lock/fire work; closing/reopening preserves the shot and never docks the panel');
  for (const language of ['en','zh-CN']) {
    await page.locator('[data-language]').selectOption(language);
    for (const [width,height] of [[1366,768],[390,844]]) {
      await page.setViewportSize({width,height}); await page.waitForTimeout(200);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      const mode = await page.locator('.input-mode-card').boundingBox(), rink = await page.locator('#game canvas').boundingBox();
      assert.ok(mode.x >= 0 && mode.x + mode.width <= rink.x + 1 && mode.y >= 0 && mode.y + mode.height <= height);
      await page.screenshot({path: out + '/game-' + language + '-' + width + '.png'});
    }
  }
  record('The mode selector fits in the left sidebar in both languages on laptop and phone layouts');
  await panel.close(); await page.waitForFunction(() => !document.querySelector('#app').classList.contains('controls-detached'));
  await page.evaluate(() => { window.open = () => null; });
  await page.locator('#open-controls').click(); await page.locator('#toast').filter({hasText:'请允许弹出窗口'}).waitFor();
  assert.equal(await page.locator('#control-deck').isVisible(), false);
  record('Blocked popups show a localized recovery message without exposing inline controls');
  assert.deepEqual(errors, []);
} catch (e) {
  errors.push(String(e)); await page.screenshot({path: out + '/failure.png', fullPage:true});
  if (panel && !panel.isClosed()) await panel.screenshot({path: out + '/panel-failure.png', fullPage:true});
  throw e;
} finally { await writeFile(out + '/report.json', JSON.stringify({checks,errors},null,2)); await browser.close(); }
