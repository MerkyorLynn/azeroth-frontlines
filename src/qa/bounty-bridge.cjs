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
const sizes = [[1920,1080],[320,568],[390,844],[568,320],[844,390]];
const evidence = [], focusGaps = [];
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
    const shot = async (name, selectors, hit=true) => {
      const {width,height}=page.viewportSize();
      const tag=name+'-'+width+'x'+height;
      await page.evaluate(async()=>{await document.fonts.ready; await new Promise(requestAnimationFrame);});
      const bounds=await page.locator(selectors).evaluateAll(nodes=>nodes.map(el=>{
        const {left,top,right,bottom,width,height}=el.getBoundingClientRect();
        const centre=document.elementFromPoint((left+right)/2,(top+bottom)/2);
        return {id:el.dataset.action||el.className,left,top,right,bottom,
          overflow:el.scrollWidth-el.clientWidth, hit:el.contains(centre),visible:width>0&&height>0&&
          left>=-1&&top>=-1&&right<=innerWidth+1&&bottom<=innerHeight+1};
      }));
      const frame=await page.screenshot({path:path.join(out,tag+'.png'),scale:'device'});
      evidence.push({tag,bounds});
      assert.equal(frame.readUInt32BE(16),width*1.5);
      assert.equal(frame.readUInt32BE(20),height*1.5);
      assert(bounds.length&&bounds.every(b=>b.visible&&b.overflow<=1&&(!hit||b.hit)),JSON.stringify({tag,bounds}));
    };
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
    const noBridge=async()=>assert.equal(await page.locator('.bounty-invite,.bounty-supply,[data-action=rival-bounty]').count(),0);
    for (const [width,height] of sizes) {
      await page.setViewportSize({width,height});
      for (const [stage,stars] of [[3,0],[5,1],[10,2]]) {
        const win=stage===3, name=win?'result-bounty':'rival-bounty', tag=win?'win3':'loss'+stage;
        await load(stage,stars,win?'resources':'empty',win?'&unseen=1':'');
        await start(stage);
        const r=await settle(win);
        assert.equal(r.stageNumber,stage);
        await action(name).waitFor();
        if(win) {
          assert(!r.rapidOffer && r.bountyInvite);
          assert.match(await page.locator('.bounty-invite').innerText(),/红卡碎片 \+35.*上阵碎片 \+65.*天赋 \+12/);
          assert.match(await action('again').innerText(),/第 4 关/);
        } else {
          assert.equal(await page.locator('.rival-links .primary').count(),1);
          assert.match(await action(name).getAttribute('class'),/primary/);
          assert((await page.locator('.bounty-supply').innerText()).includes('红卡碎片 +'+[5,10,20][stars]));
        }
        await shot(tag,'.outcome [data-action='+name+'],.outcome .actions button');
        if (!win) {
          const gap = await action(name).evaluate(btn => {
            const label = btn.closest('.rival-advice').querySelector('.bounty-supply');
            const css = getComputedStyle(btn);
            const protrusion = Math.max(0, parseFloat(css.outlineWidth) + parseFloat(css.outlineOffset));
            return btn.getBoundingClientRect().top - protrusion - label.getBoundingClientRect().bottom;
          });
          focusGaps.push({ width, height, stage, gap });
          assert(gap >= 6, 'Bounty focus ring too close to reward label: ' + gap);
        }
        await action(name).tap();
        const play=page.locator('.bounty-fight');
        assert(await play.evaluate(el=>el===document.activeElement));
        assert.equal(+await play.getAttribute('data-value'),stars);
        await shot(tag+'-board','.bounty-fight');
        await play.tap();
        assert.equal((await api()).battle.mode,'bounty');
        const claimed=await settle(true);
        assert.equal(claimed.bounty.stars,stars+1);
        assert.equal(claimed.bounty.reward.red,[5,10,20][stars]);
        await noBridge();
        if(stars<2)assert.match(await action('again').innerText(),stars===0?/英雄/:/传说/);
        await action('home').tap();
        assert.equal((await api()).stage,win?4:stage);
        await page.locator('.march-cta').tap();
        const state=await api();
        assert.equal(state.battle.mode,'campaign');
        assert.equal(state.battle.stageNumber,win?4:stage);
      }
      console.log('PASS',width,height,'first clear, two boss defeats, tier rewards and campaign return');
    }
    await page.setViewportSize({width:390,height:844});
    for(const [stage,stars,won,mode,progress=stage] of [
      [1,0,false,'campaign'],[2,0,false,'campaign'],[3,1,true,'campaign'],
      [3,0,true,'campaign',4],[4,0,true,'campaign'],[5,3,false,'campaign'],[1,0,false,'bounty']
    ]){
      await load(progress,stars);await start(stage,mode,{tier:0});await settle(won);await noBridge();
    }
    for(const mode of ['arena','practice','boss_raid','campaign']){
      await load(3,0,'resources');await start(3,mode);await settle(false);
      assert.equal(await page.locator('.rival-links [data-action=rival-bounty]:not(.primary)').count(),1);
      assert.equal(await page.locator('.rival-links button.primary').count(),2);
    }
    await load(5,0,'shards');await start(5);await settle(false);
    await action('forge-result').tap();
    assert.equal(await page.locator('.rival-links [data-action=rival-bounty].primary').count(),1);
    await load(3);await start(3);await settle(true);
    await action('again').tap();assert.equal((await api()).battle.stageNumber,4);
    assert.deepEqual(errors,[]);
    console.log('PASS',evidence.length,'offline screenshots at 150%, exclusions, promotion and optional continuation');
  } finally {
    fs.writeFileSync(path.join(out,'views.json'),JSON.stringify({dpr:1.5,errors,evidence,focusGaps},null,2));
    await browser.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1});
