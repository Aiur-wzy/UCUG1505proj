import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startSimulation, setGloves, contactPulse } from './glove-test-input.mjs';

const desktop = fileURLToPath(new URL('../desktop', import.meta.url));
const require = createRequire(import.meta.url);
const { _electron } = require(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const profile = await mkdtemp(path.join(tmpdir(), 'flock-desktop-check-'));
const app = await _electron.launch({
  executablePath: createRequire(path.join(desktop, 'package.json'))('electron'),
  args: [desktop, '--lab', '--user-data-dir=' + profile, '--use-fake-device-for-media-stream'],
});
try {
  const page = await app.firstWindow();
  page.on('pageerror', err => console.error('Renderer:', err));
  const ready = () => page.waitForFunction(() => window.__flockDebug.contact.preparation.ready);
  await page.locator('#start-game:not([disabled])').waitFor();
  assert.equal(await page.evaluate(() => !!window.flockSerial && window.isSecureContext), true);
  const legacy = process.env.FLOCK_TEST_CHANNELS === '1';
  const solo = legacy || process.env.FLOCK_TEST_MODE === 'solo';
  await page.locator(solo ? '[data-mode="solo"]' : '[data-mode="duel"]').click();
  await page.locator('#input-select').selectOption('motion');
  const popup = page.waitForEvent('popup'); await page.locator('#start-game').click(); const panel = await popup;
  await panel.locator('[data-language]').first().selectOption('zh-CN');
  assert.equal(await panel.locator('#contact-source').inputValue(), 'real');
  await panel.locator('#contact-connect').click();
  await page.waitForFunction(() => window.__flockDebug.contact.preparation.status === 'Choose the UNO port.');
  const hardware = process.env.FLOCK_TEST_COM;
  if (hardware) {
    await panel.locator('#contact-port').selectOption(hardware); await panel.locator('#contact-open').click();
    try {
      await ready();
      const levels = () => panel.locator('[data-contact-channel]:visible').evaluateAll(rows => rows.map(r => r.dataset.level));
      await panel.waitForFunction(legacy => {
        const rows = [...document.querySelectorAll('[data-contact-channel]:not([hidden])')];
        return rows.length === 2 && rows.every((r, i) => legacy && i === 1 ? r.dataset.level === 'Channel unavailable' : ['Pads apart','Pads touching'].includes(r.dataset.level));
      }, legacy);
      console.log('Physical D2/D3:', await levels());
      const counts = () => page.evaluate(() => window.__flockDebug.contact.classifiers.map(c => c.seq));
      const beforePanel = await counts();
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === 'about:blank').minimize());
      await page.waitForTimeout(15000);
      assert.equal(await page.evaluate(() => window.__flockDebug.contact.preparation.ready), true);
      const afterPanel = await counts();
      assert.ok(afterPanel[0] >= beforePanel[0] + 20);
      if (!legacy) assert.ok(afterPanel[1] >= beforePanel[1] + 20);
      console.log('Physical packet counters with minimized controls:', beforePanel, '->', afterPanel);
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === 'about:blank').restore());
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().startsWith('flock:')).minimize());
      await page.waitForFunction(() => window.__flockDebug.contact.preparation.status === 'Input paused while the game is hidden.', null, { polling: 100 });
      await page.waitForTimeout(2000);
      const whileHidden = await counts();
      assert.ok(whileHidden[0] >= afterPanel[0] + 2);
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().startsWith('flock:')).restore());
      await ready();
      // Keep the board transmitting while the renderer is deliberately too busy to read one heartbeat in time.
      await page.evaluate(() => { const end = performance.now() + 1100; while (performance.now() < end) {} });
      await page.waitForFunction(() => !window.__flockDebug.contact.root.querySelector('#contact-last-issue').hidden);
      await ready();
      console.log('PASS recovered after 1.1s renderer stall:', await panel.locator('#contact-last-issue').textContent());
      console.log('PASS physical UNO, channels tested:', legacy ? 1 : 2, solo ? 'solo' : 'duel', '15s heartbeat, resume on', hardware);
    } catch (error) { console.error('Device:', await panel.locator('#contact-status').textContent()); throw error; }
  }
  console.log('Desktop USB ports:', await panel.locator('#contact-port option').evaluateAll(options => options.map(o => o.value).filter(Boolean)));
  await page.waitForFunction(() => window.__flockDebug.motion.preparation()?.source === 'camera' && window.__flockDebug.motion.controller?.visionStats?.received > 0);
  await page.waitForFunction(() => window.__flockDebug.host.getContext().scene === 'play');
  assert.deepEqual(await page.evaluate(() => window.__flockDebug.motion.preparation().saved), []);
  await panel.locator('[data-action=recalibrate]').click();
  await panel.locator('[data-role=calibration]').waitFor();
  await page.locator('[data-input-source="keyboard"]').click();
  await page.waitForFunction(() => window.__flockDebug.host.getContext().scene === 'play');
  await page.evaluate(() => { void window.__flockDebug.motion.start(false); });
  await startSimulation(page); await setGloves(page, { distance: 100 });
  await page.waitForFunction(() => window.__flockDebug.motion.preparation()?.source === 'simulation' && window.__flockDebug.motion.controller?.visionStats?.received > 0);
  await page.waitForFunction(() => window.__flockDebug.host.getContext().scene === 'play' && window.__flockDebug.host.getContext().motionEnabled);
  for (const [distance, power] of [[72, 0], [86, 0.0775], [101, 0.16], [153, 0.5], [224, 1]]) {
    await setGloves(page, { angle: 0, midpointY: 120, distance });
    await page.waitForFunction(target => {
      const observation = window.__flockDebug.motion.controller.diagnostics.observation;
      return observation && Math.abs(observation.power01 - target) < 0.035 && Math.abs(observation.aimDeg) < 3;
    }, power);
  }
  console.log('PASS uncalibrated player can aim straight with default power at 0%, 8%, 16%, 50%, 100%');
  await panel.locator('#contact-source').selectOption('virtual');
  await panel.locator('#contact-connect').click(); await ready();
  await panel.locator('[data-language]').first().selectOption('en');
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  const before = await page.evaluate(() => window.__flockDebug.host.getSnapshot().shotsTaken);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().startsWith('flock:')).minimize());
  await page.waitForFunction(() => window.__flockDebug.contact.preparation.status === 'Input paused while the game is hidden.', null, { polling: 100 });
  await contactPulse(page); await page.waitForTimeout(1700);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().startsWith('flock:')).restore());
  await ready();
  assert.equal(await page.evaluate(() => window.__flockDebug.host.getSnapshot().shotsTaken), before);
  await page.locator('[data-input-source="keyboard"]').click();
  await page.waitForFunction(() => window.__flockDebug.host.getContext().scene === 'play');
  if (await page.locator('#pause-overlay').isVisible()) await page.locator('#pause-overlay button').click();
  await page.locator('[data-ball="normal"]:visible').first().click();
  if (solo) {
    await page.evaluate(() => window.__flockDebug.contact.simulateContact(true, 1));
    await page.waitForTimeout(3200);
    const status = await page.evaluate(() => {
      const { host, contact } = window.__flockDebug;
      return [host.getContext().phase, host.getSnapshot().paused, contact.pending, contact.preparation.ready];
    });
    assert.deepEqual(status, ['adjust', false, false, true]);
  }
  await ready(); await contactPulse(page);
  await page.waitForFunction(() => window.__flockDebug.host.getContext().phase === 'armed');
  await page.waitForTimeout(420); await contactPulse(page);
  await page.waitForFunction(n => window.__flockDebug.host.getSnapshot().shotsTaken === n + 1, before);
  if (solo) await page.evaluate(() => window.__flockDebug.contact.simulateContact(false, 1));
  console.log('PASS two windows, language sync, simulated camera and gloves, reconnect-free minimize/restore and one virtual copper shot');
} finally { await app.close(); await rm(profile, { recursive: true, force: true, maxRetries: 4 }); }
