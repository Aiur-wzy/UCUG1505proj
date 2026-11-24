/** Pixels + CC1 simulation + real host/physics. No direct ARM/FIRE calls. */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const base = process.env.FLOCK_TEST_URL || 'http://127.0.0.1:4173';
const out = path.resolve(process.env.FLOCK_TEST_OUTPUT || 'test-results/contact-browser'); await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.FLOCK_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 1000 } });
const errors = [], checks = []; const record = name => { checks.push(name); console.log(`PASS ${name}`); };
context.on('page', p => p.on('pageerror', e => errors.push(e.message)));
const page = await context.newPage(); let panel = page;
await page.addInitScript(() => { window.__cameraRequests = 0; navigator.mediaDevices.getUserMedia = async () => { window.__cameraRequests++; throw Error('Physical camera must not be requested'); }; });
const state = () => page.evaluate(() => window.__flockDebug.host.getSnapshot());
const phase = p => page.waitForFunction(p => window.__flockDebug.host.getContext().phase === p, p, { timeout: 15000 });
const waitReady = () => page.waitForFunction(() => window.__flockDebug.host.getContext().contactEnabled, undefined, { timeout: 6000 });
const tap = async () => { await waitReady(); await panel.locator('#contact-tap').click(); await page.waitForTimeout(250); };
async function focusAction(id) {
  // Exercise the production scan, then freeze it on the target. No synthetic UI click.
  await waitReady(); const scan = panel.locator('#contact-scan'); await scan.check();
  await panel.waitForFunction(id => document.querySelector(`[data-player-action="${id}"]`)?.classList.contains('contact-focused'), id, { timeout: 20000 });
}
async function activate(id) { await focusAction(id); await tap(); if (panel.isClosed()) panel = page; await panel.locator('#contact-scan').uncheck(); }
async function setSim(values, smooth = false) {
  const current = await panel.locator('[data-role="simulation"]').evaluate(el => Object.fromEntries([...el.querySelectorAll('[data-sim]')].map(e => [e.dataset.sim, Number(e.value)])));
  for (let i = 1; i <= (smooth ? 10 : 1); i++) {
    for (const [key, value] of Object.entries(values)) await panel.locator(`[data-sim="${key}"]`).evaluate((e, value) => { if (e.type === 'checkbox') e.checked = !!value; else e.value = String(value); e.dispatchEvent(new Event('input', { bubbles: true })); }, smooth ? current[key] + (value - current[key]) * i / 10 : value);
    if (smooth) await page.waitForTimeout(60);
  }
}
async function calibrate() {
  for (const [step, distance] of [['neutral', 100], ['close', 50], ['far', 180]]) {
    await setSim({ angle: 0, distance, midpointX: 160, midpointY: 125 }); await page.waitForTimeout(400);
    await activate(`calibration-${step}`);
    await panel.locator(`[data-capture="${step}"][data-done]`).waitFor({ timeout: 10000 });
  }
  await activate('calibration-save');
}
async function rearm() {
  await setSim({ angle: 0, distance: 50, midpointX: 160, midpointY: 125 }, true);
  await page.waitForFunction(() => window.__flockDebug.host.getContext().motionEnabled, undefined, { timeout: 10000 });
}
async function settle() {
  // Advance the real fixed-step physics to avoid waiting for every decorative glide.
  for (let i = 0; i < 8 && (await state()).context.phase === 'resolving'; i++) { await page.evaluate(() => window.__flockDebug.stepFrames(240)); await page.waitForTimeout(60); }
  assert.notEqual((await state()).context.phase, 'resolving');
}
try {
  await page.goto(`${base}/dev/game.html`); await page.locator('#start-game:not([disabled])').waitFor();
  await page.locator('#separate-windows').uncheck();
  await panel.locator('#contact-connect').click(); await waitReady();
  await panel.locator('#contact-test').check(); await tap(); await panel.locator('#contact-count').filter({ hasText: 'Test taps: 1' }).waitFor(); await panel.locator('#contact-test').uncheck();
  record('virtual connection and test tap complete without board, bridge or camera');
  await activate('gloves'); await activate('synthetic'); await calibrate();
  await page.waitForFunction(() => window.__flockDebug.host.getContext().scene === 'menu');
  record('contact-controlled lobby source selection and guided countdown calibration');
  await activate('start'); await phase('select'); await rearm();
  // Confirm selection with contact, rather than the old dwell action.
  await activate('bird-normal'); await phase('adjust');
  await setSim({ angle: 18, distance: 130 }, true);
  await page.waitForFunction(() => window.__flockDebug.host.getContext().previewShot?.aimDeg > 10);
  const live = (await state()).context.previewShot; await tap(); await phase('armed');
  assert.ok(Math.abs((await state()).context.lockedShot.aimDeg - live.aimDeg) < 3);
  await panel.locator('#contact-hold').click(); await page.waitForTimeout(3300); await phase('adjust'); assert.equal((await state()).shotsTaken, 0);
  record('live pixel preview locks on short release; three-second hold cancels without firing');
  await tap(); await phase('armed'); await page.waitForTimeout(400); await tap(); await phase('resolving');
  await settle(); assert.equal((await state()).shotsTaken, 1); record('two separate taps launch once and complete real physics');
  // Hold opens pause, whose player options expose guide and confirmation settings.
  await rearm(); await panel.locator('#contact-hold').click(); await page.waitForTimeout(3300); assert.equal((await state()).paused, true);
  await activate('guide-false'); await activate('confirmation-two-step'); await activate('resume');
  assert.equal(await panel.locator('#contact-mode').inputValue(), 'direct'); record('contact-only pause, aiming-guide toggle, Direct setting and resume');
  await rearm(); await activate(`bird-${(await state()).context.ballOptions.find(b => b.remaining > 0).id}`); await phase('adjust');
  await setSim({ distance: 130, angle: -15 }, true);
  await page.waitForFunction(() => window.__flockDebug.host.getContext().previewShot?.aimDeg < -10);
  await panel.locator('#contact-hold').click(); await page.waitForTimeout(3300); assert.equal((await state()).shotsTaken, 1); assert.equal((await state()).paused, true);
  await activate('resume'); await rearm(); await setSim({ distance: 140, angle: 10 }, true); await tap(); await phase('resolving'); await settle(); assert.equal((await state()).shotsTaken, 2);
  record('Direct long hold never fires; a fresh short release atomically launches once');
  await page.screenshot({ path: path.join(out, '01-game.png'), fullPage: false });
  // Reuse the same session in the detached deck.
  const opened = page.waitForEvent('popup'); await page.locator('#open-controls').click(); panel = await opened; await panel.setViewportSize({ width: 600, height: 1100 });
  for (let i = 2; i < 6; i++) {
    await rearm(); const s = await state(); const bird = s.context.ballOptions.find(b => b.remaining > 0); await activate(`bird-${bird.id}`); await phase('adjust');
    await setSim({ distance: 120, angle: i % 2 ? 20 : -20 }, true); await tap(); await phase('resolving'); await settle();
    if ((await state()).context.scene === 'result') break;
  }
  assert.equal((await state()).context.scene, 'result'); await activate('restart'); await phase('select');
  assert.equal(await panel.locator('[data-role="calibration"]').isVisible(), false);
  record('remaining solo throws and results/retry work in detached controls without recalibration');
  await rearm(); await panel.locator('#contact-hold').click(); await page.waitForTimeout(3300); await activate('menu'); await activate('mode-solo');
  await activate('start'); await calibrate(); await phase('select');
  for (let i = 0; i < 8; i++) {
    await rearm(); const s = await state(); assert.equal(s.context.activePlayerId, i % 2 ? 'B' : 'A');
    await activate(`bird-${s.context.ballOptions.find(b => b.remaining > 0).id}`); await phase('adjust');
    await setSim({ distance: 130, angle: i % 2 ? 15 : -15 }, true); await tap(); await phase('resolving'); await settle();
  }
  assert.equal((await state()).context.scene, 'result'); assert.equal((await state()).shotsTaken, 8);
  await activate('restart'); await phase('select'); assert.equal((await state()).context.activePlayerId, 'B');
  record('full eight-throw duel, A/B rearm, shared glove handover and alternating rematch');
  await rearm(); await activate('bird-normal'); await phase('adjust');
  await setSim({ hideGuide: 1 }); await page.waitForFunction(() => !window.__flockDebug.host.getContext().motionEnabled);
  await tap(); assert.equal((await state()).shotsTaken, 0);
  await setSim({ hideGuide: 0 }); await rearm();
  await panel.locator('summary').filter({ hasText: 'Virtual fault tests' }).click(); await panel.locator('[data-fault="gap"]').click();
  await page.waitForFunction(() => !window.__flockDebug.host.getContext().contactEnabled);
  await panel.locator('#contact-connect').click(); await waitReady(); await rearm();
  await panel.screenshot({ path: path.join(out, '02-detached.png'), fullPage: true });
  record('occlusion blocks launch; sequence gap disconnects; reconnect and rearm restore input');
  assert.equal(await page.evaluate(() => window.__cameraRequests), 0); assert.deepEqual(errors, []);
} catch (error) {
  errors.push(String(error)); console.error(error);
  await page.screenshot({ path: path.join(out, 'failure.png'), fullPage: true }).catch(() => {});
  await writeFile(path.join(out, 'failure-state.json'), JSON.stringify(await state().catch(() => null), null, 2)); process.exitCode = 1;
} finally { await writeFile(path.join(out, 'report.json'), JSON.stringify({ checks, errors, base }, null, 2)); await browser.close(); }
