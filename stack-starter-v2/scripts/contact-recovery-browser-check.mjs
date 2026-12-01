import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const browser = await chromium.launch({ executablePath: process.env.FLOCK_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
try {
  const page = await browser.newPage();
  // Only replace the desktop hardware interface. The game's real transport, parser, timers and UI run normally.
  await page.addInitScript(() => {
    let subscriber, owner, nonce, seq, heartbeat;
    const start = performance.now(), ms = () => Math.round(performance.now() - start);
    const d = window.deviceProbe = { present: true, respond: true, background: false, down: false, opens: [], lists: 0, hellos: 0 };
    const send = (method, data) => subscriber?.({ method, data });
    const line = text => send('bytes', [...new TextEncoder().encode(text + '\n')]);
    d.edge = down => { d.down = down; line(`CC1 EDGE ${nonce} ${++seq[0]} ${ms()} 0 ${down ? 'DOWN' : 'UP'}`); };
    d.gap = () => { seq[0]++; d.edge(false); };
    d.stopHeartbeat = () => clearInterval(heartbeat);
    d.unplug = () => { d.present = false; d.stopHeartbeat(); send('close', 'COM8'); };
    window.flockSerial = {
      isBackground: () => d.background,
      subscribe(id, receive) { subscriber = receive; return () => { if (subscriber === receive) subscriber = null; }; },
      async command(id, method, data) {
        if (method === 'connect') owner = id;
        if (id !== owner) return;
        if (method === 'list') { d.lists++; send('list', d.present ? ['COM4', 'COM8'] : ['COM4']); }
        if (method === 'close') { owner = null; d.stopHeartbeat(); }
        if (method === 'openserial') { d.opens.push(data); send('openserial', data); }
        if (method === 'write') {
          d.hellos++; nonce = data.trim().split(' ')[2]; seq = [0, 0];
          if (!d.respond) return;
          line(`CC1 READY ${nonce} 2 ${ms()}`);
          const state = () => [0, 1].forEach(ch => line(`CC1 STATE ${nonce} ${++seq[ch]} ${ms()} ${ch} ${Number(ch === 0 && d.down)}`));
          d.stopHeartbeat(); state(); heartbeat = setInterval(state, 500);
        }
      },
    };
  });
  await page.goto((process.env.FLOCK_TEST_URL || 'http://127.0.0.1:4173') + '/dev/game.html');
  await page.locator('#start-game:not([disabled])').click();
  const ready = () => page.waitForFunction(() => window.__flockDebug.contact.preparation.ready);
  const phase = () => page.evaluate(() => window.__flockDebug.host.getContext().phase);
  await page.evaluate(async () => { const c = window.__flockDebug.contact; await c.connect(); });
  await page.waitForFunction(() => window.deviceProbe.lists === 1);
  await page.evaluate(() => {
    const c = window.__flockDebug.contact;
    c.root.querySelector('#contact-port').value = 'COM8';
  });
  await page.waitForFunction(() => !window.__flockDebug.contact.root.querySelector('#contact-open').disabled);
  await page.evaluate(() => window.__flockDebug.contact.root.querySelector('#contact-open').click());
  await ready();
  await page.locator('[data-ball="normal"]:visible').first().click();
  await page.evaluate(() => { window.deviceProbe.edge(true); window.deviceProbe.gap(); });
  await ready(); assert.equal(await phase(), 'adjust');
  await page.evaluate(() => window.deviceProbe.stopHeartbeat());
  await page.waitForFunction(() => window.deviceProbe.hellos >= 3);
  await ready();
  assert.deepEqual(await page.evaluate(() => window.deviceProbe.opens), ['COM8']);
  console.log('PASS gap during press and heartbeat loss re-handshake on the same open port with no shot');
  await page.evaluate(() => {
    window.deviceProbe.background = true;
    window.dispatchEvent(new Event('flock-window-visibility'));
    window.deviceProbe.edge(true);
  });
  await page.waitForTimeout(3200);
  assert.equal(await page.evaluate(() => window.__flockDebug.contact.root.querySelector('[data-contact-channel="0"]').dataset.level), 'Pads touching');
  await page.evaluate(() => {
    window.deviceProbe.background = false;
    window.dispatchEvent(new Event('flock-window-visibility'));
    window.deviceProbe.edge(false);
  });
  await ready(); assert.equal(await phase(), 'adjust');
  assert.equal(await page.evaluate(() => window.__flockDebug.host.getSnapshot().paused), false);
  console.log('PASS background heartbeat and live level continue, background hold/release cannot pause or launch');
  await page.evaluate(async () => {
    window.deviceProbe.edge(true);
    await new Promise(resolve => setTimeout(resolve, 100));
    window.deviceProbe.edge(false);
  });
  assert.equal(await phase(), 'armed');
  const locked = await page.evaluate(() => window.__flockDebug.host.getContext().lockedShot);
  await page.evaluate(() => window.deviceProbe.gap());
  await ready(); assert.equal(await phase(), 'armed');
  assert.deepEqual(await page.evaluate(() => window.__flockDebug.host.getContext().lockedShot), locked);
  console.log('PASS a protocol resync preserves the existing locked shot without launching it');
  await page.evaluate(() => window.deviceProbe.unplug());
  await page.waitForFunction(() => window.deviceProbe.lists >= 2);
  await page.evaluate(() => { window.deviceProbe.respond = false; window.deviceProbe.present = true; });
  await page.waitForFunction(() => window.__flockDebug.contact.preparation.status.includes('Still waiting'));
  await page.evaluate(() => { window.deviceProbe.respond = true; });
  await ready();
  assert.deepEqual(await page.evaluate(() => window.deviceProbe.opens), ['COM8', 'COM8']);
  await page.evaluate(() => { window.deviceProbe.respond = false; window.deviceProbe.stopHeartbeat(); });
  await page.waitForFunction(() => window.deviceProbe.opens.length === 3, null, {timeout: 30000});
  await page.evaluate(() => { window.deviceProbe.respond = true; });
  await ready();
  assert.deepEqual(await page.evaluate(() => window.deviceProbe.opens), ['COM8', 'COM8', 'COM8']);
  console.log('PASS a previously working but silent handle is reopened after repeated unanswered handshakes');
  await page.evaluate(() => { window.deviceProbe.unplug(); window.__flockDebug.contact.useKeyboardConfirmation(); });
  const lists = await page.evaluate(() => window.deviceProbe.lists);
  await page.waitForTimeout(1600);
  assert.equal(await page.evaluate(() => window.deviceProbe.lists), lists);
  console.log('PASS unplug retries exactly the chosen port, ignores COM4, manual disconnect cancels retries');
} finally { await browser.close(); }
