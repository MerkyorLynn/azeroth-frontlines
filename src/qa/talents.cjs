const { probePage, fixtureOrigin, fixtureBundle } = require('./probe.cjs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const out = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'frontlines-talents-'));
console.log('QA',out);
(async () => {
 const b = await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--use-gl=angle']});
 const batches=[];
 const base=fixtureOrigin+'/azeroth-frontlines/';
 try {
 const geometry=[];
 for(const side of ['horde','alliance'])for(const [width,height] of [
  [320,568], [375,600], [390,844], [568,320], [844,390]
 ]){
  const routeName=width===568?'lobby':width===844?'dismiss':'direct';
  const h=side==='horde', events=[], errors=[];
  const page=await probePage(b,{viewport:{width,height},deviceScaleFactor:2,isMobile:true,hasTouch:true,reducedMotion:h?'no-preference':'reduce',serviceWorkers:'block'});
  page.setDefaultTimeout(8500);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const url=route.request().url();
   if(!url.startsWith(base))return route.abort();
   const sub=new URL(url).pathname.slice('/azeroth-frontlines/'.length)||'index.html';
   if(sub==='events'){
    const batch=route.request().postDataJSON();
    batches.push(batch);
    events.push(...batch.rows);
    return route.fulfill({status:204});
   }
   const file=path.resolve('dist',sub);
   if(!file.startsWith(path.resolve('dist')+path.sep)||!fs.existsSync(file))return route.abort();
   if(/^assets\/index-.*\.js$/.test(sub)){
    const js=fs.readFileSync(file,'utf8');
    return route.fulfill({contentType:'application/javascript',body:fixtureBundle(url,js)});
   }
   return route.fulfill({path:file});
  });
  const action=(k,v)=>page.locator('[data-action="'+k+'"]'+(v===undefined?'':'[data-value="'+v+'"]')).first();
  const snap=k=>page.screenshot({path:path.join(out,side+'-'+k+'.png')});
  const state=()=>page.evaluate(()=>window.__AZEROTH_DEBUG__.getState().battle);
  const settle=()=>page.evaluate(()=>window.__AZEROTH_DEBUG__.forceSettleBattle(true));
  const tap=(key,value)=>action(key,value).tap();
  const info=()=>page.evaluate(()=>window.__AZEROTH_DEBUG__.getState());
  const count=(kind,name)=>events.filter(r=>r[2]===kind&&r[3]===name);
  const ready=page.locator('.stage2-ready');
  const visible=el=>{
    const r=el.getBoundingClientRect();
    return r.left>=0 && r.top>=0 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1 &&
      el.scrollWidth<=el.clientWidth+1 && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  };
  try{
    await page.goto(base+'?hall=1'+(h?'':'&pace=quick'));
    await tap('choose-faction',side);
    await tap('guide-sortie');
    await settle();
    await tap('guide-talents');
    await page.evaluate(()=>document.fonts.ready);
    const measure=el=>{
      const rect=el.getBoundingClientRect(),card=el.closest('.talent-coach').getBoundingClientRect();
      const page=document.querySelector('.page'),tree=document.querySelector('.sanctuary');
      const clip=page.getBoundingClientRect(),nav=document.querySelector('.home nav').getBoundingClientRect();
      const w=Math.max(0,Math.min(innerWidth,clip.right,rect.right)-Math.max(0,clip.left,rect.left));
      const h=Math.max(0,Math.min(innerHeight,nav.top,clip.bottom,rect.bottom)-Math.max(0,clip.top,rect.top));
      return {x:rect.x,y:rect.y,w:rect.width,h:rect.height,ratio:w*h/(rect.width*rect.height),
        cardX:card.x,cardY:card.y,scroll:[scrollY,page.scrollTop,tree.scrollTop],focus:document.activeElement===el};
    };
    const first=action('learn-first',0);
    const entry=await first.evaluate(measure), before=await info();
    assert.equal(before.firstStep,'talent');
    assert.equal(await first.innerText(),'立即点亮「磨砺」');
    assert.equal(entry.ratio,1);
    assert(entry.focus && await first.evaluate(visible));
    assert.deepEqual(entry.scroll,[0,0,0]);
    assert(await action('lesson-later').evaluate(visible));
    await snap('first-'+width);
    await page.touchscreen.tap(entry.x+entry.w/2,entry.y+entry.h/2);
    const next=await action('talent-stage2').evaluate(measure);
    assert.equal(next.ratio,1);
    assert.deepEqual([next.cardX,next.cardY],[entry.cardX,entry.cardY]);
    assert.equal((await info()).talentPoints,before.talentPoints-1);
    assert(await action('learn',0).isDisabled());
    assert.equal(await first.count(),0);
    geometry.push({side,width,height,entry,next});
    const order=[0,4,8,1,5,9,2];
    for(const i of order){
      if(i!==0){
        const node=action('learn',i);
        // Scroll the next row into the free space below the fixed invitation.
        await node.evaluate(el=>el.scrollIntoView({block:'end',behavior:'instant'}));
        await node.tap({timeout:3000});
      }
      await page.waitForTimeout(140);
      const s=await info();
      assert.equal(s.firstStep,'done');
      assert.equal(await ready.count(),1);
      assert(await ready.evaluate(card=>{
        const box=card.getBoundingClientRect(), tree=card.nextElementSibling.getBoundingClientRect();
        return box.bottom<=tree.top && tree.bottom<=document.querySelector('nav').getBoundingClientRect().top+1;
      }),'independent scrolling tree at '+width);
      assert((await ready.innerText()).includes(String(s.talentPoints)+' 点'));
      for(const key of ['talent-stage2','talent-study','home'])
        assert(await action(key).evaluate(visible),key+' '+width+' node='+i);
      assert.equal(await page.locator('.branches article').count(),3);
      assert(await page.locator('.branches').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if(i===0||i===2)await snap('ready-'+width+'-'+i);
    }
    if(routeName==='direct')await tap('talent-stage2');
    if(routeName==='dismiss')await tap('talent-study');
    if(routeName==='lobby'||routeName==='dismiss'){
      if(routeName==='dismiss'){
        assert.equal(await ready.count(),0);
        assert.equal((await info()).tab,'talents');
        await tap('learn',6);
        assert(await action('learn',6).isDisabled());
        assert.equal(await ready.count(),0);
        await tap('tab','battle');
      }else {
        await tap('home');
        await page.evaluate(()=>window.__AZEROTH_DEBUG__.startBattle({mode:'practice',stage:2,ai:false}));
        await settle();
        await tap('home');
        await page.reload();
        await action('switch').waitFor();
        assert.equal((await info()).firstStep,'done');
        assert.equal(await page.locator('.stage2-gateway').count(),1);
        await tap('tab','talents');
        assert.equal(await ready.count(),1);
        await tap('home');
      }
      await tap('switch');
      assert.equal(await page.locator('.stage2-gateway').count(),0);
      await tap('switch');
      assert.equal(await page.locator('.stage2-gateway').count(),Number(routeName==='lobby'));
      await tap('launch','campaign');
    }
    const started=await state();
    assert.equal(started.stage,2);
    assert.equal(started.playerFaction,side);
    assert.equal(started.rapid,!h);
    await settle();
    assert.equal(await page.locator('.pace-invite,[data-action=try-rapid]').count(),0);
    assert.equal(await page.locator('.outcome .actions [data-action=again]').innerText(),'下一关');
    await tap('home');
    await tap('tab','talents');
    assert.equal(await ready.count(),0);
    await page.waitForTimeout(800);
    for(const name of ['talent-win','talent-learned','talent-shown'])assert.equal(count('enter',name).length,1,name);
    const joins=count('enter','talent-joined');
    assert.equal(joins.length,Number(routeName!=='dismiss'));
    assert.equal(count('button','talent-stage2').length,Number(routeName==='direct'));
    if(joins.length){
      assert.equal(joins[0][4],routeName==='direct'?'direct':'other');
      assert.equal(events.filter(r=>r[2]==='start'&&r[6]===joins[0][6]&&r[7]===2&&r[8]===side).length,1);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',side,width,height,routeName,started.rapid?'rapid':'standard');
  }catch(ex){
    await snap('failure-'+width);
    console.log('failed',width,events.map(r=>r.slice(2,4)).filter(r=>['button','enter','start'].includes(r[0])).slice(-20));
    throw ex;
  }finally{await page.close()}
 }
 assert.equal(geometry.length,10);
 fs.writeFileSync(path.join(out,'geometry.json'),JSON.stringify(geometry,null,2));
 // Exercise the deployed event contract, never a live ingestion URL.
 const report=require('node:child_process').execFileSync('python3',['-IB','-c',`
import json,sys,tempfile
from pathlib import Path
sys.path.insert(0,str(Path('tools/insights').resolve()))
import store
with tempfile.TemporaryDirectory() as folder:
    store.ROOT=Path(folder)
    store.DB=store.ROOT/'fixture.sqlite3'
    store.init()
    for batch in json.load(sys.stdin):
        store.ingest(batch)
        store.ingest(batch)
    print(json.dumps(store.report(2)['talent_return']['total']))
`],{input:JSON.stringify(batches),encoding:'utf8'});
 assert.deepEqual(JSON.parse(report),{won:10,learned:10,shown:10,clicked:6,direct:6,study:2,returned:10,second:10});
 console.log('PASS browser → isolated SQLite x2',report.trim());
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
