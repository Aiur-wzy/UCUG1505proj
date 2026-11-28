import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
const {chromium}=createRequire(import.meta.url)(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const out='test-results/sticky-render';await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
const context=await browser.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:2});
const page=await context.newPage(),errors=[],checks=[];context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
try {
  await page.goto('http://127.0.0.1:4173/dev/game.html');await page.locator('#start-game:not([disabled])').waitFor();await page.locator('#start-game').click();
  for(const aim of [-30,0,30]) {
    await page.evaluate(aim=>{
      const {host,world,stepFrames}=window.__flockDebug;host.start('solo',0,'keyboard');
      const a=aim*Math.PI/180;
      world.seedBalls([{id:'blue-target',ownerId:'A',typeId:'attract',x:240+Math.sin(a)*110,y:680-Math.cos(a)*110,radius:18,inPlay:true}]);
      host.submit(host.command('SELECT_BALL',{ballTypeId:'sticky'}));host.submit(host.command('PREVIEW_SHOT',{aimDeg:aim,power01:.4}));host.submit(host.command('ARM_SHOT',{}));host.submit(host.command('FIRE',{}));
      for(let i=0;i<180&&!world.balls.some(b=>b.sticky?.phase==='attached');i++)stepFrames(1);
      world.setPaused(true);
    },aim);
    for(const reversed of [false,true]) {
      const result=await page.evaluate(async reversed=>{
        const {world,stepFrames}=window.__flockDebug;
        if(reversed)world.balls.reverse();
        const sticky=world.balls.find(b=>b.sticky),target=world.balls.find(b=>b.id==='blue-target');
        const active=sticky.sticky.phase==='attached',links=world.links.size;
        const sample=()=>new Promise(resolve=>world.scene.game.renderer.snapshot(image=>{
          const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const ctx=c.getContext('2d');ctx.drawImage(image,0,0);
          const scale=Number(world.scene.game.canvas.dataset.renderScale),pixels=[];
          for(let y=-13;y<=13;y++)for(let x=-13;x<=13;x++)if(x*x+y*y<169){pixels.push(...ctx.getImageData(Math.round((target.x+x)*scale),Math.round((target.y+y)*scale),1,1).data);}
          resolve(pixels);
        }));
        const bonded=await sample();sticky.sticky.phase='done';const clean=await sample();sticky.sticky.phase='attached';
        let changes=0;for(let i=0;i<bonded.length;i++)if(bonded[i]!==clean[i])changes++;
        return {active,links,changes,reversed,activation:sticky.sticky.activations};
      },reversed);
      assert.equal(result.active,true);assert.equal(result.links,1);assert.equal(result.activation,1);assert.equal(result.changes,0,JSON.stringify(result));
      checks.push({aim,...result});
    }
    const clip=await page.evaluate(()=>{
      const {world}=window.__flockDebug,r=world.scene.game.canvas.getBoundingClientRect(),scale=r.width/480;
      const xs=world.balls.map(b=>b.x),ys=world.balls.map(b=>b.y);
      return {x:r.x+(Math.min(...xs)-35)*scale,y:r.y+(Math.min(...ys)-40)*scale,width:(Math.max(...xs)-Math.min(...xs)+70)*scale,height:(Math.max(...ys)-Math.min(...ys)+75)*scale};
    });
    await page.screenshot({path:out+'/attached-'+aim+'.png',clip});
    await page.evaluate(()=>{const {world,stepFrames}=window.__flockDebug;world.setPaused(false);stepFrames(6);world.setPaused(true);});
    assert.equal(await page.evaluate(()=>window.__flockDebug.world.balls.some(b=>b.sticky?.phase==='attached')),true);
    await page.evaluate(()=>{const {world,stepFrames}=window.__flockDebug;world.setPaused(false);stepFrames(3600);});
    assert.equal(await page.evaluate(()=>window.__flockDebug.world.links.size),0);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS real sticky collisions retain attachment/movement/release; no bond pixels cover the partner in either draw order or any tested direction');
}finally{await writeFile(out+'/report.json',JSON.stringify({checks,errors},null,2));await browser.close();}
