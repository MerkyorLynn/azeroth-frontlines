'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const {probePage,mountCandidate,fixtureURL,fixtureOrigin} = require('./probe.cjs');

const out = path.resolve(process.env.AF_QA_OUT || 'artifacts/qa','v55');
const shots = path.join(out,'shots');
fs.mkdirSync(shots,{recursive:true});
const sizes = [[1024,576],[1120,630],[1440,900],[360,640],[390,844]];
const key = 'azeroth.frontlines.v4';
const monday = '2026-12-21', sunday = '2026-12-27';
const report = {passed:false,views:[],errors:[]};
const horde = [135,134,101,104,136,114,143,122], alliance = [245,240,226,244,246,201,203,206];
function veteran(game,date) {
  const s = new game.PlayerStore(()=>date,game.memoryStore());
  Object.assign(s.data,{faction:'horde',factionChosen:true,firstStep:'done',introMatches:2,muted:true,
    arrowTaught:true,deployTaught:true,loginDays:9,dispatchSeenDate:date});
  Object.assign(s.data.horde,{stage:21,wins:20,starterBondGranted:true,deck:horde,command:game.commandMask(10)});
  Object.assign(s.data.alliance,{stage:7,wins:6,starterBondGranted:true,deck:alliance});
  for (const k of horde) Object.assign(s.army.cards[k],{level:8,mask:game.cardMask(6)});
  s.save();
  return s.data;
}
const progress = data=>['horde','alliance'].map(f=>({
  deck:data[f].deck,command:data[f].command,
  cards:Object.entries(data[f].cards).map(([id,c])=>[id,c.level,c.mask,c.legacyFloor]),
}));

