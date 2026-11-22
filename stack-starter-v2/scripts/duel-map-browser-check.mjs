import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import defaults from '../src/shared/defaults.json' with { type: 'json' };
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const base = process.env.FLOCK_TEST_URL || 'http://127.0.0.1:4173';
const output = path.resolve(process.env.FLOCK_TEST_OUTPUT || 'test-results/duel-map-browser');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.FLOCK_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const errors = [], checks = [];
context.on('page', p => { p.on('pageerror', e => errors.push(e.message)); p.on('response', r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); }); });
const page = await context.newPage(); let panel;
const record = (name, detail = true) => { checks.push({ name, detail }); console.log(`PASS ${name}`); };
const frame = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
const state = () => page.evaluate(() => window.__flockDebug.host.getSnapshot());
const snap = name => page.screenshot({ path: path.join(output, name), fullPage: false });
try {
  // Exercise the actual production control, with no debug UI dependency.
  await page.goto(base); await page.locator('#start-game:not([disabled])').waitFor();
  await page.locator('#level-select').selectOption('4');
  const opened = page.waitForEvent('popup'); await page.locator('#start-game').click();
  panel = await opened; await panel.waitForLoadState();
  await page.locator('#inventory [data-ball="normal"]').click();
  await panel.locator('#landing-preview').click();
  await page.waitForFunction(() => document.querySelector('canvas').dataset.prediction === 'true');
  assert.equal(await panel.locator('#landing-preview').getAttribute('aria-pressed'), 'true');
  assert.match(await panel.locator('#preview-note').textContent(), /Estimat/);
  await snap('solo-level-5-preview.png');
  await panel.locator('#shot-action').click();
  const lockedAim = await page.locator('canvas').getAttribute('data-aim');
  await panel.locator('#landing-preview').click();
  assert.equal(await page.locator('canvas').getAttribute('data-phase'), 'armed');
  assert.equal(await page.locator('canvas').getAttribute('data-aim'), lockedAim);
  await panel.locator('#landing-preview').click();
  await panel.locator('#dock-controls').click();
  assert.equal(panel.isClosed(), true);
  assert.equal(await page.locator('#landing-preview').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('canvas').getAttribute('data-prediction'), 'true');
  record('production landing button works in separate controls, preserves a locked shot and survives docking');

  await page.goto(`${base}/dev/game.html`); await page.waitForFunction(() => window.__flockDebug);
  await page.locator('[data-mode="duel"]').click();
  assert.equal(await page.locator('#level-select').isEnabled(), true);
  await page.locator('#level-select').selectOption('0');
  const duelOpened = page.waitForEvent('popup'); await page.locator('#start-game').click();
  panel = await duelOpened; await panel.waitForLoadState(); await panel.setViewportSize({ width: 500, height: 900 });
  await page.locator('#turn-announcement').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('[data-ball]:visible').count(), 8);
  assert.equal(await page.locator('#duel-map option').count(), 5);
  for (const viewport of [{width:1920,height:1080},{width:1440,height:900},{width:1366,height:768},{width:1024,height:768},{width:1280,height:600},{width:800,height:600},{width:390,height:844}]) {
    await page.setViewportSize(viewport); await frame();
    const geometry = await page.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect().toJSON();
      return { canvas: box('#game canvas'), left: box('#inventory-a'), right: box('#inventory'), throws: box('#throws-summary'), scores: box('#duel-scoreboard'), width: innerWidth, height: innerHeight, overflow: document.documentElement.scrollWidth > innerWidth,
        birds: [...document.querySelectorAll('[data-ball]')].map(el => el.getBoundingClientRect().toJSON()) };
    });
    assert.equal(geometry.overflow, false, JSON.stringify(geometry));
    assert.ok(geometry.canvas.width > 50 && geometry.canvas.height > 75);
    assert.ok(geometry.canvas.top >= 0 && geometry.canvas.bottom <= viewport.height + 1, JSON.stringify(geometry));
    assert.ok(geometry.left.right < geometry.canvas.left && geometry.right.left > geometry.canvas.right, JSON.stringify(geometry));
    assert.ok(geometry.throws.right <= viewport.width && geometry.throws.bottom <= geometry.scores.top);
    for (const card of geometry.birds) assert.ok(card.top >= 0 && card.bottom <= viewport.height && card.left >= 0 && card.right <= viewport.width, JSON.stringify(geometry));
    for (const owner of ['A', 'B']) {
      await page.locator(`[data-player="${owner}"][data-ball="attract"]`).hover();
      const bubble = page.locator(owner === 'A' ? '#a-bird-info-attract' : '#bird-info-attract');
      await bubble.waitFor({ state: 'visible' });
      const b = await bubble.boundingBox(); assert.ok(b.x >= 0 && b.x + b.width <= viewport.width, JSON.stringify(b));
      await page.mouse.move(0, 0);
    }
    await snap(`duel-${viewport.width}x${viewport.height}.png`);
  }
  record('two four-bird columns, mirrored team scores, top-right throws and ability bubbles fit seven viewport sizes');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('[data-player="A"][data-ball="normal"]').click();
  const canvas = await page.locator('#game canvas').boundingBox();
  await page.mouse.move(canvas.x + canvas.width * .8, canvas.y + canvas.height * .3);
  const aim = (await state()).context.previewShot.aimDeg;
  assert.ok(Math.abs(aim - Math.atan2(.8 * 624 - 312, 884 - .3 * 936) * 180 / Math.PI) < .2);
  await panel.locator('#cancel-shot').click();
  await page.locator('#fullscreen').click(); await page.waitForFunction(() => document.fullscreenElement);
  await frame();
  const full = await page.locator('#game canvas').boundingBox(); assert.ok(full.y >= 0 && full.y + full.height <= 1000);
  await snap('duel-fullscreen.png');
  await page.locator('#fullscreen').click(); await page.waitForFunction(() => !document.fullscreenElement);
  record('pointer aim uses the enlarged world coordinates and duel fullscreen keeps the whole rink visible');
  const rounds = [];
  for (let index = 0; index < 5; index++) {
    await page.locator('#duel-map').selectOption(String(index)); await frame();
    let s = await state();
    assert.equal(s.levelIndex, index); assert.equal(s.balls.length, 0); assert.equal(s.shotsTaken, 0);
    assert.deepEqual(s.origin, { x: 312, y: 884 });
    assert.equal(await page.locator('#score-a').textContent(), '0'); assert.equal(await page.locator('#score-b').textContent(), '0');
    const geometry = await page.evaluate(() => {
      const d = window.__flockDebug;
      return { width: d.world.scene.game.canvas.width, height: d.world.scene.game.canvas.height, fieldScale: d.world.scene.field.scaleX, obstacles: d.world.obstacles, bodies: d.world.scene.matter.world.localWorld.bodies.length };
    });
    assert.equal(geometry.width, 624); assert.equal(geometry.height, 936); assert.equal(geometry.fieldScale, 1.3);
    for (const [i, obstacle] of geometry.obstacles.entries()) assert.deepEqual(obstacle.vertices, defaults.soloLevels[index].obstacles[i].vertices.map(p => ({ x: p.x * 1.3, y: p.y * 1.3 })));
    assert.equal(geometry.bodies, 3 + defaults.soloLevels[index].obstacles.reduce((sum, o) => sum + (o.parts?.length ?? 1), 0));
    await page.locator('#turn-announcement').waitFor({ state: 'hidden' }); await page.mouse.move(0, 0);
    await snap(`map-${index + 1}.png`);
    for (let turn = 0; turn < 8; turn++) {
      s = await state(); const owner = s.context.activePlayerId, other = owner === 'A' ? 'B' : 'A';
      const type = ['normal', 'repel', 'attract', 'sticky'][Math.floor(turn / 2)];
      const targets = await page.evaluate(() => window.__flockDebug.host.getBirdSelectionTargets());
      assert.equal(targets.length, 4);
      const sideBox = await page.locator(owner === 'A' ? '#inventory-a' : '#inventory').boundingBox();
      for (const t of targets) assert.ok(t.left * 1440 >= sideBox.x - 1 && t.right * 1440 <= sideBox.x + sideBox.width + 1);
      for (const id of ['normal', 'repel', 'attract', 'sticky']) assert.equal(await page.locator(`[data-player="${other}"][data-ball="${id}"]`).isDisabled(), true);
      await page.locator(`[data-player="${owner}"][data-ball="${type}"]`).click();
      await panel.locator('#aim-range').fill(String(owner === 'A' ? -28 : 28)); await panel.locator('#power-range').fill('38');
      const before = await state();
      await panel.locator('#landing-preview').click();
      assert.deepEqual(await state(), before);
      await panel.locator('#shot-action').click(); await panel.locator('#shot-action').click();
      assert.equal(await page.locator('#duel-map').isDisabled(), true);
      await page.evaluate(() => window.__flockDebug.stepFrames(1200));
      await frame();
      const radius = await page.evaluate(() => window.__flockDebug.world.balls.at(-1).radius); assert.equal(radius, 18);
      assert.equal(await page.locator(`[data-player="${owner}"][data-ball="${type}"] .bird-count`).textContent(), '0×');
      const a = await page.locator('#score-a').textContent(), b = await page.locator('#score-b').textContent();
      assert.equal(await panel.locator('#control-score').textContent(), `Current A ${a} : ${b} B`);
    }
    s = await state(); assert.equal(s.context.scene, 'result');
    assert.equal(await page.locator('#score-a').textContent(), String(s.result.score.A));
    assert.equal(await page.locator('#score-b').textContent(), String(s.result.score.B));
    rounds.push({ index, result: s.result, balls: s.balls });
    const nextStarter = s.firstPlayer === 'A' ? 'B' : 'A';
    await panel.locator('#control-result [data-action="retry"]').click();
    s = await state(); assert.equal(s.context.activePlayerId, nextStarter); assert.equal(s.balls.length, 0); assert.equal(s.levelIndex, index);
    assert.equal(s.inventories.A.normal, 1); assert.equal(s.inventories.B.normal, 1);
  }
  record('all five scaled duel maps start empty and complete eight legal throws; team inventories, glove targets, preview, scores, rematch and both windows agree', rounds);
  const edges = await page.evaluate(() => {
    const d = window.__flockDebug, rows = [];
    for (const [id, origin, velocity] of [['right', { x: 605.99, y: 800 }, { x: .2, y: 0 }], ['bottom', { x: 312, y: 955 }, { x: 0, y: 2 }]]) {
      d.host.start('duel', 4);
      d.world.spawn({ sessionId: d.host.getContext().sessionId, shotId: id, typeId: 'normal', ownerId: 'A', origin, aimDeg: 0, power01: 0 });
      d.world.scene.matter.body.setVelocity(d.world.balls[0].body, velocity); d.stepFrames(1);
      rows.push({ id, ...d.world.snapshot()[0], velocity: { ...d.world.balls[0].body.velocity } });
    }
    d.host.start('solo', 4); return { rows, solo: d.world.snapshot(), dimensions: d.world.scene.game.canvas.width };
  });
  assert.ok(edges.rows[0].velocity.x < 0); assert.equal(edges.rows[0].inPlay, true); assert.equal(edges.rows[1].inPlay, false);
  assert.equal(edges.dimensions, 480); assert.equal(edges.solo[0].y, 516); assert.equal(edges.solo.length, 3);
  record('actual duel wall and open-bottom bounds expand to 624x936; returning to solo restores the 480-wide rink and shifted seed');
  assert.deepEqual(errors, []);
  await writeFile(path.join(output, 'report.json'), JSON.stringify({ checks, errors }, null, 2));
} catch (error) {
  await snap('failure.png'); if (panel && !panel.isClosed()) await panel.screenshot({ path: path.join(output, 'failure-controls.png') });
  await writeFile(path.join(output, 'failure.json'), JSON.stringify({ error: String(error), errors, checks }, null, 2)); throw error;
} finally { await browser.close(); }
