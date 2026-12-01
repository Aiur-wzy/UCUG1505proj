import { startSimulation, setGloves } from './glove-test-input.mjs';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const out='test-results/presentation'; await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
const context=await browser.newContext({locale:'zh-CN',viewport:{width:1440,height:900},deviceScaleFactor:2});
const errors=[],checks=[];context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
const page=await context.newPage();let panel;
const record=s=>{checks.push(s);console.log('PASS '+s);};
const state=()=>page.evaluate(()=>window.__flockDebug.host.getSnapshot());
async function capture(step,distance){await setGloves(page, { distance: Number(String(distance)) });await page.waitForTimeout(400);await panel.locator(`[data-capture="${step}"]`).click();await panel.locator(`[data-capture="${step}"][data-done]`).waitFor({timeout:15000});}
try{
  await page.goto('http://127.0.0.1:4173/dev/game.html');await page.locator('#start-game:not([disabled])').waitFor();
  const popup=page.waitForEvent('popup');await page.locator('#start-game').click();panel=await popup;await panel.waitForLoadState();
  await page.locator('#turn-announcement').waitFor({state:'hidden'});
  for (let i=0;i<2;i++) {
    await page.locator('#pause').click();await page.locator('#pause-overlay').waitFor();
    assert.equal(await page.locator('#turn-announcement').isHidden(),true);
    await page.locator('#pause-overlay [data-action="pause"]').click();
    assert.equal(await page.locator('#turn-announcement').isHidden(),true);
  }
  record('Repeated pause/resume does not replay the current turn selection notice');
  const pixels=await page.locator('#game canvas').evaluate(c=>({width:c.width,height:c.height,css:c.getBoundingClientRect().height,dpr:devicePixelRatio}));
  assert.ok(pixels.height>=pixels.css*pixels.dpr && pixels.height>1440,JSON.stringify(pixels));
  await page.locator('#inventory [data-ball="normal"]').click();
  await page.locator('#turn-announcement[data-kind="phase"]').waitFor();
  const notice=await page.locator('.notice-card').boundingBox();assert.ok(Math.abs(notice.x+notice.width/2-720)<3 && Math.abs(notice.y+notice.height/2-450)<15);
  const point=await page.locator('#game canvas').evaluate(c=>{const r=c.getBoundingClientRect();return{x:r.x+r.width*400/480,y:r.y+r.height*400/720};});
  await page.mouse.move(point.x,point.y);await page.waitForTimeout(120);
  assert.ok(Math.abs((await state()).context.previewShot.aimDeg-Math.atan2(160,280)*180/Math.PI)<.2);
  const before=await state();await page.setViewportSize({width:1366,height:768});await page.waitForTimeout(200);assert.deepEqual(await state(),before);
  await page.setViewportSize({width:1440,height:900});
  await page.locator('#turn-announcement').waitFor({state:'hidden'});await page.waitForTimeout(400);assert.equal(await page.locator('#turn-announcement').isHidden(),true);
  record('High-DPI pixels increase sharpness while mouse aiming and game state survive resize; phase notices expire without repeating');
  await page.evaluate(()=>{const {host}=window.__flockDebug;host.submit(host.command('ARM_SHOT',{}));});
  await page.locator('#rink-power-lock').waitFor();
  assert.equal(await page.locator('#turn-announcement').isHidden(),true);
  await page.locator('#pause').click();await page.locator('#pause-overlay [data-action="pause"]').click();
  assert.equal((await state()).context.phase,'adjust');assert.equal(await page.locator('#turn-announcement').isHidden(),true);
  await page.evaluate(()=>{const {host}=window.__flockDebug;host.submit(host.command('ARM_SHOT',{}));});
  assert.equal(await page.locator('#turn-announcement').isHidden(),true);
  await page.evaluate(()=>{const {host}=window.__flockDebug;host.submit(host.command('CANCEL_SHOT',{}));host.submit(host.command('CANCEL_SHOT',{}));});
  assert.equal((await state()).context.phase,'select');assert.equal(await page.locator('#turn-announcement').isHidden(),true);
  await page.evaluate(()=>{
    const {host,world}=window.__flockDebug;
    host.submit(host.command('SELECT_BALL',{ballTypeId:'normal'}));host.submit(host.command('ARM_SHOT',{}));host.submit(host.command('FIRE',{}));
    const s=host.getSnapshot();world.rollback(s.currentShotId);host.completeShot(s.context.sessionId,s.currentShotId,[]);
  });
  assert.equal(await page.locator('#turn-announcement[data-kind="score"]').isVisible(),true);
  assert.equal(await page.locator('.recap-unchanged').textContent(),'分数不变');
  assert.doesNotMatch(await page.locator('#turn-announcement').textContent(),/±0/);
  await page.locator('.notice-card[data-phase="select"]').waitFor();
  await page.locator('#pause').click();await page.locator('#pause-overlay [data-action="pause"]').click();
  assert.equal(await page.locator('#turn-announcement').isHidden(),true);
  await page.evaluate(()=>window.__flockDebug.host.retry());
  assert.equal(await page.locator('.notice-card[data-phase="select"]').isVisible(),true);
  record('Each phase appears once per turn across unlock, cancel and resume; next turn and restarted games receive fresh notices');
  const circles=await page.evaluate(()=>{
    const {host,world}=window.__flockDebug;host.retry();
    world.seedBalls([{id:'r',ownerId:'A',typeId:'repel',x:180,y:120,radius:18,inPlay:true},{id:'a',ownerId:'A',typeId:'attract',x:240,y:120,radius:18,inPlay:true},{id:'s',ownerId:'A',typeId:'sticky',x:300,y:120,radius:18,inPlay:true}]);
    const scene=world.scene,g=scene.graphics,original=g.strokeCircle,calls=[];
    g.strokeCircle=function(x,y,r){calls.push({x,y,r});return original.call(this,x,y,r);};scene.update(0,0);g.strokeCircle=original;
    return calls.filter(c=>c.y===120);
  });
  assert.deepEqual(circles.map(c=>c.r),[18,18,18]);await page.locator('#turn-announcement').waitFor({state:'hidden'});
  await page.screenshot({path:`${out}/01-clean-birds.png`});record('Resting Repel and Attract birds have only their normal body outline, with no permanent extra rings');
  await page.evaluate(()=>window.__flockDebug.host.retry());await page.evaluate(() => window.__flockDebug.host.requestCalibration());await startSimulation(page);
  await capture('neutral',100);await capture('close',50);await capture('far',180);
  await panel.locator('[data-role="confirm-direction"]').check();await panel.locator('[data-action="save"]').click();
  await page.waitForFunction(()=>window.__flockDebug.host.getContext().motionEnabled);
  await panel.locator('#contact-connect').click();await page.waitForFunction(()=>window.__flockDebug.host.getContext().contactEnabled);
  await setGloves(page, { distance: Number('50') });await setGloves(page, { midpointY: Number('45') });
  await page.mouse.move(0,0);await page.locator('#turn-announcement').waitFor({state:'hidden'});
  const ids=['normal','repel','attract','sticky'], copies=[];
  for(let i=0;i<4;i++){
    await setGloves(page, { midpointX: Number(String(40+i*80)) });
    await page.locator(`#inventory [data-ball="${ids[i]}"].glove-focused`).waitFor({timeout:6000});
    const bubble=page.locator(`#bird-info-${ids[i]}`);await bubble.waitFor();copies.push(await bubble.textContent());
    assert.equal(await page.locator('#inventory .bird-tooltip:visible').count(),1);
    const box=await bubble.boundingBox();assert.ok(box.x>=0 && box.x+box.width<=1440 && box.y+box.height<=900);
    assert.equal((await state()).context.selectedBallId,null);assert.equal((await state()).shotsTaken,0);
    await page.screenshot({path:`${out}/hover-${ids[i]}.png`});
  }
  assert.equal(new Set(copies).size,4);
  await setGloves(page, { midpointY: Number('145') });await page.waitForFunction(()=>!window.__flockDebug.host.getSnapshot().feedback?.focusedBallId);
  assert.equal(await page.locator('#inventory .bird-tooltip:visible').count(),0);
  record('Real synthetic glove frames hover all four horizontal slots, show distinct ability bubbles, and clear on exit without selecting or spending birds');
  await setGloves(page, { midpointX: Number('120') });await setGloves(page, { midpointY: Number('45') });
  await page.locator('#inventory [data-ball="repel"].glove-focused').waitFor();
  await setGloves(page, { distance: 120, angle: 85 });
  await page.waitForFunction(() => window.__flockDebug.motion.controller.diagnostics.observation?.r > .3);
  await panel.locator('#contact-disconnect').click();
  await page.waitForFunction(() => document.querySelector('#bird-info-repel .bird-confirm-hint')?.textContent === '双手靠近并保持');
  await setGloves(page, { distance: 50 });
  await page.waitForFunction(() => {
    const progress = parseFloat(document.querySelector('#glove-cursor').style.getPropertyValue('--dwell'));
    return progress > 0 && progress < 360;
  });
  await page.waitForFunction(()=>window.__flockDebug.host.getContext().selectedBallId==='repel');
  assert.equal((await state()).shotsTaken,0);record('The same top-camera target retains close-pose dwell selection when contact confirmation is disabled');
  await setGloves(page, { midpointY: Number('145') });
  await page.evaluate(()=>window.__flockDebug.host.start('duel',0,'motion'));
  await page.waitForFunction(()=>window.__flockDebug.host.getContext().motionEnabled);
  assert.equal(await page.locator('#inventory-a').isVisible(),true);assert.equal(await page.locator('#inventory').isVisible(),false);
  await page.evaluate(()=>{
    const {host,world}=window.__flockDebug;
    host.submit(host.command('SELECT_BALL',{ballTypeId:'normal'}));host.submit(host.command('ARM_SHOT',{}));host.submit(host.command('FIRE',{}));
    const s=host.getSnapshot();world.rollback(s.currentShotId);host.completeShot(s.context.sessionId,s.currentShotId,[]);
  });
  assert.equal((await state()).context.activePlayerId,'B');
  assert.equal(await page.locator('#inventory').isVisible(),true);assert.equal(await page.locator('#inventory-a').isVisible(),false);
  const row=await page.locator('#inventory').boundingBox(),video=await page.locator('#rink-camera').boundingBox();
  assert.ok(row.y+row.height<video.y && Math.abs(row.width-video.width)<2);
  await page.screenshot({path:`${out}/duel-camera.png`});record('Duel camera keeps one aligned four-bird row and switches it to the active team');
  await page.evaluate(()=>{
    const {host,world}=window.__flockDebug;host.start('solo',0,'keyboard');
    for(const type of ['normal','repel','attract','sticky']){
      host.submit(host.command('SELECT_BALL',{ballTypeId:type}));host.submit(host.command('ARM_SHOT',{}));host.submit(host.command('FIRE',{}));
      const s=host.getSnapshot();world.rollback(s.currentShotId);host.completeShot(s.context.sessionId,s.currentShotId,[]);
    }
  });
  assert.equal((await state()).context.scene,'result');assert.equal(await page.locator('.recap-unchanged').textContent(),'分数不变');
  assert.doesNotMatch(await page.locator('#turn-announcement').textContent(),/±0/);
  await page.waitForTimeout(350);await page.screenshot({path:`${out}/score-unchanged.png`});
  await page.locator('[data-language]').first().selectOption('en');
  assert.equal(await page.locator('.recap-unchanged').textContent(),'No score change');
  assert.equal(await page.locator('.recap-unchanged').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  assert.equal(await page.locator('#result-overlay').isVisible(),false);
  await page.locator('#turn-announcement').waitFor({state:'hidden'});assert.equal(await page.locator('#result-overlay').isVisible(),true);
  assert.equal(await page.locator('.final-shot-recap').count(),0);
  record('Final-shot feedback appears briefly before results, with no permanent duplicate recap');
  assert.equal(await page.locator('#result-overlay h2').textContent(),'Defeat');
  assert.equal(await panel.locator('#control-result h2').textContent(),'Defeat');
  await page.locator('[data-language]').first().selectOption('zh-CN');
  assert.equal(await page.locator('#result-overlay h2').textContent(),'失败');
  await page.screenshot({path:`${out}/result-defeat.png`});
  await page.evaluate(()=>{
    const {host,world}=window.__flockDebug;host.start('solo',4,'keyboard');const balls=[];
    for(const [i,type] of ['normal','repel','attract','sticky'].entries()){
      host.submit(host.command('SELECT_BALL',{ballTypeId:type}));host.submit(host.command('ARM_SHOT',{}));host.submit(host.command('FIRE',{}));
      const s=host.getSnapshot();world.rollback(s.currentShotId);
      balls.push({id:'score-'+i,x:[65,110,370,415][i],y:230,ownerId:'A',typeId:type,radius:18,inPlay:true});
      host.completeShot(s.context.sessionId,s.currentShotId,balls);
    }
  });
  assert.equal((await state()).result.passed,true);
  await page.locator('#result-overlay').waitFor();
  assert.equal(await page.locator('#result-overlay h2').textContent(),'胜利！');
  assert.match(await page.locator('#result-overlay').textContent(),/喜笑颜开/);
  assert.equal(await panel.locator('#control-result h2').textContent(),'胜利！');
  await page.screenshot({path:`${out}/result-victory.png`});
  const result=await state();await panel.locator('[data-language]').first().selectOption('en');
  assert.equal(await page.locator('#result-overlay h2').textContent(),'Victory!');
  assert.match(await page.locator('#result-overlay').textContent(),/When Smiles Bloom/);
  assert.deepEqual(await state(),result);
  record('Victory and defeat are explicit in both languages and both windows, including the final level');
  assert.deepEqual(errors,[]);
}catch(e){errors.push(String(e));await page.screenshot({path:`${out}/failure.png`,fullPage:true});throw e;}
finally{await writeFile(`${out}/report.json`,JSON.stringify({checks,errors},null,2));await browser.close();}
