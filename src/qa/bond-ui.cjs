// Run from the candidate root. No listener, fixture analytics, or network origin.
const { probePage, fixtureOrigin } = require('./probe.cjs');
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');

const dist = path.resolve(process.env.AF_BRIDGE_DIST || 'dist');
const out = process.env.AF_BRIDGE_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'frontlines-bridge-'));
const base = fixtureOrigin + '/azeroth-frontlines/';
const sizes = [[1360,860],[320,568],[390,844],[568,320],[844,390]];
const evidence = [];
fs.mkdirSync(out, { recursive: true });
console.log('Settlement QA', out);

(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args: ['--use-gl=angle', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  });
  const errors = [];
  try {
    const page = await probePage(browser, {
      viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1.5,
      hasTouch: true, offline: true, reducedMotion: 'reduce', timezoneId: 'Asia/Shanghai',
    });
    page.setDefaultTimeout(12000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(origin => {
      if (location.origin !== origin) return;
      localStorage.setItem('af.stats.choice', 'off');
      sessionStorage.removeItem('af.stats.pending');
      const params = new URL(location.href).searchParams;
      const faction=params.get('side'), stage=Number(params.get('stage')), build=params.get('build');
      const deck=faction==='horde'?[103,104,114,136,144,122,101,150]:[204,206,203,244,144,247,201,240];
      const maxed=build!=='resources';
      const cards=Object.fromEntries(deck.map(id=>[id,{
        level:build==='empty'?14:1,mask:maxed?4095:0,shards:build==='empty'?0:15,owned:true,
      }]));
      const day=new Date(Date.now()+28800000).toISOString().slice(0,10);
      localStorage.setItem('azeroth.frontlines.v4', JSON.stringify({
        levelScale:15,faction,factionChosen:true,firstStep:'done',muted:true,introMatches:2,
        rapidSeen:!params.has('unseen'),arrowTaught:true,deployTaught:true,skyArrowCount:3,
        talentPoints:0,bounties:{[day]:Number(params.get('stars'))},
        [faction]:{stage,wins:stage-1,command:maxed?262143:0,deck,cards},
      }));
    }, fixtureOrigin);
    await page.route('**/*', route => {
      const url = route.request().url();
      if (!url.startsWith(base)) {
        errors.push('Foreign origin refused: ' + new URL(url).origin);
        return route.abort();
      }
      const sub = new URL(url).pathname.slice('/azeroth-frontlines/'.length) || 'index.html';
      if (/^events\/?$/.test(sub)) {
        errors.push('Unexpected telemetry on offline origin');
        return route.fulfill({ status: 204 });
      }
      const file = path.resolve(dist, sub);
      if (!file.startsWith(dist + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        errors.push('Missing local asset: ' + sub);
        return route.abort();
      }
      return route.fulfill({ path: file });
    });

    const api = () => page.evaluate(() => window.__AZEROTH_DEBUG__.getState());
    const action = name => page.locator('[data-action="'+name+'"]').first();
    const settle = win => page.evaluate(v=>window.__AZEROTH_DEBUG__.forceSettleBattle(v),win);
    const start = async (stage=1,mode='campaign',opts={})=>{
      await page.evaluate(o=>window.__AZEROTH_DEBUG__.startBattle(o),{mode,stage,seed:0,...opts});
      await page.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle?.phase==='combat');
    };
    const load=async(stage,stars=0,build='empty',extra='')=>{
      const side=page.viewportSize().width%3?'horde':'alliance';
      await page.goto(base+'?side='+side+'&stage='+stage+'&stars='+stars+'&build='+build+extra);
      await page.locator('.hub').waitFor();
      await page.locator('#boot-splash').waitFor({state:'detached'});
      assert.equal(await page.evaluate(()=>localStorage.getItem('af.stats.choice')),'off');
    };

    const deck=async()=>(await api()).deck;
    const guide=async(sel, tag, stage, rack=false)=>{
      const box=page.locator(sel);
      await box.waitFor();
      const cards=box.locator('[data-action=bond]');
      const count=rack||stage>=9?4:1;
      assert.equal(await cards.count(),count,tag);
      const capture=async(label)=>{
        await box.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        await page.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame)});
        const {width,height}=page.viewportSize();
        const key=label+'-'+width+'x'+height;
        const results=await box.evaluate(el=>{
          const nodes=[...el.querySelectorAll('button')];
          const rect=nodes.map(button=>button.getBoundingClientRect());
          return {overflow:Math.max(...[el,...el.querySelectorAll('*')].map(e=>e.clientWidth?e.scrollWidth-e.clientWidth:0)),
            doc:document.documentElement.scrollWidth-innerWidth,
            gaps:rect.flatMap((r,i)=>rect.slice(i+1).map(o=>Math.max(o.top-r.bottom,r.top-o.bottom,o.left-r.right,r.left-o.right))),
            bounds:rect.map(r=>[r.x,r.y,r.width,r.height].map(Math.round))};
        });
        evidence.push({key,...results});
        const frame=await page.screenshot({path:path.join(out,key+'.png')});
        assert.equal(frame.readUInt32BE(16),width*1.5);
        assert.equal(frame.readUInt32BE(20),height*1.5);
        assert(results.gaps.every(n=>n>=7.99) && results.doc<=1 && results.overflow<=1,JSON.stringify(evidence.at(-1)));
      };
      const before=await deck();
      await capture(tag);
      for(let i=0;i<count;i++){
        const card=cards.nth(i);
        const val=Number(await card.getAttribute('data-value'));
        assert.equal(val,count===1?stage-5:i);
        if(await card.isDisabled())continue;
        await card.tap();
        await box.locator('[data-action=bond-undo]').waitFor();
        const after=await deck();
        assert.equal(new Set(after).size,8); assert.notDeepEqual(after,before);
        assert.equal(await card.getAttribute('aria-pressed'),'true');
        if(i===0)await capture(tag+'-equipped');
        await box.locator('[data-action=bond-undo]').tap();
        assert.deepEqual(await deck(),before);
      }
      if(stage>=9 && !rack) {
        await cards.nth(0).tap();
        const first=await deck();
        await cards.nth(3).tap();
        assert.notDeepEqual(await deck(),first);
        await box.locator('[data-action=bond-undo]').tap();
        assert.deepEqual(await deck(),first);
      }
      console.log('PASS',tag,page.viewportSize().width);
    };
    for(const [width,height] of sizes){
      await page.setViewportSize({width,height});
      const stage=[5,6,7,8,5][sizes.findIndex(s=>s[0]===width)];
      await load(stage,0,'resources');
      await guide('.hub .bond-guide','hub'+stage,stage);
      await page.locator('[data-action=tab][data-value=deck]').tap();
      await guide('.bond-rack','deck',stage,true);
      await start(stage-1); await settle(true);
      await guide('.outcome .bond-guide','win'+(stage-1),stage);
      await page.locator('.outcome .bond-guide [data-action=bond]').first().tap();
      await action('again').tap();
      assert.equal((await api()).battle.stageNumber,stage);
      await page.waitForFunction(()=>document.querySelector('#guide')?.textContent==='首张放塔后');
      await page.screenshot({path:path.join(out,'lesson-start-'+width+'.png')});
      await settle(false);
      assert.equal(await page.locator('.outcome .bond-guide').count(),1);
      await load(stage,0,'resources');await start(stage);await settle(false);
      await guide('.outcome .bond-guide','loss'+stage,stage);
      const exam=width===390||width===844?10:9;
      await load(exam,0,'resources');await guide('.hub .bond-guide','exam'+exam,exam);
      // The hub just undid a switch to the first preset. Start the victory flow with a fresh deck.
      await load(exam-1,0,'resources');await start(exam-1);await settle(true);
      await guide('.outcome .bond-guide','exam-win'+(exam-1),exam);
      await load(exam,0,'resources');await start(exam);await settle(false);
      await guide('.outcome .bond-guide','exam-loss'+exam,exam);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',evidence.length,'views · no analytics');
  } finally {
    fs.writeFileSync(path.join(out,'views.json'),JSON.stringify({dpr:1.5,errors,evidence},null,2));
    await browser.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1});
