// V45. Capture V44 with AF_V45_BEFORE=1 into a separate AF_QA_OUT.
// Static views use a non-routable origin. Only matchmaking uses a disposable
// loopback server, with an ephemeral DB and the same no-telemetry client.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const {probePage,mountCandidate,fixtureURL}=require('./probe.cjs');
assert(!process.env.AF_PVP_URL,'V45 visual comparisons never contact a live queue');
const {client,withServer,out,phase,report:network}=require('./v39-pvp-ui.cjs');
const {veteran}=require('./v40-pvp-ui.cjs');
const before=process.env.AF_V45_BEFORE==='1';
const folder=path.join(out,'v45');
const dist=process.env.AF_PVP_DIST||'dist';
const sizes=[[320,568],[360,640],[390,844],[414,896],[568,320],[844,390],[1440,900]];
const report={before,passed:false,screens:0,views:[],errors:network.errors};
fs.mkdirSync(folder,{recursive:true});
const save=()=>fs.writeFileSync(path.join(folder,'report.json'),JSON.stringify(report,null,2));
const button=(name,value)=>'[data-action="'+name+'"]'+(value?'[data-value="'+value+'"]':'');
const main=button('launch','campaign'),match=button('network','match');
function profile(){
  const deck=[245,240,226,244,246,201,203,206];
  return {...veteran('alliance'),adsWatchedToday:3,introMatches:1,arenaPoints:320,skyArrowCount:2,
    alliance:{stage:2,wins:1,starterBond:0,starterBondGranted:true,deck,
      cards:Object.fromEntries(deck.map(id=>[id,{owned:true,level:5,shards:45,mask:0}]))}};
}
const ready=page=>page.evaluate(async()=>{
  await document.fonts.ready;
  await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
});
const center=async(page,selector)=>{
  await page.locator(selector).first().evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
  await ready(page);
};
async function shot(page,v,scene){
  await ready(page);
  const name=v.width+'x'+v.height+'-'+scene+'.png';
  const png=await page.screenshot({path:path.join(folder,name),animations:'disabled',timeout:30000});
  assert.equal(png.readUInt32BE(16),v.width*v.dpr);
  assert.equal(png.readUInt32BE(20),v.height*v.dpr);
  v.shots[scene]=name;
  report.screens++;
}
function expect(v,id,ok,detail){
  v.checks.push({id,ok:!!ok,detail});
  if(!before&&!ok)report.errors.push(v.width+'x'+v.height+' '+id+' '+JSON.stringify(detail));
}
// Measure before touching any control. A Playwright click can scroll a broken
// layout into view. Account for clipping by inner scrollers as well as viewport.
async function geometry(page,v,id,selectors,{oneRow=false}={}){
  await ready(page);
  const g=await page.evaluate(selectors=>{
    const boxes=[],issues=[];
    let overlap=0;
    for(const sel of selectors){
      const el=document.querySelector(sel);
      if(!el){issues.push([sel,'missing']);continue}
      const b=el.getBoundingClientRect();
      const r={left:0,right:innerWidth,top:0,bottom:innerHeight};
      for(let p=el.parentElement;p;p=p.parentElement){
        const s=getComputedStyle(p),a=p.getBoundingClientRect();
        if(s.overflowX!=='visible'){r.left=Math.max(r.left,a.left);r.right=Math.min(r.right,a.right)}
        if(s.overflowY!=='visible'){r.top=Math.max(r.top,a.top);r.bottom=Math.min(r.bottom,a.bottom)}
      }
      const hit=el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
      const cut=Math.max(0,r.left-b.left,b.right-r.right,r.top-b.top,b.bottom-r.bottom);
      if(!hit||el.disabled||!b.height||!b.width||cut>1)issues.push([sel,{hit,cut,disabled:el.disabled}]);
      if(el.scrollWidth>el.clientWidth+1)issues.push([sel,'overflow',el.scrollWidth-el.clientWidth]);
      for(const q of boxes){
        const w=Math.min(b.right,q.right)-Math.max(b.left,q.left);
        const h=Math.min(b.bottom,q.bottom)-Math.max(b.top,q.top);
        if(w>.1&&h>.1){issues.push([q.sel,sel,'overlap']);overlap+=w*h}
      }
      boxes.push({sel,left:b.left,top:b.top,right:b.right,bottom:b.bottom});
    }
    return {boxes,overlap,issues};
  },selectors);
  const row=!oneRow||g.boxes.every(b=>Math.abs(g.boxes[0].top-b.top)<1);
  expect(v,id,!g.issues.length&&row,{...g,row});
}
async function nav(page,v,id){
  const names=['battle','deck','talents','honorShop'];
  const actual=await page.locator('.home nav [data-action=tab]').evaluateAll(bs=>bs.map(b=>b.dataset.value));
  expect(v,id+'-nav',actual.join()===names.join(),actual);
  const rec=page.locator('.home > header .records-btn');
  expect(v,id+'-record-label',await rec.count()===1&&
    await rec.getAttribute('aria-label')==='战报与交响留声机');
  await geometry(page,v,id+'-chrome',[
    ...names.map(n=>'.home nav '+button('tab',n)),'.home > header '+button('mute'),'.home > header .records-btn'
  ]);
}
async function enterTab(page,id){
  const parent=id==='records'&&!before?'.home > header ':'.home nav ';
  await page.locator(parent+button('tab',id)).click();
  await page.waitForFunction(id=>window.__AZEROTH_DEBUG__.getState().tab===id,id);
  await ready(page);
}

