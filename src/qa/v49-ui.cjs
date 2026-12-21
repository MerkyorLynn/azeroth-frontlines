'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {chromium}=require('playwright');
const {probePage,mountCandidate,fixtureURL}=require('./probe.cjs');
assert(!process.env.AF_PVP_URL,'local only');
const {client,withServer,openLobby,phase,report}=require('./v39-pvp-ui.cjs');
const out=path.resolve(process.env.AF_QA_OUT||'artifacts/qa','v49');
fs.mkdirSync(out,{recursive:true});
const key='azeroth.frontlines.v4';
const fixture={levelScale:15,faction:'horde',factionChosen:true,firstStep:'done',introMatches:2,muted:true,
  arrowTaught:true,deployTaught:true,skyArrowCount:3,
  horde:{stage:13,wins:19,starterBondGranted:true,deck:[135,134,101,104,136,114,143,122],
    cards:{136:{level:15,owned:true,shards:90}}},alliance:{stage:2,wins:1}};
async function viewport(browser,width,height){
  const tag=width+'x'+height;
  const p=await probePage(browser,{offline:true,viewport:{width,height},reducedMotion:'reduce',hasTouch:width<900,
    isMobile:width<900,timezoneId:'Asia/Shanghai'});
  const errors=[];
  p.on('pageerror',e=>errors.push(String(e)));
  p.setDefaultTimeout(8000);
  const isolated=await mountCandidate(p);
  await p.clock.setFixedTime(new Date('2026-12-20T11:00:00Z'));
  await p.addInitScript(({key,fixture})=>localStorage.setItem(key,JSON.stringify(fixture)),{key,fixture});
  const state=()=>p.evaluate(()=>window.__AZEROTH_DEBUG__.getState());
  const settle=win=>p.evaluate(win=>window.__AZEROTH_DEBUG__.forceSettleBattle(win),win);
  const press=locator=>width<900?locator.tap():locator.click();
  const click=(a,v)=>press(p.locator('[data-action="'+a+'"]'+(v===undefined?'':'[data-value="'+v+'"]')).first());
  async function shot(name,selector){
    const boxes=await p.locator(selector).evaluateAll(els=>els.map(el=>{
      const b=el.getBoundingClientRect();
      const hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
      return [el.dataset.action||el.dataset.pvp||el.className,b.x,b.y,b.width,b.height,
        b.width>0&&b.height>0&&b.x>=-1&&b.right<=innerWidth+1&&b.y>=-1&&b.bottom<=innerHeight+1&&el.contains(hit)];
    }));
    await p.screenshot({path:path.join(out,tag+'-'+name+'.png'),animations:'disabled'});
    assert(boxes.length&&boxes.every(b=>b.at(-1)),tag+' '+name+JSON.stringify(boxes));
    assert(await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('.page,.modal,.net-panel,.outcome-scroll')]
      .every(e=>e.scrollWidth<=e.clientWidth+1)),tag+' '+name+' overflow');
  }
  try{
    await p.goto(fixtureURL);
    await p.locator('#boot-splash').waitFor({state:'hidden'});
    if(width===568){
      // A weekday has no picker. Both the compact and expanded grids need independent hit targets.
      for(let day=20;day<=26;day++){
        await p.clock.setFixedTime(new Date('2026-12-'+day+'T11:00:00Z'));
        // Wait for the day rollover before tapping the hub underneath its daily dialog.
        if(day===20) assert.equal((await state()).modal,'');
        else {
          await p.locator('.modal.dispatch').waitFor();
          assert.equal(await p.evaluate(k=>JSON.parse(localStorage.getItem(k)).dispatchSeenDate,key),'2026-12-'+day);
          await click('dispatch-close');
        }
        await click('bounties');
        assert.equal(await p.locator('.duty-picks button').count(),day===20?6:0);
        await shot('day-'+day,'[data-action=duty-start],.bounty-fight,.duty-picks button,.bounty-row');
        await click('close');
      }
      await isolated();assert.deepEqual(errors,[]);
      console.log('PASS',tag,'seven daily layouts');
      return;
    }
    await p.locator('.counter-chip').waitFor();
    assert.deepEqual(await p.locator('.arena-column > *').evaluateAll(es=>es.map(e=>e.classList[0])),
      ['feature','bond-guide','net-entry','modes']);
    await shot('hub','.net-entry button,.counter-chip,.feature [data-action=launch]');
    await press(p.locator('.counter-chip'));
    assert((await state()).deck.includes(127));
    await click('gift');
    const gifts=p.locator('.gift-options button');
    assert.equal(await gifts.count(),6);
    assert.match(await gifts.first().innerText(),/推荐补给/);
    assert.match(await p.locator('.gift-options [data-value="136"]').innerText(),/Lv.15.*★4/);
    await click('close');
    await click('tab','deck');
    const card=p.locator('[data-action=detail][data-value="136"]').first();
    await press(card);
    assert.match(await p.locator('.modal .mastery').first().innerText(),/★4.*90\/150/);
    await click('close');await click('tab','battle');
    await click('bounties');
    assert.equal(await p.locator('.duty-picks button').count(),6);
    await click('duty-pick',251);
    await shot('sunday','.duty-picks button,[data-action=duty-start],.bounty-fight');
    await click('duty-start');
    const s=await state();
    assert.equal(s.faction,'alliance');assert.equal(s.battle.mode,'bounty');
    assert([251,253,252].every(k=>s.battle.opening[0].includes(k)));
    const result=await settle(true);
    assert.equal(result.bounty.sundayBonus.red,30);
    assert.match(await p.locator('.bounty-result').innerText(),/诸神集结礼袋/);
    await shot('bonus','.bounty-prize,.bounty-result .mastery,.outcome .actions button');
    await click('home');
    await shot('leap','.leap,.net-entry button');
    await click('veteran-leap');assert.equal((await state()).stage,9);
    for(const mode of ['arena','sigils']){
      if(mode==='arena')await click('launch',mode);else await click(mode);
      const before=(await state()).battle;
      await settle(false);
      await shot(mode,'.outcome .actions button');
      await click('reroll-next');
      const after=(await state()).battle;
      assert.notEqual(before.arenaId,after.arenaId);
      assert.notDeepEqual(before.opening[1],after.opening[1]);
      assert.equal(!!after.sigils,mode==='sigils');
      assert.equal(after.mode,before.mode);
      await settle(true);await click('home');
    }
    await press(p.locator('[data-pvp=open]'));
    const list=p.locator('.champion-ring>div button');
    await list.first().waitFor();
    assert.equal(await list.count(),6);
    await list.last().scrollIntoViewIfNeeded();
    await shot('ring','.champion-ring>div button');
    await press(list.last());
    assert.deepEqual((await state()).battle.opening[1],[238,242,203,206,227,201,145,247]);
    await settle(true);await click('home');
    await press(p.locator('[data-pvp=open]'));
    assert.match(await p.locator('.champion-ring').innerText(),/已破擂 1\/6/);
    await press(p.locator('[data-pvp=close]'));
    await click('tab','records');
    const honor=p.locator('.veteran-honor');
    assert.match(await honor.innerText(),/远征总军阶[\s\S]*神话专精 [1-6]\/6 · 已破擂 1\/6/);
    await shot('rank','.veteran-honor button');
    const prev=await honor.innerText();
    await click('reroll-preview');assert.notEqual(await honor.innerText(),prev);
    await isolated();assert.deepEqual(errors,[]);
    console.log('PASS',tag,'Sunday, leap, rerolls, mastery, offline champion');
  }finally{await p.context().close()}
}
async function handoff(browser,home){
  const view={size:[390,844],clients:{},shots:[]};
  const a=await client(browser,home,view,'challenger',fixture);
  const b=await client(browser,home,view,'opponent',true);
  try{
    await a.enter();await b.enter();await openLobby(a);
    const snapshot=()=>a.page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
    const before=await snapshot();
    await a.press('champion');
    await a.page.locator('.net-pill.in-field').waitFor();
    await a.page.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle?.units.some(u=>u.hp>0&&u.level===9));
    assert((await a.state()).background);
    await a.page.screenshot({path:path.join(out,'flag.png')});
    await openLobby(b);await b.press('match');
    await Promise.all([a,b].map(c=>phase(c,'battle',40000)));
    assert(!(await a.state()).bot);
    assert.equal(await a.page.locator('#app .duel,.net-pill').count(),0);
    const after=await snapshot();
    for(const k of ['championsCleared','history','skyArrowCount','arenaPoints','talentPoints'])assert.deepEqual(after[k],before[k]);
    await a.page.screenshot({path:path.join(out,'takeover.png')});
    await a.press('surrender');await a.press('confirm');
    await Promise.all([a,b].map(c=>phase(c,'end')));
    console.log('PASS loopback champion preemption, no phantom reward, arrow or badge');
  }finally{await Promise.all([a.finish(),b.finish()])}
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-background-networking','--disable-renderer-backgrounding','--disable-background-timer-throttling']});
  const cwd=process.cwd();
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'v49-loopback-'));
  try{
    for(const [w,h] of [[568,320],[390,844],[320,568],[844,390],[1360,860]])await viewport(browser,w,h);
    // The normal server artifact is read-only. Build an ephemeral copy if absent.
    if(!fs.existsSync('dist-pvp/server.mjs')){
      require('esbuild').buildSync({entryPoints:['tools/pvp/server.mjs'],bundle:true,platform:'node',target:'node20',
        format:'esm',outfile:path.join(tmp,'dist-pvp/server.mjs'),
        banner:{js:"import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);"}});
      process.chdir(tmp);
    }
    await withServer(home=>handoff(browser,home));
    assert.deepEqual(report.errors,[]);
  }finally{process.chdir(cwd);await browser.close();fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
