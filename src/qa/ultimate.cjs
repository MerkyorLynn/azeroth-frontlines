// Exercise the compiled UI on an isolated origin. Only this in-memory response
// exposes the simulation to the reproducible cast and settlement fixtures.
const { probePage, fixtureOrigin } = require('./probe.cjs');
const { chromium } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const out = process.env.AF_QA_OUT || fs.mkdtempSync(path.join(os.tmpdir(),'af-ultimate-'));
const base = fixtureOrigin + '/azeroth-frontlines/';
const save = () => JSON.parse(localStorage.getItem('azeroth.frontlines.v4'));
const sizes = [[320,568],[375,667],[390,844],[568,320],[844,390]];
const errors = [], report = { sizes: [], casts: [] };
console.log('QA', out);
async function isolated(browser, dpr) {
  const page = await probePage(browser, { viewport:{width:390,height:844}, deviceScaleFactor:dpr, hasTouch:true, offline:true });
  page.setDefaultTimeout(10000);
  page.on('pageerror', e=>errors.push(e.message));
  page.on('console', m=>{ if(m.type()==='error')errors.push(m.text().slice(0,250)); });
  await page.addInitScript(()=>{
    localStorage.setItem('af.stats.choice','off');
    performance.setResourceTimingBufferSize(2000);
    const gl = WebGL2RenderingContext.prototype, original = gl.drawElements;
    gl.drawElements = function(...args){
      if (!window.firstDraw && this.canvas.closest?.('#field')) window.firstDraw=performance.now();
      return original.apply(this,args);
    };
  });
  await page.route('**/*', async route=>{
    const url=route.request().url();
    if(!url.startsWith(base)) {errors.push('External request');return route.abort();}
    const file=path.resolve('dist',new URL(url).pathname.slice('/azeroth-frontlines/'.length)||'index.html');
    if(!file.startsWith(path.resolve('dist')+path.sep)||!fs.existsSync(file)){
      errors.push('Unexpected URL '+url);return route.abort();
    }
    if(/\/index-[^/]+\.js$/.test(file)){
      const src=fs.readFileSync(file,'utf8');
      const body=src.replace(/fireSkyArrow:\(\)=>([\w$]+)\?\.sim\.fireSkyArrow\(\)/,'inspect:fn=>fn($1),$&');
      assert.notEqual(src,body);
      return route.fulfill({contentType:'application/javascript',body});
    }
    return route.fulfill({path:file});
  });
  await page.goto(base+'?hall=1');
  return page;
}
const tap = (p,action,v='')=>p.locator('[data-action="'+action+'"]'+(v?'[data-value="'+v+'"]':'')).first().tap();
const shot = (p,name)=>p.screenshot({path:path.join(out,name+'.png')});
const check = async(p,sel)=>assert(await p.locator(sel).evaluate(el=>{
  const r=el.getBoundingClientRect();
  return r.width>0 && r.height>0 && r.x>=-.5 && r.y>=-.5 && r.right<=innerWidth+.5 && r.bottom<=innerHeight+.5 &&
    el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
}),sel);
async function victory(page) {
  await page.waitForSelector('#field canvas');
  await page.evaluate(()=>window.__AZEROTH_DEBUG__.forceSettleBattle(true));
  await page.waitForSelector('.outcome');
}
async function progression(browser){
  const p=await isolated(browser,2);
  try {
    await tap(p,'choose-faction','alliance');
    assert.equal(await p.evaluate(()=>performance.getEntriesByType('resource').filter(x=>x.name.includes('/ultimates/')).length),0);
    await tap(p,'guide-sortie');
    await p.waitForFunction(()=>performance.getEntriesByType('resource').some(x=>x.name.includes('/ultimates/')));
    const times=await p.evaluate(()=>[window.firstDraw,...performance.getEntriesByType('resource').filter(x=>x.name.includes('/ultimates/')).map(x=>x.startTime)]);
    console.log('first draw / art',times);
    assert(times[0]>0&&times.slice(1).every(x=>x>times[0]));
    report.firstDrawAndArt=times;
    await victory(p);
    assert.equal(await p.locator('.promotion').count(),1);
    const first=await p.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(c=>c.sim.store.upgradableInDeck));
    await tap(p,'home');
    console.log('first win eligible',first);
    assert.equal(await p.locator('.deck-ready').count(),+(first>=2));
    await p.evaluate(()=>window.__AZEROTH_DEBUG__.startBattle({mode:'campaign',stage:2,ai:false}));
    await victory(p);
    const views=async done=>{
      for(const [width,height] of sizes){
        await p.setViewportSize({width,height});
        await p.waitForTimeout(125);
        const key=(done?'after-':'before-')+width;
        await shot(p,'win2-'+key);
        assert.equal(await p.locator('.pace-invite,[data-action=try-rapid]').count(),0);
        assert.equal(await p.locator('.outcome .actions [data-action=again]').innerText(),'下一关');
        for(const action of ['home','again',...(done?[]:['forge-result'])])
          await check(p,'.outcome [data-action="'+action+'"]');
        const bounds=await p.evaluate(()=>{
          const box=s=>document.querySelector(s).getBoundingClientRect();
          const r=box('.promotion,.promotion-done'),q=box('.outcome-scroll'),bar=box('.outcome .actions');
          return { y:r.top, offerEnd:r.bottom, visibleTop:q.top, end:q.bottom, bar:bar.top, scroll:document.querySelector('.outcome-scroll').scrollTop };
        });
        assert(bounds.scroll===0&&bounds.y>=bounds.visibleTop-.5&&bounds.offerEnd<=bounds.end+.5&&bounds.end<=bounds.bar+.5,JSON.stringify({key,bounds}));
        report.sizes.push({key,...bounds});
      }
    };
    const eligible=await p.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(c=>c.sim.store.upgradableInDeck));
    console.log('second win eligible',eligible);
    assert(eligible>=2);
    await views(false);
    const before=await p.evaluate(save);
    await tap(p,'forge-result');
    await p.waitForSelector('.promotion-done');
    await p.waitForTimeout(650);
    await views(true);
    const after=await p.evaluate(save);
    const upgrades=before.alliance.deck.filter(id=>after.alliance.cards[id].level>before.alliance.cards[id].level);
    assert.equal(upgrades.length,eligible);
    assert.equal(before.arenaPoints,after.arenaPoints);
    assert.equal(await p.locator('[data-action=forge-result]').count(),0);
    report.upgraded=upgrades;
    await tap(p,'home');
    assert.equal(await p.locator('.deck-ready').count(),0);
    await p.setViewportSize({width:390,height:844});
    await p.evaluate(s=>localStorage.setItem('azeroth.frontlines.v4',JSON.stringify(s)),before);
    await p.goto(base);
    await p.waitForSelector('.deck-ready');
    await p.waitForSelector('#boot-splash',{state:'detached'});
    assert.equal(await p.locator('.deck-ready').innerText(),'可升 '+eligible);
    await shot(p,'deck_badge');
  } catch(e) {await shot(p,'failure-progression');throw e;}
  finally{await p.close();}
}