async function hub(page,v){
  await page.locator('.hub .network-state').filter({hasText:'联机就绪'}).waitFor({state:'attached'});
  await ready(page);
  await shot(page,v,'hub');
  await nav(page,v,'hub');
  const layers=await page.locator('.arena-column > *').evaluateAll(ns=>ns.map(n=>n.className));
  expect(v,'hub-layers',layers.length===4&&['feature','bond-guide','net-entry','modes']
    .every((c,i)=>layers[i].split(' ').includes(c)),layers);
  const top=await page.locator('.home .page').evaluate(el=>el.scrollTop);
  expect(v,'hub-initial-scroll',top===0,top);
  await geometry(page,v,'hub-first-screen',[
    '.feature '+main,'.feature '+button('art-open'),'.arena-column '+button('pace'),
    '.net-entry [data-pvp=open]','.net-entry '+match,'.net-entry '+button('network','create')
  ]);
  const old='.hub :is(.thumbs,.ladder,[data-action=preview],[data-action=map],[data-action=classic],'+
    '[data-action=banners-only],[data-action=ad-arrow],[data-value=practice])';
  const stock=await page.locator('.hub .supplies').textContent();
  expect(v,'hub-no-ads',!await page.locator(old).count()&&stock.includes('王牌与军需')&&
    stock.includes('穿云箭')&&stock.includes('军需荣誉商店')&&!/广告|今日激励|零点刷新/.test(stock));
  expect(v,'hub-modes',await page.locator('.modes '+button('sigils')).count()===1&&
    await page.locator('.modes '+button('launch','arena')).count()===1&&
    await page.locator('.modes '+button('bounties')).count()===1);
  const pace=page.locator('.hub '+button('pace'));
  const oldPace=await pace.textContent();
  await pace.click();assert.notEqual(await pace.textContent(),oldPace);
  await pace.click();assert.equal(await pace.textContent(),oldPace);
}
async function result(page,v) {
  await page.evaluate(()=>window.__AZEROTH_DEBUG__.startBattle({
    mode:'campaign',stage:2,seed:1,ai:false,rapid:true
  }));
  await page.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle?.phase==='combat');
  const hero=245;
  assert(await page.evaluate(hero=>{
    const a=window.__AZEROTH_DEBUG__;
    return a.getState().battle.hand[0]===hero&&a.deploy(0,-4.2,3.12);
  },hero),'deploy the reference hero');
  await page.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle.elapsed>=11,null,
    {timeout:45000,polling:200});
  const r=await page.evaluate(()=>window.__AZEROTH_DEBUG__.forceSettleBattle(true));
  assert(r.victory&&r.stageNumber===2);
  const best=r.damageStats.find(b=>b.key===r.mvpKey);
  assert(best?.unitId===hero&&best.damageDealt>0,JSON.stringify(r.damageStats));
  v.hero=hero;v.damage=best.damageDealt;
  const card=page.locator('.result-mvp');
  await card.waitFor({state:'attached'});
  const arm=['.outcome [data-pvp=queue-next]','.outcome [data-pvp=friend-now]',
    '.outcome .actions '+button('home'),'.outcome .actions '+button('again')];
  await page.locator(arm[0]).waitFor();
  await shot(page,v,'result');
  await geometry(page,v,'result-sticky',arm);
  if(!before)await geometry(page,v,'mvp-first-screen',arm.concat('.result-highlights'));
  const state=await page.locator('.outcome').evaluate(n=>({
    obsolete:n.querySelectorAll('.af-feedback,[data-action=feedback],.result-scout,#result-scout,'+
      '[data-action=result-scout],[data-action=result-bonds],[data-action=double]').length,
    ad:/看广告|今日激励|太僵持|过瘾|卡顿/.test(n.innerText),
    top:n.querySelector('.outcome-scroll').scrollTop
  }));
  expect(v,'result-clean',!state.ad&&!state.obsolete&&state.top===0,state);
  assert((await card.textContent()).includes('伤害 '+best.damageDealt));
  await center(page,'.result-mvp');
  await shot(page,v,'mvp');
  await geometry(page,v,'mvp',arm.concat('.result-mvp '+button('result-art')));
  await card.locator(button('result-art')).click();
  await page.locator('.masterwork[data-portrait="245"] .art-window img').waitFor({state:'attached'});
  await page.locator('.art-options [data-action=close]').click();
  await page.locator('.outcome .actions '+button('home')).click();
  await page.locator('.home .hub').waitFor();
}

