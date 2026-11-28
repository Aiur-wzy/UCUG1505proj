import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const base = process.env.FLOCK_TEST_URL || 'http://127.0.0.1:4173';
const output = path.resolve(process.env.FLOCK_TEST_OUTPUT || 'test-results/level-navigation');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 1000 } });
const errors = [], checks = [];
context.on('page', p => { p.on('pageerror', e => errors.push(e.message)); p.on('response', r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); }); });
const page = await context.newPage(); let panel;
const record = name => { checks.push(name); console.log(`PASS ${name}`); };
const phase = value => page.waitForFunction(value => document.querySelector('#game canvas')?.dataset.phase === value, value);
const frame = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
const names = ['First Light', 'Ramparts of Thorns', 'Rivals in the Narrows', 'Fortune on Every Wind', 'When Smiles Bloom'];
async function checkLevel(index) {
  await phase('select'); await frame();
  assert.equal(await page.locator('#level-title').textContent(), names[index]);
  assert.equal(await page.locator('#level-progress [aria-current="page"]').getAttribute('data-level'), String(index));
  assert.equal(await page.locator('#in-game-level').inputValue(), String(index));
  assert.equal(await page.locator('#goal-value').textContent(), `${[6,11,12,14,14][index]} pts`);
  assert.equal(await page.locator('#current-score').textContent(), `${[0,1,0,2,3][index]} pts`);
  assert.equal(await page.locator('#turn-counter').textContent(), index === 2 || index === 3 ? '01 / 05' : '01 / 04');
  assert.equal(await page.locator('#game canvas').getAttribute('data-balls'), String([0,1,0,2,3][index]));
  assert.equal(await panel.locator('#control-player').textContent(), `Level ${index + 1} · ${names[index]}`);
  assert.equal(await panel.locator('#control-score').textContent(), `Current ${[0,1,0,2,3][index]} pts`);
  for (const id of ['normal','repel','attract','sticky']) assert.equal(await page.locator(`#inventory [data-ball="${id}"] .bird-count`).textContent(), `${(index === 2 && id === 'normal') || (index === 3 && id === 'sticky') ? 2 : 1}×`);
}
try {
  await page.goto(base); await page.locator('#start-game:not([disabled])').waitFor();
  const popup = page.waitForEvent('popup'); await page.locator('#start-game').click(); panel = await popup; await panel.waitForLoadState();
  for (const index of [4,1,3,2,0]) { await page.locator(`[data-level="${index}"]`).click(); await checkLevel(index); }
  record('all five production level buttons reset target, score, throws, seeds and inventory and synchronize the same control window');
  await page.locator('[data-level="3"]').focus(); await page.keyboard.press('Enter'); await checkLevel(3);
  assert.equal(await page.locator('[data-level="3"]').evaluate(el => el === document.activeElement), true);
  await page.locator('#inventory [data-ball="sticky"]').click(); await page.locator('#game canvas').focus(); await page.keyboard.press('Enter'); await phase('armed');
  await page.locator('[data-level="4"]').click(); await checkLevel(4); assert.equal(await panel.locator('#lock-countdown').isHidden(), true);
  await page.locator('#pause').click(); await page.locator('[data-level="1"]').click(); await checkLevel(1); assert.equal(await page.locator('#pause-overlay').isHidden(), true);
  record('keyboard activation retains focus; switching replaces armed shots and paused rounds without stale overlays');
  await page.locator('#inventory [data-ball="normal"]').click(); await page.locator('#game canvas').focus(); await page.keyboard.press('Enter'); await page.keyboard.press('Space'); await phase('resolving');
  assert.equal(await page.locator('#level-progress button:disabled').count(), 5); assert.equal(await page.locator('#in-game-level').isDisabled(), true);
  await phase('select'); assert.equal(await page.locator('#level-progress button:disabled').count(), 0);
  const before = await page.locator('#game canvas').getAttribute('data-balls'); await page.locator('[data-level="1"]').click();
  assert.equal(await page.locator('#game canvas').getAttribute('data-balls'), before);
  record('real flight temporarily disables navigation; selecting the current level preserves the existing round');
  await page.locator('[data-level="4"]').click(); await checkLevel(4);
  await page.locator('#turn-announcement').waitFor({ state: 'hidden' }); await page.mouse.move(0,0);
  await page.screenshot({ path: path.join(output, 'desktop.png') });
  for (const [width,height,index] of [[1366,768,0],[1024,768,3],[800,600,4],[390,844,1]]) {
    await page.setViewportSize({ width,height }); await frame();
    if (width <= 900) { assert.equal(await page.locator('#in-game-level').isVisible(), true); await page.locator('#in-game-level').selectOption(String(index)); }
    else await page.locator(`[data-level="${index}"]`).click();
    await checkLevel(index);
    const box = await page.locator('#game canvas').boundingBox(); assert.ok(box.y >= 0 && box.y + box.height <= height + 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(output, `navigation-${width}.png`) });
  }
  await page.setViewportSize({ width:1440,height:1000 }); await page.locator('#fullscreen').click(); await page.waitForFunction(() => document.fullscreenElement);
  await page.locator('[data-level="2"]').click(); await checkLevel(2);
  await frame(); const box = await page.locator('#game canvas').boundingBox(); assert.ok(box.y + box.height <= 1001);
  await page.locator('#fullscreen').click();
  record('compact dropdown and fullscreen level buttons remain available while the full rink fits the viewport');
  await page.locator('.play-tools [data-action="menu"]').click(); await page.locator('button[data-mode="duel"]').click(); await page.locator('#start-game').click();
  assert.equal(await page.locator('#level-progress').isHidden(), true); await page.locator('#duel-map').selectOption('4');
  assert.equal(await page.locator('#level-title').textContent(), names[4]); assert.equal(await page.locator('#game canvas').getAttribute('data-balls'), '0');
  record('duel retains its independent map selector and empty initial rink');
  assert.deepEqual(errors, []); await writeFile(path.join(output, 'report.json'), JSON.stringify({ checks, errors }, null, 2));
} catch (error) { await page.screenshot({ path: path.join(output, 'failure.png') }); throw error; }
finally { await browser.close(); }