async function battle(browser,width,height,dpr,ids,reduce=false){
  const p=await isolated(browser,dpr);
  try{
    await p.setViewportSize({width,height});
    if(reduce)await p.emulateMedia({reducedMotion:'reduce'});
    await tap(p,'choose-faction','alliance');
    await tap(p,'guide-sortie');
    await p.waitForSelector('#boot-splash',{state:'detached'});
    for(const id of ids){
      // Seed 27 puts the scripted supporting troops in the actual practice decks.
      // Off-deck mythics still use staging. Keep the cold volley on its original draw.
      await p.evaluate(id=>window.__AZEROTH_DEBUG__.startBattle({
        mode:'practice',ai:false,banners:false,seed:id?27:undefined
      }),id);
      await p.waitForFunction(()=>window.__AZEROTH_DEBUG__.inspect(c=>{
        const g=c.field.snapshot().motion;
        return g.loaded===g.requested&&g.loaded>0;
      }));
      // The fight and shaders are genuine. Freeze only the presentation clock
      // so the audit shot can catch the same part of each signature on each device.
      await p.evaluate(id=>window.__AZEROTH_DEBUG__.inspect(c=>{
        cancelAnimationFrame(c.frame);
        const s=c.sim;
        if(!id){
          if(!s.fireSkyArrow())throw Error('missing arrow');
          window.volley=s.units.filter(a=>a.arrowGuard&&!a.summonName).length;
        }else{
          const side=id===136||id===145?1:0;
          const support=side?[204,206]:[103,108];
          if(![...support,201,101].every(unit=>s.queues.some(deck=>deck.includes(unit))))
            throw Error('Cast fixture requires its supporting troops in the practice decks');
          const ranged=id===136||id===244;
          const lane=side?4.2:-4.2;
          const a=s.spawn(side,id,lane,(side?-1:1)*(ranged?3.15:.71));
          const b=s.spawn(1-side,support[0],lane,side?-.76:.76);
          s.spawn(1-side,support[1],lane+.75,side?-2.16:2.16);
          s.spawn(0,201,-lane,3.4);
          s.spawn(1,101,-lane,-4.2);
          for(const unit of s.units){unit.age=2;unit.hp=unit.maxHp=3000;}
          s.elapsed=16;
          a.strikes=a.opener;a.skillCD=0;
          s.strike(a,b);
        }
        c.hud();
        c.field.render(1,0);
      }),id);
      if(id)await p.waitForSelector('.myth-cue[data-cast="'+id+'"]');
      else assert.equal(await p.evaluate(()=>window.volley),4);
      await p.evaluate(async()=>{
        const el=document.querySelector('.myth-cue .portrait');
        if(el){
          const im=new Image();
          im.src=getComputedStyle(el,'::before').backgroundImage.slice(5,-2);
          await im.decode();
        }
      });
      const metrics=await p.evaluate(id=>window.__AZEROTH_DEBUG__.inspect(c=>{
        const dur=id===136?.265:id===244?.23:id===145?.3:.39;
        if(!id)for(const unit of c.sim.units)unit.age=dur;
        c.field.render(1+dur,dur);
        const el=document.querySelector('.myth-cue');
        if(!el){
          const {drawCalls,motion}=c.field.snapshot();
          return {calls:drawCalls, batched:motion.batched, staging:motion.staging};
        }
        const anim=el.getAnimations({subtree:true});
        for(const a of anim){a.pause();a.currentTime=dur*1000;}
        const rect=s=>document.querySelector(s).getBoundingClientRect();
        const box=el.getBoundingClientRect(),field=rect('#field'),hp=rect('.battle-hud'),paint=rect('.myth-cue .painted');
        const keyframes=anim.flatMap(a=>a.effect.getKeyframes().flatMap(k=>Object.keys(k)));
        return {calls:c.field.snapshot().drawCalls, id, width:innerWidth, size:box.height, x:box.left, right:box.right,
          gap:box.top-hp.bottom, ratio:(box.bottom-field.top)/field.height, art:paint.width,
          side:el.classList.contains('enemy')?'right':'left',animations:anim.length,
          composited:keyframes.every(v=>['offset','computedOffset','easing','composite','transform','opacity'].includes(v)),
          ignores:[el,...el.querySelectorAll('*')].every(n=>getComputedStyle(n).pointerEvents==='none')};
      }),id);
      report.casts.push(metrics);
      console.log('cast',JSON.stringify(metrics));
      await shot(p,'cast-'+width+'-'+id);
      assert(metrics.calls<=10, 'HUD and cast draw calls exceeded 10: '+JSON.stringify(metrics));
      if(!id){
        assert.equal(metrics.batched,4,'All four reinforcements must be batched while streaming');
        assert(metrics.calls<=10,'Cold reinforcements exceeded the draw budget');
      }
      if(!id)continue;
      assert(metrics.art>40&&metrics.ignores&&metrics.composited);
      assert(reduce?metrics.animations===0:metrics.animations>0);
      if(width<790||width<height){
        assert(metrics.ratio<.45&&metrics.gap>=0&&metrics.size>=58&&metrics.size<=68);
        if(metrics.side==='left')assert(metrics.right<width*.5);
        else assert(metrics.x>width*.5);
      }
      if(width===390 && id===244){
        const both=await p.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(c=>{
          const s=c.sim;
          const a=s.spawn(1,136,4.2,-2.5);
          a.strikes=a.opener;a.skillCD=0;
          s.strike(a,s.units[0]);
          const left=document.querySelector('.myth-cue.ally'),right=document.querySelector('.myth-cue.enemy');
          for(const n of [left,right])for(const a of n.getAnimations({subtree:true})){a.pause();a.currentTime=310;}
          return left.getBoundingClientRect().right<right.getBoundingClientRect().left;
        }));
        assert(both);
        await shot(p,'simultaneous');
      }
    }
  } catch(e){await shot(p,'failed-cast-'+width);throw e;}
  finally{await p.close();}
}
(async()=>{
  const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--use-gl=angle']});
  try {
    await progression(b);
    const ids=[244,136,144,145,0];
    await battle(b,390,844,2,ids);
    await battle(b,1920,1080,1.5,ids);
    await battle(b,320,568,2,[145],true);
    await battle(b,568,320,2,[136]);
    await battle(b,844,390,2,[144]);
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(out,'ultimate.json'),JSON.stringify(report,null,2));
    console.log('PASS ultimates, preheat, single promotion and upgrade badge');
  } finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
