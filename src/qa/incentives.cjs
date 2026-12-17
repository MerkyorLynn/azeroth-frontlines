// Offline browser fixture. Only the in-memory .invalid copy can trigger the enemy cast.
const {probePage,fixtureOrigin,fixtureBundle}=require('./probe.cjs');
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const out=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'frontlines-receipts-'));
const base=fixtureOrigin+'/azeroth-frontlines/';
console.log('QA',out);
(async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--use-gl=angle']});
 const batches=[],errors=[];
 const page=await probePage(b,{viewport:{width:390,height:844},offline:true,hasTouch:true,deviceScaleFactor:2});
 page.setDefaultTimeout(12000);
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
   const url=route.request().url();
   if(!url.startsWith(base)){errors.push('unexpected origin');return route.abort()}
   const sub=new URL(url).pathname.slice('/azeroth-frontlines/'.length)||'index.html';
   if(sub==='events'){
    batches.push(route.request().postDataJSON());
    return route.fulfill({status:204});
   }
   const file=path.resolve('dist',sub);
   if(!file.startsWith(path.resolve('dist')+path.sep)||!fs.existsSync(file))return route.abort();
   if(/^assets\/index-.*\.js$/.test(sub)){
    const src=fixtureBundle(url,fs.readFileSync(file,'utf8'));
    const body=src.replace(/fireSkyArrow:\(\)=>([\w$]+)\?\.sim\.fireSkyArrow\(\)/,
      // This AI-off UI fixture starts after the first boss's legal flare gate.
      'enemyCast:()=>{const g=$1.sim;if(g.stage===5){g.bossSpawnAt=18;g.elapsed=52}return g.fireSkyArrow(1)},inventory:n=>{$1.sim.store.data.skyArrowCount=n},$&');
    assert.notEqual(src===body,true);
    return route.fulfill({contentType:'application/javascript',body});
   }
   return route.fulfill({path:file});
 });
 const tap=(action,id)=>page.locator('[data-action="'+action+'"]'+(id?'[data-value="'+id+'"]':'')).first().tap();
 const state=()=>page.evaluate(()=>window.__AZEROTH_DEBUG__.getState());
 const shot=label=>page.screenshot({path:path.join(out,label+'.png')});
 const tip=page.locator('.counter-call');
 try{
   await page.goto(base+'?hall=1');
   await tap('choose-faction','alliance');
   await tap('guide-sortie');
   await page.waitForSelector('#field canvas');
   assert(await page.evaluate(()=>[0,1].every(i=>window.__AZEROTH_DEBUG__.deploy(i,4.2,3+i))));
   const before=await state();
   await page.evaluate(()=>{
     window.adCalls=0;
     window.azerothRewardedVideo=async()=>{window.adCalls++;return true};
   });
   const reportWin=await page.evaluate(()=>window.__AZEROTH_DEBUG__.forceSettleBattle(true));
   const after=await state();
   assert.equal(reportWin.rewards.heroShards,12);
   assert.equal(after.arenaPoints-before.arenaPoints,reportWin.rewards.arenaPoints);
   assert.equal(after.daily.skyArrowCount,before.daily.skyArrowCount+1);
   assert.equal(await page.locator('[data-action=double],.af-feedback,.ad').count(),0);
   await tap('home');
   assert.equal(await page.locator('[data-action=ad-arrow]').count(),0);
   await tap('tab','deck');
   await tap('detail',201);
   assert.equal(await page.locator('[data-action=training]').count(),0);
   assert.equal((await state()).daily.adsWatchedToday,0);
   assert.equal(await page.evaluate(()=>window.adCalls),0);
   await tap('close');
   const start=async (stage,inventory=2)=>{
     await page.evaluate(([stage,n])=>{
       const d=window.__AZEROTH_DEBUG__;
       d.startBattle({mode:'campaign',stage,ai:false});
       d.inventory(n);
     },[stage,inventory]);
     await page.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle?.phase==='combat');
   };
   const cast=()=>page.evaluate(()=>window.__AZEROTH_DEBUG__.enemyCast());
   await start(5);
   await page.evaluate(()=>{
     window.counterTimes=[];
     const observer=new MutationObserver(records=>{
       for(const record of records)for(const node of [...record.addedNodes,...record.removedNodes]){
         if(node.matches?.('.counter-call')){
           window.counterTimes.push([performance.now(),window.__AZEROTH_DEBUG__.getState().battle.elapsed]);
           if(window.counterTimes.length===2)observer.disconnect();
         }
       }
     });
     observer.observe(document.querySelector('.console'),{childList:true});
   });
   assert.equal(await cast(),true);
   await tip.waitFor({state:'visible'});
   assert.equal(await tip.textContent(),'四金援军待命 · 点击反击');
   assert.equal(await tip.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
   assert.notEqual(await page.locator('#arrow').evaluate(el=>getComputedStyle(el).animationName),'none');
   await shot('boss-five');
   const field=await page.locator('#field').boundingBox();
   const card=await page.locator('.hand [data-action=card]').first().boundingBox();
   const hand=(await state()).battle.hand;
   await page.mouse.move(card.x+card.width/2,card.y+card.height/2);
   await page.mouse.down();
   await page.mouse.move(field.x+field.width*.28,field.y+field.height*.65,{steps:6});
   assert(await tip.isVisible());
   await page.mouse.up();
   assert.notDeepEqual((await state()).battle.hand,hand);
   await tip.waitFor({state:'detached',timeout:7000});
   const [show,hide]=await page.evaluate(()=>window.counterTimes);
   const duration=hide[1]-show[1], wall=(hide[0]-show[0])/1000;
   console.log('Observed hint seconds', {duration,wall});
   // The combat clock advances, but can deliberately run slower than wall time.
   assert(duration>0 && wall>=3 && wall<=4);
   assert.equal(await cast(),false);
   await page.waitForTimeout(400);
   assert.equal(await tip.count(),0);
   await page.setViewportSize({width:568,height:320});
   await page.emulateMedia({reducedMotion:'reduce'});
   await start(10);
   assert(await cast());
   await tip.waitFor({state:'visible'});
   assert.equal(await page.locator('#arrow').evaluate(el=>getComputedStyle(el).animationName),'none');
   await shot('boss-ten');
   await tap('arrow');
   assert((await state()).battle.usedSkyArrowThisMatch);
   assert.equal(await tip.count(),0);
   for(const [stage,n,used] of [[5,0,false],[10,2,true],[4,2,false]]){
     await start(stage,n);
     if(used){
       assert(await page.locator('#arrow').isDisabled());
       assert.equal(await tip.count(),0);
       await page.locator('#arrow:enabled').waitFor({timeout:45000});
       assert((await state()).battle.elapsed>=28-1e-8);
       await tap('arrow');
       assert((await state()).battle.usedSkyArrowThisMatch);
     }
     assert.equal(await cast(),stage!==4);
     await page.waitForTimeout(420);
     assert.equal(await tip.count(),0);
   }
   assert.deepEqual(errors,[]);
   console.log('PASS boss time',duration,'reduced motion, counter, empty, used, normal stage');
   const report=require('node:child_process').execFileSync('python3',['-IB','-c',`
import json,sys,tempfile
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
 r=store.report(1)
 assert r['totals']['visits']==1
 print(json.dumps(r['incentives']))
`],{input:JSON.stringify(batches),encoding:'utf8'});
   const result=JSON.parse(report);
   console.log(result);
   for(const name of ['double','ad-arrow','training']){
     const g=result[name];
     assert(g,name+' history schema');
     for(const field of ['clicks','started','completed','paid','cancel','error','demo','host','pending','blocked','grant_error','legacy','users','paid_users'])
       assert.equal(g[field],0,name+' '+field);
   }
   const rows=batches.flatMap(x=>x.rows);
   assert.equal(rows.filter(x=>x[2]==='finish').length,1);
   assert.equal(rows.filter(x=>['reward','vote'].includes(x[2])).length,0);
   assert.equal(rows.filter(x=>x[2]==='button' && ['double','ad-arrow','training'].includes(x[3])).length,0);
   fs.writeFileSync(path.join(out,'incentives.json'),report);
   console.log('PASS one isolated settlement, duplicate batch dedup and no ads or votes');
 }catch(e){await shot('failure');console.log(errors);throw e}
 finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
