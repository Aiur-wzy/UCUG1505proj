/** Contact lifecycle regression using keyboard aim and real virtual-CC1 gestures. */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const out = process.env.FLOCK_TEST_OUTPUT || 'test-results/contact-boundaries'; await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.FLOCK_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }); let panel = page;
const errors = [], checks = []; page.on('pageerror', e => errors.push(e.message)); const record = s => { checks.push(s); console.log(`PASS ${s}`); };
const state = () => page.evaluate(() => window.__flockDebug.host.getSnapshot());
const phase = p => page.waitForFunction(p => window.__flockDebug.host.getContext().phase === p, p);
const ready = () => page.waitForFunction(() => window.__flockDebug.host.getContext().contactEnabled);
const tap = async () => { await ready(); await panel.locator('#contact-tap').click(); await page.waitForTimeout(250); };
async function settle() { for (let i = 0; i < 8 && (await state()).context.phase === 'resolving'; i++) { await page.evaluate(() => window.__flockDebug.stepFrames(240)); await page.waitForTimeout(50); } }
try {
  await page.goto(`${process.env.FLOCK_TEST_URL || 'http://127.0.0.1:4173'}/dev/game.html`);
  await page.locator('#start-game:not([disabled])').waitFor(); await page.locator('#separate-windows').uncheck(); await page.locator('#start-game').click();
  await panel.locator('#contact-connect').click(); await ready(); await page.locator('#inventory [data-ball="normal"]').click(); await phase('adjust');
  const touch = panel.locator('#contact-touch'); await touch.focus(); await panel.keyboard.down('Space'); await page.waitForTimeout(100);
  assert.equal((await state()).context.phase, 'adjust'); assert.equal(await panel.locator('#landing-preview').isDisabled(), true);
  await panel.keyboard.up('Space'); await phase('armed'); assert.equal((await state()).shotsTaken, 0);
  record('focused Space drives contact only; DOWN never launches and pending guide toggle is disabled');
  const lock = (await state()).context.lockedShot; const opened = page.waitForEvent('popup'); await page.locator('#open-controls').click(); panel = await opened;
  await panel.setViewportSize({ width: 550, height: 1000 }); assert.deepEqual((await state()).context.lockedShot, lock);
  await panel.locator('#contact-mode').isDisabled().then(value => assert.equal(value, true));
  await page.waitForTimeout(400); await tap(); await phase('resolving'); await tap(); assert.equal((await state()).shotsTaken, 1); await settle();
  record('idle focus/window handover preserves lock; a separate tap launches once; flight taps are discarded');
  for (const [i, bird, mode, guide] of [[1, 'repel', 'two-step', true], [2, 'attract', 'direct', false], [3, 'sticky', 'direct', true]]) {
    await panel.locator('#contact-mode').selectOption(mode); await page.locator(`#inventory [data-ball="${bird}"]`).click(); await phase('adjust');
    const before = await state(); if ((await panel.locator('#landing-preview').getAttribute('aria-pressed')) !== String(guide)) await panel.locator('#landing-preview').click();
    assert.deepEqual(await state(), before);
    if (i === 2) {
      await panel.locator('#contact-touch').focus(); await panel.keyboard.down('Space'); await page.waitForTimeout(800); await panel.keyboard.up('Space'); await page.waitForTimeout(150); assert.equal((await state()).shotsTaken, 2);
      await panel.locator('#contact-touch').focus(); await panel.keyboard.down('Space'); await page.waitForTimeout(100); await panel.locator('#contact-refresh').focus(); await panel.keyboard.up('Space'); await page.waitForTimeout(200); assert.equal((await state()).shotsTaken, 2);
      record('partial hold and losing focus during a press abandon the gesture without firing');
    }
    await ready(); await tap();
    if (mode === 'two-step') { await phase('armed'); await page.waitForTimeout(400); await tap(); }
    await phase('resolving'); await settle(); assert.equal((await state()).shotsTaken, i + 1);
  }
  assert.equal((await state()).context.scene, 'result'); record('both confirmation modes with guide on/off retain physics, score and exactly-once inventory');
  await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: `${out}/game.png`, fullPage: false });
  await panel.evaluate(() => scrollTo(0, 0)); await panel.screenshot({ path: `${out}/controls.png`, fullPage: false });
  await panel.locator('summary').filter({ hasText: 'Virtual fault tests' }).click();
  for (const fault of ['heartbeat', 'reset', 'disconnect', 'stale', 'gap']) {
    await panel.locator(`[data-fault="${fault}"]`).click(); await page.waitForFunction(() => !window.__flockDebug.host.getContext().contactEnabled, undefined, { timeout: 4000 });
    await panel.locator('#contact-connect').click(); await ready();
    console.log(`Recovered ${fault}`);
  }
  record('heartbeat loss, board reset, unplug, stale burst and gap each require explicit reconnect');
  await panel.locator('#contact-test').check(); await ready(); await panel.locator('[data-fault="bounce"]').click(); await page.waitForTimeout(500);
  assert.equal(await panel.locator('#contact-count').textContent(), 'Test taps: 1');
  await panel.locator('[data-fault="duplicate"]').click(); await panel.locator('[data-fault="overflow"]').click(); await page.waitForTimeout(100); assert.equal(await panel.locator('#contact-count').textContent(), 'Test taps: 1');
  record('firmware bounce simulation creates one parsed cycle; duplicates/oversized lines create no extra tap');
  assert.deepEqual(errors, []);
} catch (e) { errors.push(String(e)); console.error(e); await writeFile(`${out}/failure-state.json`, JSON.stringify(await state(), null, 2)); process.exitCode = 1; }
finally { await writeFile(`${out}/report.json`, JSON.stringify({ checks, errors }, null, 2)); await browser.close(); }