async function collection(page,v,shop){
  const scene=shop?'shop':'deck';
  await enterTab(page,shop?'honorShop':'deck');
  const categories=[0,5,4,3,2,1].map(n=>'.filters '+button('rarity',String(n)));
  await center(page,'.filters');
  await shot(page,v,scene);
  await nav(page,v,scene);
  await geometry(page,v,scene+'-categories',categories,{oneRow:true});
  const rarity=await page.locator('.filters button').evaluateAll(bs=>bs.map(b=>b.dataset.action));
  expect(v,scene+'-clean',rarity.length===6&&rarity.every(a=>a==='rarity'),rarity);
  if(!shop){
    const text=await page.locator('.coverage').textContent();
    expect(v,'deck-coverage',/平均圣水\s*\d+\.\d{2}/.test(text)&&
      !await page.locator('.coverage > span').count()&&text.includes('演武场')&&text.includes('克制军略图'),text);
    await center(page,'.coverage');
    await geometry(page,v,'deck-tools',['.coverage '+button('study'),'.coverage '+button('matrix')]);
    assert.equal(await page.locator(button('autoDeck')).count(),1);
  }
  for(const option of [categories[1],categories[0]]){
    await page.locator(option).click();
    await page.locator(option+'.selected').waitFor();
  }
}
async function records(page,v){
  await enterTab(page,'records');
  const tracks=page.locator('.tracks '+button('track'));
  await tracks.first().waitFor();
  expect(v,'records-active',await page.locator('.home > header .records-btn.current').count()===1);
  assert(await tracks.count()>1);
  assert(await page.locator('.records-layout article.record').count()>0);
  assert(await page.locator('.records-layout .bonds').count()>0);
  await center(page,'.tracks '+button('track'));
  await nav(page,v,'records');
  await shot(page,v,'records');
  const target=tracks.nth(1);
  await target.click();
  await page.locator('.tracks [aria-pressed=true][data-value="1"]').waitFor();
}
async function solo(browser,v){
  const {width,height}=v;
  const page=await probePage(browser,{viewport:{width,height},deviceScaleFactor:v.dpr,
    isMobile:width<900,hasTouch:width<900,reducedMotion:'reduce'});
  const verify=await mountCandidate(page,dist);
  page.on('pageerror',e=>report.errors.push(e.message));
  await page.addInitScript(p=>localStorage.setItem('azeroth.frontlines.v4',JSON.stringify(p)),profile());
  try{
    await page.goto(fixtureURL);
    await page.locator('.hub').waitFor();
    await page.locator('#boot-splash').waitFor({state:'hidden'});
    await hub(page,v);
    await result(page,v);
    await collection(page,v,false);
    await collection(page,v,true);
    await records(page,v);
  }finally{
    try{await verify()}finally{await page.context().close()}
  }
}

