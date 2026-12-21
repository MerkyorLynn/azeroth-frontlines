'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const {probePage,mountCandidate,fixtureURL,fixtureOrigin}=require('./probe.cjs');
const out=path.resolve(process.env.AF_QA_OUT||'artifacts/qa');
const shots=path.join(out,'shots');
fs.mkdirSync(shots,{recursive:true});
const key='azeroth.frontlines.v4';
const views=[];

async function check(browser,width,height){
  const tag=width+'x'+height,touch=width<900;
  const p=await probePage(browser,{offline:true,viewport:{width,height},reducedMotion:'reduce',
    hasTouch:touch,isMobile:touch,timezoneId:'Asia/Shanghai'});
  const errors=[],results={tag,stages:[],shots:[]};
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(8000);
  const isolated=await mountCandidate(p);
  // As in V37, expose the controller only in the isolated test response.
  await p.route(/\/assets\/index-[^/]+\.js$/,route=>{
    const url=new URL(route.request().url());
    assert.equal(url.origin,fixtureOrigin);
    const file=path.join('dist','assets',path.basename(url.pathname));
    const body=fs.readFileSync(file,'utf8').replace(/fireSkyArrow:\(\)=>([\w$]+)\?\.sim\.fireSkyArrow\(\)/,
      'inspect:fn=>fn($1),$&');
    assert(body.includes('inspect:fn=>fn('));
    return route.fulfill({contentType:'application/javascript',body});
  });
  const state=()=>p.evaluate(()=>window.__AZEROTH_DEBUG__.getState());
  const click=selector=>touch?p.locator(selector).first().tap():p.locator(selector).first().click();
  const ready=()=>p.locator('#boot-splash').waitFor({state:'hidden'});
  async function shot(name){
    const file=tag+'-'+name+'.png';
    const overflow=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('.page,.modal,.outcome-scroll,.arena-column,.counter-line,.counter-retry')]
      .filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.className,e.clientWidth,e.scrollWidth]));
    await p.screenshot({path:path.join(shots,file),animations:name==='hits'?'allow':'disabled'});
    assert.deepEqual(overflow,[],file);
    results.shots.push(file);
  }
  async function visible(selector){
    const boxes=await p.locator(selector).evaluateAll(es=>es.map(e=>{
      const b=e.getBoundingClientRect(),hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
      return [e.className,b.x,b.y,b.width,b.height,b.width>0&&b.height>0&&b.x>=-1&&b.y>=-1&&
        b.right<=innerWidth+1&&b.bottom<=innerHeight+1&&e.contains(hit)];
    }));
    assert(boxes.length&&boxes.every(b=>b.at(-1)),tag+' '+JSON.stringify(boxes));
    return boxes;
  }
  async function badges(selector,n){
    const checks=await p.locator(selector+' .hs-card').evaluateAll(cards=>cards.map(c=>{
      const mark=c.querySelector('.hs-counter'),r=mark?.getBoundingClientRect(),box=c.getBoundingClientRect();
      const title=c.querySelector('.hs-name').getBoundingClientRect();
      return [c.getAttribute('aria-label'),c.title,mark?.textContent,!!r&&r.top>=box.top&&r.bottom<=title.top&&
        r.left>=box.left&&r.right<=box.right&&r.height>=9&&getComputedStyle(mark).pointerEvents==='none'&&
        mark.getAttribute('aria-hidden')==='true'&&c.title.includes('克制')];
    }));
    assert.equal(checks.length,n);
    assert(checks.every(x=>x.at(-1)),tag+' '+JSON.stringify(checks));
  }
  try{
    await p.clock.setFixedTime(new Date('2026-12-21T10:00:00Z'));
    await p.goto(fixtureURL);await ready();
    for(const stage of [6,14,19,20]){
      const deck=[245,240,226,244,246,201,203,206];
      const cards=Object.fromEntries(deck.map((id,i)=>[id,{level:i<4?9:8,owned:true,mask:id===244?4095:0}]));
      const data={levelScale:15,faction:'alliance',factionChosen:true,firstStep:'done',introMatches:2,
        muted:true,arrowTaught:true,deployTaught:true,skyArrowCount:3,dispatchSeenDate:'2026-12-21',
        alliance:{stage,wins:stage-1,starterBondGranted:true,deck,cards,command:262143},horde:{stage:2,wins:1}};
      await p.evaluate(([k,s])=>localStorage.setItem(k,JSON.stringify(s)),[key,data]);
      await p.goto(fixtureURL);await ready();
      await p.locator('.feature .intel-matrix').waitFor();
      assert.deepEqual(await p.locator('.arena-column > *').evaluateAll(es=>es.map(e=>e.classList[0])),
        ['feature','bond-guide','net-entry','modes']);
      const cue=await p.locator('.feature .rival-intel .counter-cue').innerText();
      assert.match(cue,/防空|拆炮|135%|140%|150%/);
      if(stage===19)assert.match(cue,/重炮/);
      await shot('hub-'+stage);
      const controls=await visible('.feature .intel-matrix,.feature [data-action=launch],.net-entry button');
      results.stages.push({stage,cue,controls});
      await click('.intel-matrix');
      assert.match(await p.locator('.matrix').innerText(),/魔兽护甲与陆空克制军略图/);
      assert.equal(await p.locator('.matrix tbody td').count(),16);
      if(stage===20)await shot('matrix');
      await click('.modal [data-action=close]');
      if(stage<19)continue;
      if(stage===20){
        await click('nav [data-action=tab][data-value=deck]');
        await p.waitForSelector('html.has-frames');
        await p.locator('.deck-row').evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
        await badges('.deck-row',8);
        await visible('.deck-row .hs-card');
        await shot('deck');
        await click('nav [data-action=tab][data-value=battle]');
      }
      await click('.feature [data-action=launch]');
      await p.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle?.phase==='combat');
      await badges('.hand',4);
      if(stage===20)await hits(p,shot);
      if(stage===20)await click('.duel [data-action=exit]');
      else await p.evaluate(()=>window.__AZEROTH_DEBUG__.forceSettleBattle(false));
      const chip='.outcome .counter-chip';
      await p.locator(chip).waitFor();
      await shot('defeat-'+stage);
      await visible(chip+',.outcome [data-action=again]');
      assert.match(await p.locator(chip).innerText(),/当关针对推荐 · 一键启用/);
      assert.equal(await p.locator('.counter-retry .bond-choice').count(),5);
      await click(chip);
      assert.match(await p.locator(chip).innerText(),/已装备当关推荐/);
      assert.equal(await p.locator('.counter-retry details[open] .bond-choice').count(),4);
      let changed=(await state()).deck;
      assert.notDeepEqual(changed,deck);
      await p.locator('.counter-retry').evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
      await p.waitForFunction(()=>!document.querySelector('#message.show'));
      await shot('equipped-'+stage);
      if(stage===20){
        await click('.counter-retry .bond-choice:enabled');
        const alt=(await state()).deck;
        assert.notDeepEqual(alt,changed);
        changed=alt;
      }
      await click('.outcome [data-action=again]');
      await p.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle?.phase==='combat');
      const battle=(await state()).battle;
      assert.equal(battle.stage,stage);
      assert.deepEqual(battle.opening[0],changed);
      await p.evaluate(()=>window.__AZEROTH_DEBUG__.forceSettleBattle(true));
      assert.equal(await p.locator('.outcome .counter-retry').count(),0);
    }
    await isolated();assert.deepEqual(errors,[]);
    views.push(results);console.log('PASS',tag,results.shots.length,'screens');
  } catch(e){
    await p.screenshot({path:path.join(out,'failed-'+tag+'.png')});
    throw e;
  } finally {await p.close()}
}

