// Inspect the offline production build without modifying files in dist.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { probePage, fixtureOrigin, fixtureURL, mountCandidate } = require('./probe.cjs');

const dir = process.env.AF_QA_OUT || 'artifacts/qa';
fs.mkdirSync(dir, { recursive:true });

async function check(browser, width, height, faction) {
  const mobile = width < 900;
  const page = await probePage(browser, { offline:true, viewport:{width,height}, deviceScaleFactor:2,
    hasTouch:mobile, isMobile:mobile, reducedMotion:'reduce' });
  const errors = [];
  page.on('pageerror', e=>errors.push(e.message));
  page.setDefaultTimeout(20000);
  const isolated = await mountCandidate(page);
  await page.route(/\/assets\/index-[^/]+\.js$/, route => {
    const u = new URL(route.request().url());
    assert.equal(u.origin,fixtureOrigin);
    const file = path.join('dist','assets',path.basename(u.pathname));
    const body = fs.readFileSync(file,'utf8').replace(/fireSkyArrow:\(\)=>([\w$]+)\?\.sim\.fireSkyArrow\(\)/,
      'inspect:fn=>fn($1),$&');
    assert(body.includes('inspect:fn=>fn('));
    return route.fulfill({contentType:'application/javascript',body});
  });
  const id = faction+'-'+width+'x'+height;
  const action = (a,n) => page.locator('[data-action="'+a+'"]'+(n===undefined?'':'[data-value="'+n+'"]')).first();
  const click = async(a,n)=>action(a,n).click();
  const shot = async(name)=>{
    await page.waitForTimeout(180);
    const bytes=await page.screenshot({path:path.join(dir,id+'-'+name+'.png'),animations:'disabled'});
    assert.equal(bytes.readUInt32BE(16),width*2);
    assert.equal(bytes.readUInt32BE(20),height*2);
  };
  const check = async selectors => {
    const positions=await page.locator(selectors).evaluateAll(els=>els.map(el=>{
      const {x,y,width:w,height:h}=el.getBoundingClientRect();
      const hit=document.elementFromPoint(x+w/2,y+h/2);
      return {label:el.dataset.action,x,y,w,h,ok:w>0&&h>0&&x>=-1&&y>=-1&&x+w<=innerWidth+1&&y+h<=innerHeight+1&&el.contains(hit)};
    }));
    assert(positions.length && positions.every(v=>v.ok),JSON.stringify({id,selectors,positions}));
  };
  const wait=()=>page.waitForFunction(()=>window.__AZEROTH_DEBUG__.inspect(c=>c.sim.phase==='combat'));
  const settle=async win=>{
    await page.evaluate(win=>window.__AZEROTH_DEBUG__.forceSettleBattle(win),win);
    await page.locator('.outcome').waitFor();
  };
  try {
    await page.goto(fixtureURL+'?hall=1');
    await click('choose-faction',faction);
    await page.locator('.starter-tabs').waitFor();
    const plans=new Set();
    const selected=[320,568,375,390,844,1360,1920].indexOf(width)%4;
    for(const n of [0,1,2,3,selected]){
      await click('starter-bond',n);
      assert.equal(await action('starter-bond',n).getAttribute('aria-pressed'),'true');
      const deck=await page.locator('.muster-deck [data-id]').evaluateAll(els=>els.map(el=>Number(el.dataset.id)));
      const trio=await page.locator('.starter-faces [data-medal]').evaluateAll(els=>els.map(el=>Number(el.dataset.medal)));
      assert.equal(new Set(deck).size,8);
      assert.equal(trio.length,3);
      assert(trio.every(n=>deck.includes(n)));
      plans.add(deck.join());
    }
    assert.equal(plans.size,4);
    await shot('pick');
    await check('.starter-option,[data-action=guide-sortie]');
    await click('guide-sortie');
    await wait();
    await settle(true);
    await shot('prepare');
    await check('[data-action=quick-talent],[data-action=guide-talents],[data-action=forge-result],[data-action=again]');
    await click('quick-talent');
    assert.match(await page.locator('.command-lesson').innerText(),/已激活/);
    await click('forge-result');
    assert.match(await page.locator('.promotion-done').innerText(),/生命 \+\d+.*攻击 \+\d+/);
    await page.locator('.starter-guide summary').click();
    await page.locator('.starter-guide .bond-options button:not(:disabled)').first().click();
    assert.equal(await page.locator('.command-lesson b').innerText().then(t=>t.includes(
      '第 2 关战前整备')),true);
    await click('bond-undo');
    await shot('trained');
    await click('again');
    await wait();
    const placements=await page.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(c=>{
      cancelAnimationFrame(c.frame);
      const s=c.sim;
      if (s.stage!==2) return -1;
      s.store.data.skyArrowCount=2;
      s.store.save();
      let count=0;
      for(let i=0;i<7;i++){
        s.elapsed=1+i*1.8;s.elixir[0]=10;
        if (c.deploy(i%4,i%2?-4.2:4.2,3+i*.67))count++;
      }
      c.view.deal();
      s.elixir[0]=3.49;
      if(s.store.faction==='alliance') s.towers[0].hp=s.towers[0].maxHp*.67;
      else {
        s.spawn(1,204,-4.2,4);
        s.spawn(1,206,-4,3.9);
      }
      s.elapsed=13.99;c.hud();
      if(document.querySelector('.arrow-crisis')) return -2;
      // Capture the requested delay only on this HUD update. The real-time
      // expiry is tested separately in arrow-crisis.cjs. PNG encoding at DPR 2
      // must not consume the window under inspection.
      const schedule=window.setTimeout;
      let ttl;
      window.setTimeout=function(fn,ms,...args){
        if(ms===10000){ ttl=ms;return 0; }
        return schedule.call(window,fn,ms,...args);
      };
      try {s.elapsed=14;c.hud()} finally {window.setTimeout=schedule}
      if(ttl!==10000)return -3;
      c.field.render(14,0);
      return count;
    }));
    assert.equal(placements,7);
    const signal=page.locator('.arrow-crisis');
    await signal.waitFor();
    await shot('crisis');
    await check('.arrow-crisis,#arrow');
    const rect=await signal.boundingBox(), hand=await page.locator('.hand').boundingBox();
    assert(rect.y+rect.height<=hand.y+1 && Math.abs(rect.x+rect.width/2-width/2)<=3,JSON.stringify({rect,hand,width}));
    const card=action('card',0);
    await card.click();
    assert(await signal.isVisible());
    const b=await card.boundingBox();
    await page.mouse.move(b.x+b.width/2,b.y+b.height/2);
    await page.mouse.down();
    await page.mouse.move(width*.46,height*.65,{steps:6});
    const style=()=>signal.evaluate(e=>[getComputedStyle(e).opacity,getComputedStyle(e).pointerEvents]);
    assert.deepEqual(await style(),['0.2','none']);
    await shot('drag');
    await page.mouse.up();
    assert.deepEqual(await style(),['1','auto']);
    await signal.click();
    assert.equal(await signal.count(),0);
    assert.deepEqual(await page.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(c=>[c.sim.usedSkyArrowThisMatch,c.sim.store.data.skyArrowCount])),[true,1]);
    await page.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(c=>{
      if(!c.sim.store.equip(c.sim.store.faction==='horde'?102:202,2))throw Error('manual substitution');
    }));
    await settle(false);
    await shot('retry');
    await check('.rival-links button');
    assert.equal(await page.locator('.rival-links .restore-core').count(),1);
    await page.locator('.restore-core').click();
    assert.match(await page.locator('.starter-state').innerText(),/已满编/);
    await shot('restored');
    await isolated();
    assert.deepEqual(errors,[]);
    console.log('PASS',id,'four lineups, forge, quick talent, seven drops, crisis, drag and rescue',rect);
  } catch(e) {
    await shot('failure');
    console.log(id,errors,await page.locator('body').innerText().then(t=>t.slice(-320)));
    throw e;
  } finally {await page.close()}
}