async function scenario(browser,game,[width,height],view,date) {
  const tag = width+'x'+height, touch = width<900;
  const p = await probePage(browser,{viewport:{width,height},hasTouch:touch,isMobile:touch,
    timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
  const verify = await mountCandidate(p);
  // Only the wake probe sees a newer entry. The actual game is the unchanged local build.
  await p.route(fixtureOrigin+'/',r=>r.fulfill({contentType:'text/html',body:'<script src="./assets/index-v55test.js"></script>'}));
  p.on('pageerror',e=>report.errors.push([tag,e.message]));
  p.on('console',m=>{if(m.type()==='error') report.errors.push([tag,m.text()]);});
  p.setDefaultTimeout(9000);
  const state = ()=>p.evaluate(()=>window.__AZEROTH_DEBUG__.getState());
  const save = ()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  const click = async (action,value)=>{
    const el = p.locator('[data-action="'+action+'"]'+(value===undefined?'':'[data-value="'+value+'"]')).first();
    await (touch ? el.tap() : el.click());
  };
  const ready = ()=>p.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  });
  const time = (date,hour=8)=>p.clock.setFixedTime(new Date(date+'T0'+hour+':00:00Z'));
  async function load(date) {
    const data = veteran(game,date);
    await time(date);
    await p.addInitScript(([k,d])=>{if(!localStorage.getItem(k)) localStorage.setItem(k,JSON.stringify(d));},[key,data]);
    await p.goto(fixtureURL);
    await p.locator('#boot-splash').waitFor({state:'hidden'});
    await p.locator('.hub').waitFor();
    await ready();
    const initial = await save();
    assert.equal(initial.dispatchSeenDate,date);
    assert.equal(initial.date,date);
    assert.equal((await state()).modal,'');
    assert.deepEqual(progress(initial),progress(data));
    return progress(data);
  }
  async function shot(scene,targets) {
    if (targets.startsWith('.hand')) {
      await p.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle.elapsed>2.8);
      await p.evaluate(()=>Promise.all([...document.querySelectorAll('.hand img')].map(img=>img.decode())));
    }
    await ready();
    const geometry = await p.evaluate(selector=>{
      const nodes = [...document.querySelectorAll(
        'html,.page,.modal,.outcome-scroll,.dispatch section,.dispatch small,.update-pill,.bounty-board,.duty-seat,.duty-seat summary,.modal button'
      )].filter(e=>e.clientWidth);
      const overflow = nodes.filter(e=>e.scrollWidth>e.clientWidth ||
        (e.matches('.modal,.update-pill,.duty-seat button') && e.scrollHeight>e.clientHeight))
        .map(e=>[e.className,e.scrollWidth-e.clientWidth,e.scrollHeight-e.clientHeight]);
      const rects = [...document.querySelectorAll(selector)].map(el=>{
        const {x,y,width:w,height:h,right,bottom} = el.getBoundingClientRect();
        const visible = w>0 && h>0 && x>=0 && y>=0 && right<=innerWidth+.01 && bottom<=innerHeight+.01 &&
          el.contains(document.elementFromPoint(x+w/2,y+h/2));
        return {id:el.dataset.action || el.className,x,y,w,h,visible};
      });
      return {overflow,rects};
    },targets);
    view.layout.push({scene,...geometry});
    await p.screenshot({path:path.join(shots,tag+'-'+scene+'.png'),animations:'disabled'});
    assert.deepEqual(geometry.overflow,[],tag+' '+scene+' '+JSON.stringify(geometry.overflow));
    assert(geometry.rects.length && geometry.rects.every(r=>r.visible),tag+' '+scene+' '+JSON.stringify(geometry.rects));
    assert.deepEqual(report.errors,[]);
  }

  async function dispatch(date) {
    const net = ()=>p.locator('.net-entry,.net-entry [data-pvp=open]').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().bottom));
    const baseline = await net();
    assert.equal(baseline.length,2);
    await time(date,9);
    await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await p.locator('.supplies > .update-pill').waitFor();
    await ready();
    const after = await net();
    assert.deepEqual(after,baseline,tag+' lobby shifted');
    await click('dispatch');
    await p.locator('.dispatch > .update-pill').waitFor();
    await ready();
    const metrics = await p.evaluate(()=>{
      const hint = document.querySelector('.dispatch section small');
      const suffix = ' · 借阵同步战力，不改原卡组';
      const label = hint.textContent;
      const pill = document.querySelector('.dispatch > .update-pill');
      const box = ()=>{
        const {x,y,width,height} = pill.getBoundingClientRect();
        return [x,y,width,height];
      };
      // Measure V54 text in the identical modal, then restore the candidate before capture.
      hint.textContent = label.startsWith('首通') ? '红卡碎片 +30 · 天赋 +6（首通）' : label.slice(0,-suffix.length);
      const before = box();
      hint.textContent = label;
      const current = box();
      const range = document.createRange();
      range.selectNodeContents(hint);
      return {label,synced:label.endsWith(suffix),lines:range.getClientRects().length,
        before,current,shift:Math.max(...current.map((n,i)=>Math.abs(n-before[i])))};
    });
    view.updates.push({date,baseline,after,...metrics});
    await shot(date===sunday?'sunday-dispatch':'dispatch','.dispatch .update-pill,.dispatch [data-action=dispatch-duty],.dispatch [data-action=dispatch-close]');
    assert(metrics.synced && metrics.lines===1 && metrics.shift===0,tag+' '+JSON.stringify(metrics));
  }
  async function battle(id,tier,before,scene) {
    const faction = game.order(id,'horde').faction;
    const deck = game.dutyDeck(id,faction);
    await p.locator('.hand').waitFor();
    const initial = await state();
    assert.equal(initial.battle.mode,'bounty');
    assert.equal(initial.faction,faction);
    assert.deepEqual(initial.battle.opening[0],deck);
    assert.deepEqual(progress(await save()),before);
    const card = deck[2];
    assert.equal((await save())[faction].cards[card].level,1);
    const unit = await p.evaluate(k=>{
      const debug = window.__AZEROTH_DEBUG__;
      if (!debug.deploy(2,4.2,6)) throw Error('legal deployment rejected');
      return debug.getState().battle.units.find(u=>u.id===k && !u.companion);
    },card);
    const stats = game.combatStats(game.UNITS[card],8,game.cardMask(6),game.commandMask(10));
    assert.equal(unit.level,8);
    assert.equal(unit.hp,stats.finalHp);
    await p.waitForFunction(()=>document.querySelectorAll('.tower-life').length===6);
    if (scene) await shot(scene,'.hand [data-value]');
    const result = await p.evaluate(()=>window.__AZEROTH_DEBUG__.forceSettleBattle(true));
    await p.locator('.bounty-result').waitFor();
    assert(result.victory);
    assert.deepEqual(result.deck,deck);
    assert.equal(result.bounty.tier,tier);
    assert.equal(result.bounty.reward.redId,id);
    if (id===251) assert.equal(result.bounty.sundayBonus.red,30);
    assert.deepEqual(progress(await save()),before);
    view.runs.push({id,tier,deck,unit,reward:result.bounty.reward});
  }

  async function home(before,deck) {
    await click('home');
    await p.locator('.hub').waitFor();
    assert.deepEqual((await state()).deck,deck);
    assert.deepEqual(progress(await save()),before);
    await p.reload();
    await p.locator('#boot-splash').waitFor({state:'hidden'});
    assert.deepEqual(progress(await save()),before);
    await click('launch','campaign');
    await p.locator('.hand').waitFor();
    const {battle} = await state();
    assert.equal(battle.mode,'campaign');
    assert.deepEqual(battle.opening[0],deck);
  }

  try {
    const before = await load(date);
    await dispatch(date);
    if (date===monday) {
      await click('dispatch-duty');
      for (const tier of [0,1,2]) {
        if (tier) await click('again');
        await battle(136,tier,before,tier===0?'borrowed':null);
      }
      await shot('legend-win','.outcome .actions button');
      await home(before,horde);
      await shot('campaign','.hand [data-value]');
    } else {
      await click('dispatch-close');
      await click('bounties');
      assert.equal(await p.locator('.duty-picks button').count(),6);
      await click('duty-pick',251);
      assert.match(await p.locator('.duty-seat summary').innerText(),/切换至联盟.*同步 Lv\.8（不改原卡组）/);
      await shot('sunday-pick','.duty-picks button,[data-action=duty-start],.bounty-fight');
      await click('duty-start',251);
      await battle(251,0,before,'sunday-borrowed');
      await shot('sunday-win','.outcome .actions button');
      await home(before,alliance);
    }
    await verify();
    assert.deepEqual(report.errors,[]);
    console.log('PASS',tag,date,'Lv.8, reload, campaign, 0 overflow, 0.00px shift');
  } finally { await p.context().close(); }
}

(async()=>{
  assert(!process.env.AF_PVP_URL,'local only');
  const {v55Fixture} = await import('./v55-contract.mjs');
  const game = await v55Fixture();
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-background-networking','--use-gl=angle']});
  try {
    report.browser = browser.version();
    for (const size of sizes) {
      const view = {tag:size.join('x'),layout:[],updates:[],runs:[]};
      report.views.push(view);
      for (const date of [monday,sunday]) await scenario(browser,game,size,view,date);
    }
    assert.deepEqual(report.errors,[]);
    report.passed = true;
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(out,'ui.json'),JSON.stringify(report,null,2));
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
