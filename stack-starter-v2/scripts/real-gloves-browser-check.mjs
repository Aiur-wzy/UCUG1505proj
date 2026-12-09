// Local regression fixture: pass the two original screenshots as arguments. No photos are bundled.
import { createServer } from 'vite';
import { createRequire } from 'node:module';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
const { chromium } = createRequire(import.meta.url)(process.env.FLOCK_PLAYWRIGHT || 'playwright-core');
const photos = await Promise.all(process.argv.slice(2).map(async p=>'data:image/png;base64,'+(await readFile(p)).toString('base64')));
const out='test-results/real-gloves';
await mkdir(out,{recursive:true});
const server=await createServer({server:{host:'127.0.0.1',port:4193,strictPort:true,open:false}});
await server.listen();
const browser=await chromium.launch({headless:true,executablePath:process.env.FLOCK_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
try {
 const page=await browser.newPage({viewport:{width:1008,height:1180}});
 await page.goto('http://127.0.0.1:4193/dev/motion.html');
 const report=await page.evaluate(async photos=>{
 const {PairTracker,SingleGloveGate}=await import('/src/motion/tracking.ts');
 const {colorConfig}=await import('/src/motion/colors.ts');
 const images=await Promise.all(photos.map(async src=>{const i=new Image();i.src=src;await i.decode();return i}));
 const canvas=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c};
 const worker=new Worker('/generated/vision.worker.js');
 const send=(msg,transfer=[])=>new Promise((ok,bad)=>{worker.onmessage=({data})=>data.kind==='ERROR'?bad(Error(data.message)):ok(data);worker.onerror=e=>bad(Error(e.message));worker.postMessage(msg,transfer)});
 const config=colorConfig('green-green');
 const viewport=[[20,78],[21,74]];
 const src=images.map((im,i)=>{const c=canvas(768,576);c.getContext('2d').drawImage(im,...viewport[i],768,576,0,0,768,576);return c});
 // Hand-labelled silhouettes include the white fingertips, logos and shadows.
 const parts=[
 [0,409,237,'M332 285 L349 239 L358 193 Q365 154 404 158 L437 161 L479 175 L508 197 L479 250 L450 282 L410 299 L386 319 L345 307 Z'],
 [0,674,431,'M608 383 L621 359 L665 349 L715 355 L728 381 L735 488 L714 506 L677 510 L622 452 Z'],
 [1,350,280,'M282 375 L282 282 L296 176 L321 170 L328 141 L368 135 L406 157 L403 249 L436 242 L417 340 L392 379 L349 407 L294 399 Z']
 ];
 const base=canvas(768,576),bg=base.getContext('2d');
 bg.drawImage(src[0],0,0);
 const sprites=parts.map(([idx,x,y,d])=>{
 const c=canvas(768,576),ctx=c.getContext('2d'),path=new Path2D(d);
 ctx.translate(-viewport[idx][0],-viewport[idx][1]);ctx.clip(path);ctx.drawImage(images[idx],0,0);
 if(!idx){bg.save();bg.translate(-20,-78);bg.clip(path);bg.filter='grayscale(1)';bg.drawImage(images[0],0,0);bg.restore()}
 return {c,x:x-viewport[idx][0],y:y-viewport[idx][1]};
 });
 const cases=[
 ['原图 · 握拳',[[0,389,159],[1,654,353]],0],
 ['原图 · 张掌',[[2,329,206]],1],
 ['上下',[[0,384,116],[1,384,460]]],
 ['左右',[[0,113,286],[1,651,286]]],
 ['左上 / 右下',[[0,100,90],[1,682,481]]],
 ['右上 / 左下',[[0,672,94],[1,84,484]]],
 ['近距离',[[0,299,270],[1,472,270]]],
 ['张掌 + 握拳',[[2,252,270],[1,565,302]]],
 ...[96,288,480,672].map((x,i)=>['单手选球 '+(i+1),[[2,x,97]]]),
 ['左侧部分出框',[[0,36,265],[1,452,187]]],
 ['右侧部分出框',[[0,211,136],[1,746,370]]],
 ['空背景',[]]];
 const sheet=canvas(1008,1440),display=sheet.getContext('2d');
 display.fillStyle='#162f2d';display.fillRect(0,0,sheet.width,sheet.height);
 const rows=[];
 for(const [v,hue,span,sat,val] of [[1,120,18,.4,.25],[2,120,25,.3,.2],[3,config.colors[0].hueDeg,config.colors[0].halfWidthDeg,config.colors[0].saturationMin,config.colors[0].valueMin]]){
 const colors=config.colors.map(c=>({...c,hueDeg:hue,halfWidthDeg:span,saturationMin:sat,valueMin:val}));
 await send({kind:v===1?'INIT':'CONFIG',generation:1,protocol:'1.0',configVersion:v,opencvUrl:location.origin+'/vendor/opencv/opencv-4.13.0.js',config:{...config,colors}});
 for(const [index,[name,hands,original]] of cases.entries()){
 const frame=canvas(768,576),ctx=frame.getContext('2d');
 ctx.drawImage(original==null?base:src[original],0,0);
 if(original==null) for(const [id,x,y] of hands){const s=sprites[id];ctx.drawImage(s.c,x-s.x,y-s.y)}
 const raw=canvas(768,576),r=raw.getContext('2d');r.translate(768,0);r.scale(-1,1);r.drawImage(frame,0,0);
 const bitmap=await createImageBitmap(raw);
 const {candidates}=await send({kind:'FRAME',bitmap,token:{generation:1,configVersion:v,frameId:index,sampleAtMs:index*50}},[bitmap]);
 const tracker=new PairTracker(),gate=new SingleGloveGate();
 let pts=[],p;
 for(let t=0;t<=500;t+=50){
 p=tracker.update(candidates,'green-green',320,t);
 const single=gate.update(!p.valid&&p.reason==='COLOR_MISSING'?tracker.singleCursor(candidates,'green-green',320,240):null,t,-Infinity);
 pts=p.valid?[p.pair.anchor,p.pair.guide].map(a=>[a.x*320,a.y*320]):single?[[single.x*320,single.y*240]]:[];
 }
 const err=Math.max(0,...hands.map(([,x,y])=>Math.min(...pts.map(([a,b])=>Math.hypot(a-x/2.4,b-y/2.4)))));
 const pass=pts.length===hands.length && err<20;
 rows.push({v,name,expected:hands.length,found:pts.length,errorPx:Number.isFinite(err)?+err.toFixed(1):null,pass,areas:candidates.anchor.map(a=>a.areaPx)});
 if(v===3){
 const x=index%3*336+8,y=Math.floor(index/3)*288+8;
 display.drawImage(frame,x,y,320,240);
 display.fillStyle=pass?'#c6ffb4':'#ffaf99';display.font='16px Microsoft YaHei';display.fillText(name+'   ·   '+pts.length+' / '+hands.length,x+4,y+264);
 display.strokeStyle='#ff36b5';display.lineWidth=2;display.beginPath();
 pts.forEach(([a,b],i)=>i?display.lineTo(a+x,b+y):display.moveTo(a+x,b+y));display.stroke();
 for(const [a,b] of pts){display.beginPath();display.arc(x+a,y+b,6,0,2*Math.PI);display.fillStyle='white';display.fill();display.stroke()}
 }
 }
 }
 worker.terminate();return {rows,png:sheet.toDataURL()};
 },photos);
 await writeFile(out+'/positions.png',Buffer.from(report.png.split(',')[1],'base64'));
 await writeFile(out+'/report.json',JSON.stringify(report.rows,null,2));
 for(const v of [1,2,3]){const a=report.rows.filter(r=>r.v===v);console.log(v,a.filter(r=>r.pass).length,a.length,JSON.stringify(a.slice(0,2)),a.filter(r=>!r.pass).map(r=>r.name));if(v===3 && a.some(r=>!r.pass))process.exitCode=1}
}finally{await browser.close();await server.close()}
