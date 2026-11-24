/** Exercises the installed bridge without opening any physical serial port. */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const { chromium } = createRequire(import.meta.url)(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const output = process.env.FLOCK_TEST_OUTPUT || 'test-results/contact-bridge'; await mkdir(output, { recursive: true });
const base = process.env.FLOCK_TEST_URL || 'http://127.0.0.1:4173';
const health = await (await fetch('http://127.0.0.1:8080/health')).json(); assert.equal(health.app, 'p5.serialserver');
const browser = await chromium.launch({ headless: true, executablePath: process.env.FLOCK_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
const page = await browser.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
try {
  await page.goto(`${base}/dev/game.html`); await page.locator('#start-game:not([disabled])').waitFor();
  await page.locator('#contact-source').selectOption('real'); await page.locator('#contact-connect').click();
  await page.locator('#contact-status').filter({ hasText: 'Bridge ready' }).waitFor();
  const ports = await page.locator('#contact-port option').allTextContents(); assert.ok(ports.length > 0);
  assert.equal(await page.evaluate(() => window.__flockDebug.host.getContext().contactEnabled), false);
  // A live socket is not device readiness. The UI has not opened a COM port.
  await page.locator('#contact-source').selectOption('virtual'); await page.locator('#contact-connect').click();
  await page.waitForFunction(() => window.__flockDebug.host.getContext().contactEnabled);
  const missingPortError = await page.evaluate(() => new Promise((resolve, reject) => {
    const s = new WebSocket('ws://127.0.0.1:8081'); const timer = setTimeout(() => { s.close(); reject(Error('No bridge error response')); }, 3000);
    s.onopen = () => s.send(JSON.stringify({ method: 'write', data: 'CC1 HELLO test\n' }));
    s.onmessage = e => { const m = JSON.parse(e.data); if (m.method === 'error') { clearTimeout(timer); s.close(); resolve(m.data); } }; s.onerror = () => reject(Error('Bridge socket error'));
  }));
  assert.match(missingPortError, /No serial port is open/); assert.deepEqual(errors, []);
  await writeFile(`${output}/report.json`, JSON.stringify({ health, ports, checks: ['real WebSocket list', 'no auto-open', 'socket alone does not enable contact', 'bounded close and real-to-virtual switch', 'write-without-port error'], errors }, null, 2));
  console.log('PASS real bridge list, no auto-open, error envelope, bounded shutdown and virtual fallback; no physical port opened');
} finally { await browser.close(); }
