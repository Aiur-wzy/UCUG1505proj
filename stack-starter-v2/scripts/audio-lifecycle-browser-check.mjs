import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const out = 'test-results/audio-lifecycle'; await mkdir(out, { recursive: true });
const browser = await chromium.launch({headless:true, executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
const page = await browser.newPage({locale:'en'}), errors = [], checks = [];
page.on('pageerror', e => errors.push(e.message));
const record = text => { checks.push(text); console.log('PASS ' + text); };
const calls = () => page.evaluate(() => window.audioCalls);
let panel;
const outcomes = () => page.evaluate(() => window.audioCalls.filter(x => ['victory','defeat','draw'].includes(x.cue)));
const round = kind => page.evaluate(kind => window.completeAudioRound(kind), kind);
async function result(cue) {
  await page.waitForFunction(cue => window.audioCalls.some(x => x.cue === cue), cue);
  const list = await outcomes(); assert.equal(list.length, 1);
  assert.equal(list[0].cue, cue); assert.equal(list[0].resultVisible, true); assert.equal(list[0].scoreVisible, false);
  assert.equal(await panel.locator('#control-result').isVisible(),true);
  const settlement = (await calls()).filter(x => x.cue === 'settle').at(-1);
  assert.ok(list[0].at - settlement.at >= 2300);
}
try {
  await page.goto('http://127.0.0.1:4173/dev/game.html'); await page.locator('#start-game:not([disabled])').waitFor();
  const popup = page.waitForEvent('popup'); await page.locator('#start-game').click(); panel = await popup;
  await page.waitForFunction(() => !!window.__flockDebug.world.scene.audio.victory);
  await page.evaluate(() => {
    const {host,world} = window.__flockDebug, audio = world.scene.audio;
    const original = audio.play.bind(audio); window.audioCalls = [];
    audio.play = (cue,...args) => {
      const result = document.querySelector('#result-overlay');
      window.audioCalls.push({cue,at:performance.now(),scoreVisible:!document.querySelector('#turn-announcement').hidden && document.querySelector('#turn-announcement').dataset.kind === 'score',resultVisible:!result.hidden && getComputedStyle(result).visibility === 'visible'});
      original(cue,...args);
    };
    window.finishAudioShot = (type, balls = []) => {
      host.submit(host.command('SELECT_BALL',{ballTypeId:type})); host.submit(host.command('ARM_SHOT',{})); host.submit(host.command('FIRE',{}));
      const s = host.getSnapshot(); world.rollback(s.currentShotId); host.completeShot(s.context.sessionId,s.currentShotId,balls);
    };
    window.completeAudioRound = kind => {
      window.audioCalls = []; const duel = kind.startsWith('duel'); host.start(duel ? 'duel' : 'solo', 0, 'keyboard');
      const balls = kind === 'win' ? [0,1].map(i => ({id:'s'+i,x:225+i*40,y:100,ownerId:'A',typeId:'normal',radius:18,inPlay:true}))
        : kind === 'duel-win' ? [{id:'duel-score',x:312,y:130,ownerId:'B',typeId:'normal',radius:18,inPlay:true}] : [];
      const types = ['normal','repel','attract','sticky'];
      for (const type of duel ? types.flatMap(type => [type,type]) : types) window.finishAudioShot(type,balls);
    };
  });
  await page.evaluate(() => {
    const {host}=window.__flockDebug; host.retry(); window.audioCalls=[];
    window.finishAudioShot('normal',[{id:'score',x:240,y:100,ownerId:'A',typeId:'normal',radius:18,inPlay:true}]);
  });
  assert.match(await page.locator('#turn-announcement').textContent(), /\+4/);
  await page.locator('#turn-announcement[data-kind=score]').waitFor({state:'hidden'});
  await page.evaluate(() => window.finishAudioShot('repel',[]));
  assert.match(await page.locator('#turn-announcement').textContent(), /−4/);
  await page.locator('#turn-announcement[data-kind=score]').waitFor({state:'hidden'});
  await page.evaluate(() => window.finishAudioShot('attract',[]));
  assert.match(await page.locator('#turn-announcement').textContent(), /No score change/);
  assert.equal((await calls()).filter(x => x.cue === 'settle').length,3);
  assert.ok((await calls()).filter(x => x.cue === 'settle').every(x => x.scoreVisible));
  assert.equal((await outcomes()).length,0);
  record('Gains, losses and zero each play the ascending cue with their visible score notification');
  for (const [kind,cue] of [['lose','defeat'],['win','victory'],['duel-win','victory'],['duel-tie','draw']]) {
    await round(kind); assert.equal((await outcomes()).length,0);
    assert.equal((await calls()).filter(x => x.cue === 'settle').length,kind.startsWith('duel') ? 8 : 4);
    assert.equal(await page.locator('#result-overlay').isVisible(),false);
    assert.equal(await panel.locator('#control-result').isVisible(),false);
    await result(cue);
    await page.locator('[data-language]').first().selectOption('zh-CN');
    await page.locator('[data-language]').first().selectOption('en');
    assert.equal((await outcomes()).length,1);
  }
  record('Solo win/loss and duel winner/draw play once, exactly as the result screen appears after the final recap; language changes stay silent');
  for (const action of ['retry','menu']) {
    await round('win'); await page.evaluate(action => window.__flockDebug.host[action](),action);
    await page.waitForTimeout(2600); assert.equal((await outcomes()).length,0);
  }
  await round('lose'); await page.locator('#mute').click(); await page.locator('#mute').click();
  await page.waitForTimeout(2600); assert.equal((await outcomes()).length,0);
  record('Retry, menu and muting cancel the pending result sound, including unmuting before the old recap ends');
  for (const [kind,cue] of [['win','victory'],['lose','defeat']]) {
    await round(kind); await result(cue); await page.waitForTimeout(900);
    assert.ok(await page.evaluate(() => window.__flockDebug.world.scene.audio.active.size > 0));
    await page.locator('#mute').click();
    assert.equal(await page.evaluate(() => window.__flockDebug.world.scene.audio.active.size),0);
    await page.locator('#mute').click();
  }
  await round('win'); await result('victory'); await page.waitForTimeout(3400);
  assert.equal(await page.evaluate(() => window.__flockDebug.world.scene.audio.active.size),0);
  record('Long applause and defeat phrases remain cancellable beyond 800 ms and release their sources after finishing');
  assert.deepEqual(errors,[]);
} finally { await writeFile(`${out}/report.json`,JSON.stringify({checks,errors},null,2)); await browser.close(); }
