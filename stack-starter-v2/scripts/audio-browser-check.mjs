import { createRequire, stripTypeScriptTypes } from 'node:module';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { startSimulation, setGloves } from './glove-test-input.mjs';
const { chromium } = createRequire(import.meta.url)(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const source = stripTypeScriptTypes(await readFile(new URL('../src/game/audio.ts',import.meta.url),'utf8'));
const moduleUrl = 'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const out = 'test-results/audio'; await mkdir(out,{recursive:true});
const browser = await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
const page = await browser.newPage(); const errors=[]; page.on('pageerror',e=>errors.push(e.message));
try {
  await page.goto('http://127.0.0.1:4173/dev/game.html'); await page.locator('#start-game:not([disabled])').waitFor();
  const waveforms=await page.evaluate(async moduleUrl=>{
    const {synthesizeCue,createSoundOutput,playSelectionCue,playSampleCue,masterVolume}=await import(moduleUrl), reports=[];
    if(masterVolume!==1.8) throw new Error('Expected another 20% above 1.5');
    const sample=await (await fetch('/audio/select-pluck.ogg')).arrayBuffer();
    const decoded=await new OfflineAudioContext(1,44100,44100).decodeAudioData(sample);
    const crowd=await new OfflineAudioContext(1,44100,44100).decodeAudioData(await (await fetch('/audio/victory-crowd.ogg')).arrayBuffer());
    const cues=['select','arm','settle','fire','collision','wall','repel','attract','victory','defeat','draw','selection-file','victory-file','mix'];
    for(const cue of cues){
      const versions=[];
      for(const volume of [1.5,1.8]) {
        const ctx=new OfflineAudioContext(2,44100*4,44100),output=createSoundOutput(ctx,ctx.destination,volume);
        if(cue==='selection-file') playSelectionCue(ctx,output,decoded);
        else if(cue==='victory-file') playSampleCue(ctx,output,crowd,.55);
        else if(cue==='mix') {for(const kind of cues.slice(0,11)) synthesizeCue(ctx,output,kind);playSelectionCue(ctx,output,decoded);playSampleCue(ctx,output,crowd,.55);}
        else synthesizeCue(ctx,output,cue);
        const buffer=await ctx.startRendering(); versions.push(buffer.getChannelData(0));
      }
      const [original,data]=versions,peak=data.reduce((m,v)=>Math.max(m,Math.abs(v)),0), energy=data.reduce((n,v)=>n+v*v,0)/data.length;
      const error=data.reduce((max,v,i)=>Math.max(max,Math.abs(v-original[i]*1.2)),0);
      reports.push({cue,peak,energy,tail:data.slice(163170).reduce((n,v)=>n+v*v,0),gainError:error});
    }
    return reports;
  },moduleUrl);
  for(const r of waveforms){ assert.ok(r.peak>.01 && r.peak<.95,JSON.stringify(r)); assert.ok(r.energy>1e-6 && r.tail===0,JSON.stringify(r)); assert.ok(r.gainError<1e-6,JSON.stringify(r)); }
  assert.equal(new Set(waveforms.map(r=>r.energy)).size,14);
  console.log('PASS all cues, applause/cheers and selection receive exactly another 20% gain; the combined mix remains below clipping');
  const opened=page.waitForEvent('popup');await page.locator('#start-game').click();const panel=await opened;
  await page.waitForFunction(()=>!!window.__flockDebug.world.scene.audio.selection && window.__flockDebug.world.scene.audio.context.state==='running');
  await page.evaluate(()=>{
    const audio=window.__flockDebug.world.scene.audio; window.selectionCalls=0; window.originalAudioPlay=audio.play.bind(audio);
    audio.play=(cue,...args)=>{if(cue==='select')window.selectionCalls++;window.originalAudioPlay(cue,...args);};
  });
  await page.locator('#inventory [data-ball=normal]').click();assert.equal(await page.evaluate(()=>window.selectionCalls),1);
  await page.evaluate(()=>window.__flockDebug.host.submit(window.__flockDebug.host.command('SELECT_BALL',{ballTypeId:'normal'})));
  assert.equal(await page.evaluate(()=>window.selectionCalls),1);
  await page.locator('#game canvas').focus();await page.keyboard.press('Escape');await page.keyboard.press('4');
  assert.equal(await page.evaluate(()=>window.selectionCalls),2);
  await page.keyboard.press('Escape');
  await page.evaluate(()=>window.__flockDebug.host.requestCalibration());await startSimulation(page);
  for(const [step,distance] of [['neutral',100],['close',50],['far',180]]) {
    await setGloves(page,{distance});await page.waitForTimeout(350);await panel.locator('[data-capture='+step+']').click();await panel.locator('[data-capture='+step+'][data-done]').waitFor({timeout:15000});
  }
  await panel.locator('[data-role=confirm-direction]').check();await panel.locator('[data-action=save]').click();
  await page.waitForFunction(()=>window.__flockDebug.host.getContext().motionEnabled);
  await setGloves(page,{distance:50,midpointX:40,midpointY:45});
  await page.waitForFunction(()=>window.__flockDebug.host.getContext().phase==='adjust');
  assert.equal(await page.evaluate(()=>window.selectionCalls),3);
  await panel.locator('[data-language]').selectOption('zh-CN');await page.waitForTimeout(300);
  assert.equal(await page.evaluate(()=>window.selectionCalls),3);
  await page.evaluate(()=>{const audio=window.__flockDebug.world.scene.audio;audio.play=window.originalAudioPlay;});
  await panel.locator('[data-input-source=keyboard]').click();
  console.log('PASS mouse, number keys and real synthetic glove selection each play one confirmation; rejected selections and language updates play none');
  const sounds=await page.evaluate(()=>{
    const {host,world,stepFrames}=window.__flockDebug, played=[];
    const audio=world.scene.audio, original=audio.play.bind(audio);
    audio.play=(cue,...args)=>{played.push(cue);original(cue,...args);};
    const shot=(type,aim,power)=>{
      host.retry(); host.submit(host.command('SELECT_BALL',{ballTypeId:type})); host.submit(host.command('PREVIEW_SHOT',{aimDeg:aim,power01:power})); host.submit(host.command('ARM_SHOT',{})); host.submit(host.command('FIRE',{})); stepFrames(3600);
    };
    shot('normal',65,1); shot('repel',0,.05); shot('attract',0,.05);
    host.retry(); world.seedBalls([{id:'impact-target',ownerId:'A',typeId:'normal',x:240,y:595,radius:18,inPlay:true}]);
    host.submit(host.command('SELECT_BALL',{ballTypeId:'normal'})); host.submit(host.command('PREVIEW_SHOT',{aimDeg:0,power01:.4})); host.submit(host.command('ARM_SHOT',{})); host.submit(host.command('FIRE',{})); stepFrames(3600);
    const triggered=[...played]; audio.muted=true; const mutedCleared=audio.active.size===0; audio.play('repel'); const mutedSilent=audio.active.size===0;
    audio.play=original; return {played:triggered,mutedCleared,mutedSilent};
  });
  for(const cue of ['fire','wall','collision','repel','attract']) assert.ok(sounds.played.includes(cue),JSON.stringify(sounds));
  assert.equal(sounds.played.filter(s=>s==='repel').length,1); assert.equal(sounds.played.filter(s=>s==='attract').length,1);
  assert.ok(sounds.mutedCleared && sounds.mutedSilent);
  assert.deepEqual(errors,[]); console.log('PASS real shots trigger walls, bird collisions and one cue per radial activation; mute cancels all voices');
  await writeFile(`${out}/report.json`,JSON.stringify({waveforms,sounds,errors},null,2));
}finally{await browser.close();}
