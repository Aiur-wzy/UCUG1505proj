/** Exercise the actual two-window UI and shared host in a fresh browser profile. */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const base = process.env.FLOCK_TEST_URL || 'http://127.0.0.1:5173';
const output = path.resolve(process.env.FLOCK_TEST_OUTPUT || 'test-results/ui-browser');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.FLOCK_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 1000 } });
const checks = [], errors = [];
context.on('page', surface => {
  surface.on('pageerror', error => errors.push(error.message));
  surface.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  surface.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
});
const page = await context.newPage();
let panel;
const record = name => { checks.push(name); console.log(`PASS ${name}`); };
const phase = value => page.waitForFunction(value => document.querySelector('#game canvas')?.dataset.phase === value, value);
const open = async () => {
  const opened = page.waitForEvent('popup'); await page.locator('#open-controls').click();
  panel = await opened; await panel.waitForLoadState(); await panel.setViewportSize({ width: 500, height: 1000 });
  await panel.locator('#control-deck').waitFor(); return panel;
};
const screenshot = async (surface, name) => surface.screenshot({ path: path.join(output, name), fullPage: true });
const english = async surface => {
  const content = await surface.evaluate(() => {
    const copy = document.body.cloneNode(true); copy.querySelectorAll('[data-no-i18n]').forEach(el => el.remove());
    return { lang: document.documentElement.lang, text: copy.textContent,
      labels: Array.from(document.querySelectorAll('[aria-label],[title],[placeholder]'), node => [node.getAttribute('aria-label'), node.getAttribute('title'), node.getAttribute('placeholder')].join(' ')).join(' ') };
  });
  assert.equal(content.lang, 'en'); assert.equal(/\p{Script=Han}/u.test(content.text + content.labels), false);
};
const geometry = async () => {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const data = await page.evaluate(() => {
    const canvas = document.querySelector('#game canvas');
    const field = canvas.getBoundingClientRect();
    const cards = Array.from(document.querySelectorAll('#inventory [data-ball]'), element => element.getBoundingClientRect().toJSON());
    const metrics = Array.from(document.querySelectorAll('.score-metric:not([hidden])'), element => element.getBoundingClientRect().toJSON());
    const counts = Array.from(document.querySelectorAll('#inventory .bird-count'), element => ({ badge: element.getBoundingClientRect().toJSON(), model: element.parentElement.getBoundingClientRect().toJSON() }));
    return { width: canvas.width, height: canvas.height, field: field.toJSON(), cards, metrics, counts, viewport: { width: innerWidth, height: innerHeight } };
  });
  assert.equal(data.width / data.height, 2 / 3);
  assert.ok(Math.abs(data.field.width / data.field.height - 2 / 3) < 0.002);
  assert.ok(data.field.top >= 0 && data.field.bottom <= data.viewport.height, JSON.stringify(data));
  assert.ok(data.field.left >= 0 && data.field.right <= data.viewport.width);
  assert.equal(data.cards.length, 4);
  for (let i = 0; i < data.metrics.length; i++) {
    assert.ok(data.metrics[i].left >= 0 && data.metrics[i].right <= data.viewport.width);
    if (i) assert.ok(data.metrics[i].left >= data.metrics[i - 1].right && Math.abs(data.metrics[i].top - data.metrics[0].top) < 1);
  }
  assert.ok(data.cards[0].left > data.field.right);
  for (let i = 0; i < 4; i++) {
    assert.ok(Math.abs(data.cards[i].left - data.cards[0].left) < 1, 'Four birds stay in one vertical column');
    assert.ok(data.cards[i].right <= data.viewport.width);
    assert.ok(data.cards[i].top >= 0 && data.cards[i].bottom <= data.viewport.height);
    if (i) assert.ok(data.cards[i].top >= data.cards[i - 1].bottom);
    const { badge, model } = data.counts[i];
    assert.ok(badge.width > 0 && badge.left >= model.left + model.width / 2 - 8);
    assert.ok(badge.top > model.top + model.height / 2 && badge.right <= data.cards[i].right && badge.bottom <= data.cards[i].bottom);
  }
};
try {
  await page.goto(base); await page.locator('#start-game:not([disabled])').waitFor();
  await screenshot(page, '01-menu.png');
  const opened = page.waitForEvent('popup'); await page.locator('#start-game').click();
  panel = await opened; await panel.waitForLoadState(); await panel.setViewportSize({ width: 500, height: 1000 });
  await page.locator('#inventory [data-ball="normal"]').waitFor();
  assert.equal(await page.locator('#control-deck').count(), 0);
  assert.equal(await panel.locator('#game').count(), 0);
  assert.equal(await page.locator('#game canvas').count(), 1);
  assert.equal(await page.locator('#inventory [data-ball]').count(), 4);
  assert.equal(await panel.locator('#inventory [data-ball]').count(), 0);
  assert.equal(await panel.locator('#control-deck').evaluate(el => getComputedStyle(el).borderRadius), '16px');
  record('desktop keeps four birds on the right of one game world, with separate controls');
  assert.equal(await page.locator('.player-summary,#provisional-score').count(), 0);
  assert.equal(await page.locator('#goal-value').innerText(), '6 pts');
  assert.equal(await page.locator('#current-score').innerText(), '0 pts');
  assert.deepEqual(await page.locator('.scoreboard .metric-label').allTextContents(), ['Target', 'Current score', 'Throws']);
  await screenshot(page, '02-game.png'); await screenshot(panel, '03-controls.png');
  await english(page); await english(panel);
  for (const viewport of [{ width: 1920, height: 1080 }, { width: 1440, height: 900 }, { width: 1366, height: 768 }, { width: 1280, height: 600 }, { width: 1024, height: 768 }, { width: 800, height: 600 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport); await page.evaluate(() => scrollTo(0, 0)); await geometry();
    await screenshot(page, `rink-${viewport.width}x${viewport.height}.png`);
    for (const id of ['normal', 'repel', 'attract', 'sticky']) {
      await page.locator(`#inventory [data-ball="${id}"]`).hover();
      const bounds = await page.locator(`#bird-info-${id}`).boundingBox();
      assert.ok(bounds && bounds.x + bounds.width <= viewport.width && bounds.y >= 0 && bounds.y + bounds.height <= viewport.height, JSON.stringify({ viewport, bounds }));
      const arena = await page.locator('.arena-wrap').boundingBox();
      assert.ok(bounds.y >= arena.y && bounds.y + bounds.height <= arena.y + arena.height, 'The whole bubble is visible inside the arena');
    }
    await screenshot(page, `ability-${viewport.width}x${viewport.height}.png`);
    await page.mouse.move(0, 0);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  record('the portrait rink (height:width = 3:2) fits seven viewport sizes; four birds and ability bubbles stay on screen to its right; all text and labels are English');

  assert.equal(await page.locator('.selection-heading,.selection-help').count(), 0);
  for (const [id, name, ability] of [['normal', 'Sunny', 'steady glide'], ['repel', 'Puff', 'away'], ['attract', 'Orbit', 'closer'], ['sticky', 'Peach', 'contact']]) {
    const card = page.locator(`#inventory [data-ball="${id}"]`), bubble = page.locator(`#bird-info-${id}`);
    assert.equal((await card.locator('strong').innerText()).trim(), name);
    assert.equal(await card.locator('.bird-count').innerText(), '1×');
    await card.hover(); await bubble.waitFor({ state: 'visible' });
    assert.match(await bubble.textContent(), new RegExp(ability));
    const cardBox = await card.boundingBox(), bubbleBox = await bubble.boundingBox();
    assert.ok(bubbleBox.x > cardBox.x + cardBox.width);
    assert.equal(await page.locator('.bird-tooltip:visible').count(), 1);
    await bubble.hover(); assert.equal(await bubble.isVisible(), true);
    await page.mouse.move(0, 0); await bubble.waitFor({ state: 'hidden' });
    await card.focus(); await bubble.waitFor({ state: 'visible' });
    await page.keyboard.press('Escape'); await bubble.waitFor({ state: 'hidden' });
    await card.evaluate(element => element.blur());
  }
  record('bird models, names and visible lower-right counts fit every viewport; mouse and keyboard reveal one right-side ability bubble');

  await page.locator('#inventory [data-ball="normal"]').click(); await phase('adjust');
  assert.equal(await page.locator('.stage-brief,.arena-flow-steps,#arena-shot').count(), 0);
  await panel.locator('#aim-range').fill('32'); await panel.locator('#power-range').fill('100');
  assert.equal(await panel.locator('#aim-value').textContent(), '+32°');
  assert.equal(await panel.locator('#power-value').textContent(), '100%');
  assert.doesNotMatch(await page.locator('.arena-column').innerText(), /[°%]/);
  assert.equal(await page.locator('#aim-value,#power-value,#lock-countdown').count(), 0);
  record('instruction sidebar removed; exact angle, power and countdown live only in detached controls');
  await panel.locator('#aim-range').fill('12'); await panel.locator('#power-range').fill('15');
  await panel.locator('#power-range').focus(); await panel.keyboard.press('Enter'); await phase('adjust');
  await panel.locator('#shot-action').click(); await phase('armed');
  const locked = await page.locator('#game canvas').getAttribute('data-aim');
  await panel.keyboard.press('ArrowRight');
  assert.equal(await page.locator('#game canvas').getAttribute('data-aim'), locked);
  assert.match(await panel.locator('#phase-title').textContent(), /Locked/);
  await panel.keyboard.press('Escape'); await phase('adjust');
  await panel.keyboard.press('Enter'); await phase('armed');
  await panel.waitForFunction(() => document.querySelector('#lock-countdown').textContent.includes('s to launch'));
  await phase('adjust');
  assert.match(await panel.locator('#control-notice').textContent(), /Lock timed out/);
  record('popup ranges, keyboard focus isolation, frozen lock, cancel and visible timeout agree with the game');

  await panel.keyboard.press('Enter'); await panel.keyboard.press('Space');
  await phase('resolving'); assert.match(await panel.locator('#phase-title').textContent(), /glide/);
  assert.equal(await page.locator('#inventory [data-ball="normal"] .bird-count').innerText(), '0×');
  await phase('select'); assert.equal(await page.locator('#game canvas').getAttribute('data-balls'), '1');
  assert.equal(await page.locator('#inventory [data-ball="normal"]').isDisabled(), true);
  const score = await page.locator('#current-score').innerText();
  assert.ok(parseInt(score) > 0);
  assert.equal(await panel.locator('#control-score').innerText(), `Current ${score}`);
  assert.equal(await page.locator('#current-score').getAttribute('aria-busy'), 'false');
  await screenshot(page, 'scoreboard-after-landing.png');
  record('scoreboard replaces team summaries with Target, Current score and Throws; settled score matches detached controls');
  record('one popup keyboard fire consumes one bird and completes a real-time physics throw');

  await panel.locator('#control-pause').click(); await page.locator('#pause-overlay').waitFor();
  assert.equal(await page.locator('#inventory [data-ball="repel"]').isDisabled(), true);
  await panel.locator('#control-pause').click(); await page.locator('#pause-overlay').waitFor({ state: 'hidden' });
  await page.locator('#inventory [data-ball="repel"]').click(); await panel.keyboard.press('Enter'); await phase('armed');
  await panel.locator('#dock-controls').click();
  await page.locator('#control-deck').waitFor(); await phase('armed');
  assert.equal(panel.isClosed(), true);
  await page.locator('#cancel-shot').click();
  record('pause/resume works across windows; docking preserves the same armed shot');
  for (let i = 0; i < 2; i++) {
    await open(); await panel.close(); await page.locator('#control-deck').waitFor();
    assert.equal(await page.locator('#game canvas').getAttribute('data-balls'), '1');
  }
  await open(); await panel.reload(); await page.locator('#control-deck').waitFor();
  record('repeated close/reopen and control-window reload restore controls without resetting inventory');

  await page.evaluate(() => { window.__savedOpen = window.open; window.open = () => null; });
  await page.locator('#open-controls').click();
  assert.equal(await page.locator('#control-deck').count(), 1);
  assert.match(await page.locator('#toast').textContent(), /blocked/);
  await page.evaluate(() => { window.open = window.__savedOpen; delete window.__savedOpen; });
  record('blocked popups keep usable controls in the main window and show an explanation');

  await open(); await page.locator('#fullscreen').click();
  await page.waitForFunction(() => !!document.fullscreenElement);
  await geometry();
  await page.locator('#fullscreen').click(); await page.waitForFunction(() => !document.fullscreenElement);
  await panel.setViewportSize({ width: 340, height: 800 });
  assert.equal(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await screenshot(panel, '04-narrow-controls.png');
  await panel.close(); await page.locator('#control-deck').waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await screenshot(page, '05-mobile.png');
  record('fullscreen toggles correctly; 340px controls and 390px combined layout have no horizontal overflow');

  await page.setViewportSize({ width: 1440, height: 1000 }); await open();
  await page.reload(); await page.locator('#start-game:not([disabled])').waitFor();
  assert.equal(panel.isClosed(), true);
  record('reloading the game closes its child window and starts a clean session');

  await page.goto(`${base}/dev/game.html`); await page.waitForFunction(() => !!window.__flockDebug);
  await page.locator('[data-mode="duel"]').click();
  const duelOpened = page.waitForEvent('popup'); await page.locator('#start-game').click();
  panel = await duelOpened; await panel.waitForLoadState();
  const owners = [];
  for (let i = 0; i < 8; i++) {
    const owner = await page.evaluate(() => window.__flockDebug.host.getContext().activePlayerId); owners.push(owner);
    const inventory = await page.evaluate(() => { const h = window.__flockDebug.host; return h.getSnapshot().inventories[h.getContext().activePlayerId]; });
    for (const [type, remaining] of Object.entries(inventory)) assert.equal(await page.locator(`[data-player="${owner}"][data-ball="${type}"] .bird-count`).innerText(), `${remaining}×`);
    assert.match(await panel.locator('#phase-title').textContent(), new RegExp(`Team ${owner}`));
    assert.match(await panel.locator('#control-player').textContent(), new RegExp(`Team ${owner}`));
    await page.locator(`[data-player="${owner}"][data-ball="${['normal', 'repel', 'attract', 'sticky'][Math.floor(i / 2)]}"]`).click();
    await panel.locator('#shot-action').click(); await panel.locator('#shot-action').click();
    // Accelerate time in the real Matter world; do not inject results, scores or inventory.
    await page.evaluate(() => window.__flockDebug.stepFrames(1200));
  }
  assert.deepEqual(owners, ['A', 'B', 'A', 'B', 'A', 'B', 'A', 'B']);
  await page.locator('#result-overlay').waitFor(); await panel.locator('#control-result').waitFor();
  await english(page); await english(panel);
  assert.equal(await page.locator('#result-overlay h2').textContent(), await panel.locator('#control-result h2').textContent());
  await screenshot(page, '06-duel-result.png'); await screenshot(panel, '07-control-result.png');
  await panel.locator('#control-result [data-action="retry"]').click(); await phase('select');
  assert.equal(await page.evaluate(() => window.__flockDebug.host.getContext().activePlayerId), 'B');
  await panel.locator('.controller-actions [data-action="menu"]').click(); await panel.locator('#control-lobby').waitFor();
  record('eight popup throws alternate teams, share one result and restart with the other team first; menu is synchronized');

  for (const level of [2, 3]) {
    await page.evaluate(level => window.__flockDebug.host.start('solo', level), level);
    const extra = level === 2 ? 'normal' : 'sticky';
    assert.match(await page.locator(`#inventory [data-ball="${extra}"]`).getAttribute('aria-label'), /2 remaining/);
    assert.equal(await page.locator(`#inventory [data-ball="${extra}"] .bird-count`).innerText(), '2×');
    assert.equal(await page.locator('#goal-value').innerText(), `${level === 2 ? 12 : 14} pts`);
    assert.equal(await page.locator('#current-score').innerText(), `${level === 2 ? 0 : 2} pts`);
    assert.equal(await page.locator('#turn-counter').innerText(), '01 / 05');
    await page.locator('#turn-announcement').waitFor({ state: 'hidden' });
    await screenshot(page, `level-${level + 1}-game.png`); await screenshot(panel, `level-${level + 1}-controls.png`);
    for (const type of [extra, extra, ...['normal', 'repel', 'attract', 'sticky'].filter(type => type !== extra)]) {
      const before = parseInt(await page.locator(`#inventory [data-ball="${type}"] .bird-count`).innerText());
      await page.locator(`#inventory [data-ball="${type}"]`).click();
      await panel.locator('#shot-action').click(); await panel.locator('#shot-action').click();
      assert.equal(await page.locator(`#inventory [data-ball="${type}"] .bird-count`).innerText(), `${before - 1}×`);
      await page.evaluate(() => window.__flockDebug.stepFrames(1200));
    }
    await page.locator('#result-overlay').waitFor(); await panel.locator('#control-result').waitFor();
    assert.equal(await page.locator('#turn-counter').innerText(), '05 / 05');
    assert.equal(await page.locator('#current-score').innerText(), (await panel.locator('#control-score').innerText()).replace('Current ', ''));
    await panel.locator('#control-result [data-action="retry"]').click();
    assert.equal(await page.locator(`#inventory [data-ball="${extra}"] .bird-count`).innerText(), '2×');
    assert.equal(await page.locator('#current-score').innerText(), `${level === 2 ? 0 : 2} pts`);
    await panel.locator('.controller-actions [data-action="menu"]').click();
  }
  record('Levels 3 and 4 show the correct targets, initial scores and five throws; repeated bird selections, results and retries stay synchronized across both windows');

  for (const [level, target, score] of [[1, 11, 1], [4, 14, 3]]) {
    await page.evaluate(level => window.__flockDebug.host.start('solo', level), level);
    await phase('select');
    assert.equal(await page.locator('#goal-value').innerText(), `${target} pts`);
    assert.equal(await page.locator('#current-score').innerText(), `${score} pts`);
    assert.equal(await panel.locator('#control-score').innerText(), `Current ${score} pts`);
    assert.equal(await page.locator('#turn-counter').innerText(), '01 / 04');
    for (const type of ['normal', 'repel', 'attract', 'sticky']) assert.equal(await page.locator(`#inventory [data-ball="${type}"] .bird-count`).innerText(), '1×');
    await page.locator('#turn-announcement').waitFor({ state: 'hidden' });
    assert.deepEqual(await page.evaluate(() => window.__flockDebug.world.scene.zoneLabels.filter(label => label.visible).map(label => label.text)), level === 4 ? ['1 PT', '2 PT', '4 PT', '4 PT'] : ['1 PT', '2 PT', '4 PT']);
    await screenshot(page, `level-${level + 1}-game.png`); await screenshot(panel, `level-${level + 1}-controls.png`);
    for (const type of ['normal', 'repel', 'attract', 'sticky']) {
      await page.locator(`#inventory [data-ball="${type}"]`).click();
      await panel.locator('#shot-action').click(); await panel.locator('#shot-action').click();
      assert.equal(await page.locator(`#inventory [data-ball="${type}"] .bird-count`).innerText(), '0×');
      await page.evaluate(() => window.__flockDebug.stepFrames(1200));
    }
    await page.locator('#result-overlay').waitFor(); await panel.locator('#control-result').waitFor();
    assert.equal(await page.locator('#turn-counter').innerText(), '04 / 04');
    await panel.locator('#control-result [data-action="retry"]').click();
    assert.equal(await page.locator('#current-score').innerText(), `${score} pts`);
    await panel.locator('.controller-actions [data-action="menu"]').click();
  }
  record('Levels 2 and 5 display correct targets, initial scores, four throws and both 4-point labels; counts, results and retry agree across windows');

  await page.locator('[data-mode="solo"]').click(); await page.locator('#input-select').selectOption('motion');
  await page.locator('#start-game').click();
  assert.equal(context.pages().length, 2);
  await panel.locator('[data-action="synthetic"]').click();
  await panel.locator('[data-role="calibration"]').waitFor();
  await english(page); await english(panel);
  assert.match(await panel.locator('#phase-title').textContent(), /meet your hands/);
  assert.equal(await panel.locator('.control-panel').isVisible(), false);
  for (const [step, distance] of [['neutral', 100], ['close', 50], ['far', 180]]) {
    await panel.locator('[data-sim="distance"]').fill(String(distance));
    await panel.waitForTimeout(450);
    await panel.locator(`[data-capture="${step}"]`).click();
    await panel.locator(`[data-capture="${step}"][data-done]`).waitFor({ timeout: 15000 });
  }
  await screenshot(panel, '08-popup-calibration.png');
  await panel.locator('[data-role="confirm-direction"]').check(); await panel.locator('[data-action="save"]').click();
  await phase('select');
  assert.equal(await page.evaluate(() => window.__flockDebug.host.getContext().scene), 'play');
  await panel.close(); await page.locator('.motion-panel').waitFor();
  assert.equal(await page.locator('.motion-view').evaluate(el => getComputedStyle(el).position), 'relative');
  await page.locator('#keyboard-source').click(); await page.locator('#inventory [data-ball="normal"]').click(); await phase('adjust');
  assert.equal(await page.locator('.motion-panel').count(), 1);
  await page.locator('#motion-source').click();
  assert.equal(await page.evaluate(() => window.__flockDebug.host.getContext().scene), 'play');
  record('existing popup is reused; OpenCV calibration survives docking and keyboard fallback, and gloves resume without recalibration');

  assert.deepEqual(errors, []);
  record('no browser runtime errors or missing resources in either window');
  await writeFile(path.join(output, 'report.json'), JSON.stringify({ base, browser: await browser.version(), checks, errors }, null, 2));
} catch (error) {
  await screenshot(page, 'failure.png');
  if (panel && !panel.isClosed()) await screenshot(panel, 'failure-controls.png');
  await writeFile(path.join(output, 'failure.json'), JSON.stringify({ base, checks, errors, error: String(error) }, null, 2));
  throw error;
} finally { await browser.close(); }
