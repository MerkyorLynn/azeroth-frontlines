// Offline browser fixture. Only the in-memory .invalid copy can control the battle clock.
const {probePage,fixtureOrigin,fixtureBundle}=require('./probe.cjs');
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const out=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'af-progression-'));
const base=fixtureOrigin+'/azeroth-frontlines/';
console.log('QA',out);
(async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--use-gl=angle']});
 const batches=[],errors=[];
 let holdFinish=false,resumeFinish;
 const delayedFinish=new Promise(resolve=>{resumeFinish=resolve});
 const page=await probePage(b,{viewport:{width:390,height:844},offline:true,hasTouch:true,deviceScaleFactor:1.5});
 page.setDefaultTimeout(12000);
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
   const url=route.request().url();
   if(!url.startsWith(base)){errors.push('unexpected origin');return route.abort()}
   const sub=new URL(url).pathname.slice('/azeroth-frontlines/'.length)||'index.html';
   if(sub==='events'){
    const batch=route.request().postDataJSON();
    batches.push(batch);
    if(holdFinish && batch.rows.some(r=>r[2]==='finish')){
     holdFinish=false;
     await delayedFinish;
    }
    return route.fulfill({status:204});
   }
   const file=path.resolve('dist',sub);
   if(!file.startsWith(path.resolve('dist')+path.sep)||!fs.existsSync(file))return route.abort();
   if(/^assets\/index-.*\.js$/.test(sub)){
    const src=fixtureBundle(url,fs.readFileSync(file,'utf8'));
    const body=src.replace(/fireSkyArrow:\(\)=>([\w$]+)\?\.sim\.fireSkyArrow\(\)/,
      'inspect:fn=>fn($1),$&');
    assert.notEqual(src===body,true);
    return route.fulfill({contentType:'application/javascript',body});
   }
   return route.fulfill({path:file});
 });
 const tap=(action,id)=>page.locator('[data-action="'+action+'"]'+(id?'[data-value="'+id+'"]':'')).first().tap();
 const state=()=>page.evaluate(()=>window.__AZEROTH_DEBUG__.getState());
 const shot=async name=>{
   await page.waitForTimeout(220);
   await page.screenshot({path:path.join(out,name+'.png')});
 };
 const save=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('azeroth.frontlines.v4')));
 const settle=(win=true)=>page.evaluate(w=>window.__AZEROTH_DEBUG__.forceSettleBattle(w),win);
 const start=async(stage)=>{
   await page.evaluate(n=>window.__AZEROTH_DEBUG__.startBattle({mode:'campaign',stage:n,ai:false}),stage);
   await page.waitForSelector('#field canvas');
 };
 const viewport=(width,height)=>page.setViewportSize({width,height});
 const sizes=[[320,568],[375,600],[390,844],[568,320],[844,390],[1360,860]];
 const nudge=page.locator('#guide.arrow-nudge');
 const visible=async sel=>assert(await page.locator(sel).first().evaluate(el=>{
   const r=el.getBoundingClientRect();
   return r.x>=0 && r.y>=0 && r.right<=innerWidth+.5 && r.bottom<=innerHeight+.5 &&
     el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
 }),sel);
 const idle=async(seconds,energy,rest=5)=>page.evaluate(([elapsed,fee,gap])=>{
    window.__AZEROTH_DEBUG__.inspect(c=>{
      c.sim.elapsed=elapsed;c.sim.elixir[0]=fee;c.lastInput=elapsed-gap;c.hud();
    });
 },[seconds,energy,rest]);
 const deploy=()=>page.evaluate(()=>window.__AZEROTH_DEBUG__.deploy(0,4.2,3));
 try{
   await page.goto(base+'?hall=1');
   await tap('choose-faction','alliance');
   assert.equal(await page.locator('.muster-leader .discover-era').count(),1);
   await shot('muster');
   await tap('guide-sortie');
   await page.waitForSelector('#field canvas');
   await idle(12,1);
   assert.equal(await nudge.count(),0);
   await idle(12,8,0);
   assert(await deploy());
   await idle(12.25,1,0);
   assert.equal(await nudge.count(),0);
   await idle(12.4,7,0);
   assert(await page.evaluate(()=>window.__AZEROTH_DEBUG__.deploy(1,4.2,4.5)));
   await idle(12.5,1,0);
   await tap('card');
   await nudge.waitFor();
   assert.equal(await nudge.textContent(),'无需圣水 · 四位金将即刻驰援');
   await visible('#arrow');
   await shot('quick');
   await tap('arrow');
   assert.equal(await nudge.count(),0);
   await settle();
   assert.equal(await page.locator('.promotion').count(),1);
   assert.equal(await page.locator('[data-action=quick-talent]').count(),1);
   await tap('home');
   await start(2);
   assert(await deploy());
   await idle(11,1,5);
   assert.equal(await nudge.count(),0);
   await idle(12,4,5);
   assert.equal(await nudge.count(),0);
   await idle(13,2,4.5);
   await nudge.waitFor();
   const t=Date.now();
   await shot('idle');
   await nudge.waitFor({state:'detached',timeout:5800});
   assert(Math.abs(Date.now()-t-4200)<600);
   await idle(25,1,6);
   await tap('card');
   assert.equal(await nudge.count(),0);
   await settle();
   assert.equal(await page.locator('.promotion').count(),1);
   assert.equal(await page.locator('.pace-invite,[data-action=try-rapid]').count(),0);
   await visible('.promotion [data-action=forge-result]');
   await visible('.actions [data-action=again]');
   assert.equal(await page.locator('.outcome .actions [data-action=again]').innerText(),'下一关');
   await tap('again');
   await page.waitForSelector('#field canvas');
   assert(await deploy());
   await idle(13,1,0);
   await tap('card');
   assert.equal((await state()).battle.stage,3);
   assert(await page.locator('#arrow').isDisabled());
   assert.equal(await nudge.count(),0);
   await idle(28,1,0);
   assert(await page.locator('#arrow').isEnabled());
   await tap('card');
   await nudge.waitFor();
   holdFinish=true;
   await settle();
   for (const [w,h] of sizes) {
     await viewport(w,h);
     await shot('result-'+w);
     await visible('.outcome [data-action=again]');
     await visible('.promotion [data-action=forge-result]');
     assert(await page.locator('.promotion').evaluate(el=>{
       const r=el.getBoundingClientRect(), bar=document.querySelector('.outcome .actions').getBoundingClientRect();
       return r.bottom<=bar.top+0.5 && r.top>=0;
     }), 'clipped promotion '+w);
   }
   await viewport(390,844);
   const before=await save();
   const army=before.alliance;
   const old=army.deck.map(id=>army.cards[id].level);
   assert.equal(holdFinish,false,'finish batch should still be in flight');
   await tap('forge-result');
   const paid=()=>batches.flatMap(b=>b.rows).filter(r=>r[3]==='forge-paid');
   assert.equal(paid().length,0);
   resumeFinish();
   for(let i=0;i<30 && !paid().length;i++)await page.waitForTimeout(50);
   assert.equal(paid().length,1,'follow-up must not wait for the six-second heartbeat');
   const after=await save();
   const levels=army.deck.map(id=>after.alliance.cards[id].level);
   const count=levels.filter((v,i)=>v>old[i]).length;
   assert(count>=2);
   assert.equal(await page.locator('.promotion').count(),0);
   assert.equal(await page.locator('.promotion-done').count(),1);
   await shot('forged');
   assert.equal(await page.locator('.outcome [data-action=double]').count(),0);
   await page.locator('.outcome-scroll > details').first().locator('summary').click();
   assert.deepEqual((await state()).deck,army.deck);
   assert.equal(await page.locator('.promotion').count(),0);
   await tap('again');
   assert.equal((await state()).battle.stage,4);
   assert(await deploy());
   await idle(16,1,6);
   await tap('card');
   assert.equal(await nudge.count(),0);
   await settle(false);
   assert.equal(await page.locator('.promotion').count(),0);
   await tap('home');
   await tap('tab','deck');
   await page.waitForSelector('.forge-bar .discover-era');
   await tap('detail',244);
   for (const id of [244,144,145,136]) {
     if(id!==244)await tap('detail',id);
     await viewport(320,568);
     await page.locator('.era-option[data-era=origin]').tap();
     assert((await save()).origins.includes(id));
     await visible('.era-option[data-era=origin]');
     await shot('origin-'+id);
     await page.locator('.era-option[data-era=origin]').tap();
     assert((await save()).origins.includes(id));
     await page.locator('.era-option[data-era=classic]').tap();
     assert(!(await save()).origins.includes(id));
     if(id===144){
       await page.locator('.era-gallery').tap();
       await page.waitForSelector('.masterwork.painted-ready canvas');
       await tap('close');
     }
     await tap('close');
     if(id===145){
       await tap('switch');
       await tap('tab','deck');
     }
   }
   await page.evaluate(()=>{
     const k='azeroth.frontlines.v4',s=JSON.parse(localStorage.getItem(k));
     s.arenaPoints=1787; s.horde.cards[103].level=1;s.horde.cards[103].shards=15;
     localStorage.setItem(k,JSON.stringify(s));
   });
   await page.reload();
   await tap('tab','deck');
   await tap('detail',103);
   await tap('upgrade',103);
   await tap('forge-max',103);
   await tap('close');
   await tap('tab','honorShop');
   await shot('shop-320');
   const points=(await state()).talentPoints;
   await page.locator('.talent-bundles .five').tap();
   assert.equal((await state()).talentPoints,points+30);
   assert.equal((await state()).arenaPoints,1487);
   await viewport(844,390);
   await shot('shop-844');
   const target=page.locator('.shard-bundles .five').first();
   const card=Number(await target.getAttribute('data-value'));
   const shards=(await state()).heroShards[card];
   await target.tap();
   assert.equal((await state()).heroShards[card],shards+75);
   assert.equal((await state()).arenaPoints,1112);
   const maximum=page.locator('.talent-bundles .maximum');
   assert.match(await maximum.innerText(),/18/);
   assert.match(await maximum.innerText(),/1080/);
   await maximum.tap();
   assert.equal((await state()).arenaPoints,32);
   assert.equal((await state()).talentPoints,points+30+108);
   assert(await maximum.isDisabled() && await target.isDisabled());
   for (const [w,h] of sizes) {
     await viewport(w,h);
     await start(2);
     // Each viewport is a fresh scenario. The previous one spent its arrow without settling.
     await page.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(c=>{c.sim.store.data.skyArrowCount=2;c.sim.store.save()}));
     assert(await deploy());
     await idle(13,1,0);
     await tap('card');
     await nudge.waitFor();
     const bounds=await nudge.evaluate(el=>{
       const rect=q=>document.querySelector(q).getBoundingClientRect();
       const box=el.getBoundingClientRect(), hand=rect('.hand'),field=rect('#field'),arrow=rect('#arrow');
       const disjoint=b=>box.top>=b.bottom-.5 || box.bottom<=b.top+.5 || box.left>=b.right-.5 || box.right<=b.left+.5;
       const fee=rect('.drop-note.fee-note');
       const inside=fee.height>0 && fee.top>=field.top-.5 && fee.bottom<=field.bottom+.5;
       if (!inside) throw Error('fee bounds '+[fee.top,fee.bottom]+' field '+[field.top,field.bottom]);
       return {clear:[hand,field,arrow].every(disjoint),fits:el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1};
     });
     await shot('nudge-'+w);
     assert.deepEqual(bounds,{clear:true,fits:true},'nudge '+w);
     await visible('#arrow');
     await visible('.hand .unit');
     await tap('arrow');
     assert.equal(await nudge.count(),0);
   }
   await start(3);
   assert(await deploy());
   await page.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(c=>{c.sim.store.data.skyArrowCount=0}));
   await idle(29,1,7);
   await tap('card');
   assert.equal(await nudge.count(),0);
   await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
   await page.waitForTimeout(450);
   const rows=batches.flatMap(b=>b.rows);
   assert(rows.some(r=>r[3]==='forge-paid'&&r[4]==='result:'+count&&r[7]===levels.reduce((a,b)=>a+b,0)));
   assert(rows.some(r=>r[3]==='arrow-reminder'&&r[4]==='short'));
   assert(rows.some(r=>r[3]==='arrow-reminder'&&r[4]==='idle'));
   const report=JSON.parse(require('node:child_process').execFileSync('python3',['-B','-c',`
import tempfile,json,sys
from pathlib import Path
sys.path.insert(0,str(Path('tools/insights').resolve()))
import store
with tempfile.TemporaryDirectory() as tmp:
 store.ROOT=Path(tmp)
 store.DB=store.ROOT/'fixture.sqlite3'
 store.init()
 for batch in json.load(sys.stdin):
  store.ingest(batch)
  store.ingest(batch)
 print(json.dumps(store.report(1)['progression']))
`],{input:JSON.stringify(batches),encoding:'utf8'}));
   console.log('Replay',JSON.stringify(report));
   assert.equal(report.forge.result.paid,1);
   assert.equal(report.forge.upgrade.paid,1);
   assert.equal(report.forge.max.paid,1);
   assert.equal(report.arrows.find(r=>r.used===1).finished,1);
   assert.deepEqual(errors,[]);
   console.log('PASS progression');
 }catch(e){await shot('failure');throw e}
 finally{resumeFinish();await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