async function search(browser,home,v){
  const c=await client(browser,home,{size:[v.width,v.height],clients:{}},'host',profile());
  try{
    await c.enter();
    await c.page.locator('.net-entry '+match).click();
    await phase(c,'queue');
    await c.control('continue').waitFor();
    const actions=await c.page.locator('.net-panel > button[data-pvp]').evaluateAll(ns=>ns.map(n=>n.dataset.pvp));
    const wanted=['minimize','spar','continue','cancel'];
    expect(v,'search-actions',actions.join()===wanted.join(),actions);
    await geometry(c.page,v,'search',wanted.map(a=>'.net-panel [data-pvp='+a+']'));
    await shot(c.page,v,'search');
    await c.press('continue');
    await c.control('continue').waitFor({state:'hidden'});
    await c.press('cancel');await phase(c,'lobby');
    await c.press('close');
    await c.page.locator('dialog.pvp').waitFor({state:'hidden'});
    await c.page.waitForFunction(()=>!window.__AZEROTH_DEBUG__.pvp());
    assert.equal(c.stats.opened,1);
  }finally{await c.finish()}
}
// Test a separate old save after the capture so both versions retain the
// same pictured inventory. The report and old bonus must not be duplicated.
async function legacy(browser){
  const old=profile();
  const date='2000-01-02',matchId='legacy-v44';
  old.date=date;
  old.days=[{date,ads:3,arrow:true,arrowsUsed:1,matches:1,wins:1}];
  old.history=[{date,matchId,mode:'campaign',stageNumber:1,stageTitle:'第一关',playerFaction:'alliance',
    victory:true,crowns:[3,0],durationSec:59,rewards:{arenaPoints:280,talentPoints:8,
      heroShards:20,doubled:true,drops:{245:20}}}];
  const page=await probePage(browser,{viewport:{width:390,height:844},reducedMotion:'reduce'});
  const verify=await mountCandidate(page,dist);
  page.on('pageerror',e=>report.errors.push(e.message));
  await page.addInitScript(p=>{
    const key='azeroth.frontlines.v4';
    if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(p));
  },old);
  try{
    await page.goto(fixtureURL);
    for(let cycle=0;cycle<2;cycle++){
      if(cycle)await page.reload();
      await page.locator('.hub').waitFor();
      await page.locator('#boot-splash').waitFor({state:'hidden'});
      // The historical day makes this a returning account. Dismiss once, then verify the reload.
      const dispatch = page.locator('.modal.dispatch');
      assert.equal(await dispatch.count(), cycle === 0 ? 1 : 0);
      if (!cycle) await dispatch.locator(button('dispatch-close')).click();
      await enterTab(page,'records');
      const state=await page.evaluate(()=>{
        const api=window.__AZEROTH_DEBUG__;
        return {ids:api.getHistory().map(r=>r.matchId),points:api.getState().arenaPoints};
      });
      assert.deepEqual(state,{ids:[matchId],points:old.arenaPoints});
      assert.match(await page.locator('article.record').innerText(),/280/);
      assert.equal(await page.locator('[data-action=double],[data-action=ad-arrow]').count(),0);
    }
    report.legacy={reloads:1,records:1,points:old.arenaPoints};
    await enterTab(page,'battle');
    for(const [mode,sel] of [['campaign','.feature '+main],['practice','.modes '+button('sigils')]]){
      await page.locator(sel).click();
      await page.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle?.phase==='combat');
      const b=await page.evaluate(()=>window.__AZEROTH_DEBUG__.getState().battle);
      assert.equal(b.mode,mode);
      if(mode==='campaign')assert.equal(b.stage,2);
      else assert(b.sigils,'bridge mode must enter directly with sigils');
      report[mode]={stage:b.stage,arena:b.arenaId,sigils:!!b.sigils};
      await page.evaluate(()=>window.__AZEROTH_DEBUG__.go('battle'));
      await page.locator('.hub').waitFor();
    }
  }finally{try{await verify()}finally{await page.context().close()}}
}
withServer(async home=>{
  report.entry=fs.readFileSync(path.join(dist,'index.html'),'utf8').match(/index-[\w-]+\.js/)[0];
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:[
    '--use-gl=angle','--disable-background-networking','--disable-background-timer-throttling',
    '--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows','--mute-audio'
  ]});
  try {
    for(const [width,height] of sizes){
      const v={width,height,dpr:2,shots:{},checks:[]};
      report.views.push(v);
      console.log('V45',report.entry,width,height,'solo');
      await solo(browser,v);
      await search(browser,home,v);
      assert.equal(Object.keys(v.shots).length,7);
      console.log('V45',width,height,'checked',v.checks.length,report.errors);
      save();
    }
    if(!before)await legacy(browser);
    assert.equal(report.screens,sizes.length*7);
    assert.deepEqual(report.errors,[]);
    report.passed=true;
    console.log('PASS',before?'baseline capture':'declutter',report.screens,'DPR2 screenshots',folder);
  }catch(e){
    report.errors.push(e.message);
    throw e;
  }finally{save();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