async function veteran(browser,side,stage,width,height,surface) {
  const page=await probePage(browser,{offline:true,viewport:{width,height},deviceScaleFactor:2,
    hasTouch:width<900,isMobile:width<900,reducedMotion:'reduce'});
  const verify=await mountCandidate(page), errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(6000);
  const name='veteran-'+side+'-'+stage+'-'+width+'x'+height+'-'+surface;
  const save=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('azeroth.frontlines.v4')));
  const shot=async step=>{
    const bytes=await page.screenshot({path:path.join(dir,name+'-'+step+'.png'),animations:'disabled'});
    assert.equal(bytes.readUInt32BE(16),width*2);
    assert.equal(bytes.readUInt32BE(20),height*2);
  };
  const center=el=>el.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
  await page.addInitScript(({side,stage})=>{
    const deck=side==='alliance'?[201,203,205,244,144,202,204,206]:[103,104,114,136,144,122,101,150];
    localStorage.setItem('azeroth.frontlines.v4',JSON.stringify({
      factionChosen:true,faction:side,firstStep:stage===1?'paused':'done',levelScale:15,
      muted:true,talentPoints:12,deployTaught:true,rapidSeen:true,arrowTaught:true,
      [side]:{stage,wins:stage-1,deck}
    }));
  },{side,stage});
  try {
    await page.goto(fixtureURL);
    await page.locator('.hub').waitFor();
    await page.locator('#boot-splash').waitFor({state:'detached'});
    const post=!['hub','deck'].includes(surface);
    if(surface==='deck') await page.locator('[data-action=tab][data-value=deck]').click();
    if(post) {
      await page.evaluate(mode=>window.__AZEROTH_DEBUG__.startBattle({mode,stage:1,ai:false,seed:7}),surface);
      await page.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle?.phase==='combat');
      const report=await page.evaluate(()=>window.__AZEROTH_DEBUG__.forceSettleBattle(true));
      assert.equal(report.mode,surface);
    }
    const scope=post?'.outcome .bond-guide':surface==='deck'?'.bond-rack':'.hub .bond-guide';
    const group=page.locator(scope),warning=group.locator('.bond-alert');
    await warning.waitFor();
    assert.match(await warning.innerText(),/未激活英雄羁绊/);
    if(stage>=13 && surface!=='deck') assert.equal(await group.locator('.bond-matrix .bond-choice').count(),5);
    await center(warning);
    await shot('guide');
    const before=(await save())[side];
    assert(!before.starterBondGranted);
    await group.locator(stage>=5 && stage<=8 || stage===11 ? '.bond-choice' : '.restore-core,.bond-fit').first().click();
    assert.match(await page.locator('#message').textContent(),/补发三位核心名将各 \+15 碎片/);
    assert.equal(await warning.count(),0);
    const equipped=(await save())[side];
    assert(equipped.starterBondGranted);
    const diff=equipped.deck.filter(id=>equipped.cards[id].shards-(before.cards?.[id]?.shards??0)===15);
    assert.equal(diff.length,3);
    const forge=surface==='deck'?page.locator('[data-action=forge-deck]'):post?
      page.locator('.outcome .bond-forge,.outcome .rival-forge,.outcome [data-action=forge-result]').first():
      group.locator('.bond-forge');
    await center(forge);
    await shot('equipped');
    await forge.click();
    const after=await save();
    assert(diff.every(id=>after[side].cards[id].level>equipped.cards[id].level));
    if(surface==='hub') assert.match(await page.locator('#message').innerText(),/全队生命 \+\d+ · 攻击 \+\d+/);
    const talent=group.locator('.bond-talent');
    await center(talent);
    await shot('forged');
    await talent.click();
    const node=page.locator('.branches [data-action=learn]:enabled:focus');
    await node.waitFor();
    await shot('talent');
    await node.click();
    assert((await save()).talentPoints<after.talentPoints);
    await verify();
    assert.deepEqual(errors,[]);
    console.log('PASS',name,diff);
  } catch (e) {
    console.log(name,errors,await page.locator('body').innerText().then(x=>x.slice(-420)));
    await shot('failure');
    throw e;
  } finally {await page.close()}
}

(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--use-gl=angle']});
  try {
    for(const fixture of [
      ['alliance',3,390,844,'hub'],['horde',13,1360,860,'hub'],
      ['alliance',13,320,568,'hub'],['horde',3,568,320,'hub'],
      ['horde',1,375,600,'hub'],['alliance',6,844,390,'hub'],
      ['horde',13,390,844,'deck'],['alliance',3,390,844,'practice'],
      ['horde',13,390,844,'arena'],['alliance',13,1360,860,'bounty'],
    ]) await veteran(browser,...fixture);
    if(!process.env.AF_V38_VETERAN_ONLY) for (const [w,h] of [[320,568],[568,320],[375,600],[390,844],[844,390],[1360,860],[1920,1080]])
      for(const f of ['alliance','horde']) await check(browser,w,h,f);
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1;});