async function hits(p,shot){
  await p.waitForFunction(()=>!document.querySelector('#message.show'));
  const result=await p.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(c=>{
    cancelAnimationFrame(c.frame);
    const s=c.sim, bow=s.spawn(0,206,-4.2,2), left=s.spawn(1,135,-4.2,-2,true);
    const hint=()=>c.cues.update('');
    const logs=[],render=s.onFx,events=[];
    s.onFx=e=>{
      if(e.kind==='hit'&&e.playerAttack){logs.push([e.text,e.tier]);events.push(e)}
      render(e);
    };
    // Replay the same effects against isolated UI state, leaving the match untouched.
    const trial=sim=>Object.assign(Object.create(Object.getPrototypeOf(c.cues)),c.cues,{sim});
    const network=trial({...s,mode:'campaign',opts:{pvp:true}});
    const withMage=trial({...s,mode:'bounty',units:[]});
    for(let i=0;i<3;i++)s.damage(bow,left,40);
    const first=hint();
    s.damage(bow,left,40);
    const resist=hint();
    const mage=s.spawn(0,244,4.2,2),right=s.spawn(1,135,4.2,-2,true);
    s.damage(mage,right,80);
    const immediate=hint();
    s.elapsed+=8;
    s.damage(mage,right,80);
    s.damage(bow,left,40);
    s.damage(bow,left,40);
    c.hud();c.field.render(s.elapsed,0);
    const counter=hint();
    const tags=Array.from(document.querySelectorAll('.floating.number')).filter(e=>e.getAnimations().length)
      .map(e=>{
        for(const anim of e.getAnimations()){anim.pause();anim.currentTime=100}
        return {color:getComputedStyle(e).color,text:e.textContent,cls:e.className,size:parseFloat(e.style.fontSize)};
      });
    withMage.sim.units=[mage];
    for(const e of events)network.teach(e);
    for(const e of events.slice(0,4))withMage.teach(e);
    const repeat=trial({...s,mode:'campaign',elapsed:s.elapsed+10,units:[]});
    for(const e of events)repeat.teach(e);
    const limits=[network.cue,withMage.cue,repeat.cueAt===c.cues.cueAt];
    return {logs,first,resist,immediate,counter,tags,limits,slots:document.querySelectorAll('.floating').length,
      stats:c.graphics().readouts};
  }));
  assert.equal(result.slots,32);
  assert.deepEqual(result.limits,['','',true]);
  assert(result.logs.length===8&&result.logs.every(([text])=>/^\d+$/.test(text)));
  assert.equal(result.first,'');
  assert.match(result.resist,/破甲/);
  assert.equal(result.immediate,result.resist);
  assert.match(result.counter,/135%/);
  const gold=result.tags.find(t=>t.cls.includes('counter')),gray=result.tags.find(t=>t.cls.includes('resist'));
  assert(gold&&gray&&gold.size>gray.size,JSON.stringify(result));
  assert.equal(gold.color,'rgb(255, 216, 77)');
  assert.equal(gray.color,'rgb(157, 176, 200)');
  assert.equal(+gray.text,+result.logs[6][0]+Number(result.logs[7][0]));
  assert(result.stats.merged>=4&&result.stats.maxVisible<=32);
  await p.waitForFunction(()=>['counter','resist'].every(t=>[...document.querySelectorAll('.floating.number.'+t)]
    .some(e=>Number(getComputedStyle(e).opacity)>.9)));
  await shot('hits');
}
(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-background-networking','--use-gl=angle']});
  try{
    for(const [w,h] of [[320,568],[390,844],[844,390],[1360,860]])await check(b,w,h);
    fs.writeFileSync(path.join(out,'v51-views.json'),JSON.stringify(views,null,2));
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
