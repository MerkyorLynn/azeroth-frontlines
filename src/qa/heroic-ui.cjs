// Run from the candidate root. No listener, fixture analytics, or network origin.
const { probePage, fixtureOrigin } = require('./probe.cjs');
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');

const dist = path.resolve(process.env.AF_HEROIC_DIST || 'dist');
const out = process.env.AF_HEROIC_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'frontlines-heroic-'));
const base = fixtureOrigin + '/azeroth-frontlines/';
const sizes = [[1360,860],[320,568],[390,844],[568,320],[844,390]];
const evidence = [];
fs.mkdirSync(out, { recursive: true });
console.log('Heroic QA', out);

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
      const faction = location.search.includes('horde') ? 'horde' : 'alliance';
      const deck = faction==='horde' ? [103,104,114,136,144,122,101,150] : [204,206,203,244,144,247,201,240];
      localStorage.setItem('azeroth.frontlines.v4', JSON.stringify({
        levelScale:15, faction, factionChosen:true, firstStep:'paused', deployCount:0, deployTaught:false,
        muted:true, skyArrowCount:3, talentPoints:6,
        [faction]:{stage:1,deck,cards:{[deck[3]]:{level:1,shards:150,owned:true}}},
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
    const card = slot => page.locator('.hand [data-action=card][data-value="'+slot+'"]');
    const load = async f=>{
      await page.goto(base+'?case='+f);
      await page.locator('.hub').waitFor();
      await page.locator('#boot-splash').waitFor({state:'detached'});
      assert.equal(await page.evaluate(()=>localStorage.getItem('af.stats.choice')),'off');
    };
    for (const [width,height] of sizes) {
      await page.setViewportSize({width,height});
      const f=width===320||width===844?'horde':'alliance', red=f==='horde'?136:244;
      await load(f);
      const banner=action('bounties');
      assert.match(await banner.innerText(),/红卡碎片 \+35.*上阵碎片 \+65.*天赋 \+12/);
      assert.match(await page.locator('.march-cta').innerText(),/立即出征/);
      assert.equal(await page.locator('.rival-modes [data-value=chess]').count(),0);
      await shot('hub','.march-cta,.bounty-open,.bounty-pay b,.bounty-pay span');
      await page.locator('.tavern-game').scrollIntoViewIfNeeded();
      await shot('tavern','.tavern-game');
      await page.locator('.page').evaluate(el=>el.scrollTop=0);
      await banner.tap();
      await shot('bounty-modal','.bounty-fight,button.bounty-row:not(:disabled)');
      await page.locator('.bounty-fight').tap();
      assert.equal((await api()).battle.mode,'bounty');
      await load(f);
      await start();
      for(const slot of [0,1]){
        await card(slot).tap();
        const target=page.locator('.deploy-target:visible');
        await target.waitFor();
        const box=await target.boundingBox();
        await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
        await page.waitForFunction(n=>JSON.parse(localStorage.getItem('azeroth.frontlines.v4')).deployCount===n,slot+1);
      }
      const g=(await api()).battle;
      assert(g.energy>=6 && g.hand.includes(red));
      const hot=page.locator('.hand .horn-ready');
      await hot.waitFor();
      await shot('horn-step3','.horn-call,.hand .horn-ready',false);
      assert.equal(+await hot.getAttribute('data-value'),g.hand.indexOf(red));
      assert(await page.evaluate(slot=>window.__AZEROTH_DEBUG__.deploy(slot,-4.2,5),g.hand.indexOf(red)));
      assert.equal(await hot.count(),0);
      assert(!(await api()).battle.hand.includes(red));
      await shot('commander-deployed','#energy,.hand .upcoming',false);
      await card(0).tap(); await card(0).tap();
      const rescue=page.locator('.arrow-rescue');
      await rescue.waitFor();
      assert.equal(await page.locator('.fee-note:visible').count(),0);
      assert(await page.locator('.fee-clock').isVisible());
      await shot('arrow-rescue','.arrow-rescue,#arrow');
      const stock=(await api()).daily.skyArrowCount;
      await rescue.tap();
      assert.equal((await api()).daily.skyArrowCount,stock-1);
      assert.equal(await rescue.count(),0);
      await settle(false);
      await page.locator('.rival-advice').waitFor();
      assert.equal(await page.locator('.rival-links button').count(),3);
      await shot('stage1-loss','.rival-links button');
      await action('forge-result').tap();
      await page.locator('.promotion-done').waitFor();
      const talent=page.locator('.outcome [data-action=guide-talents],.outcome [data-action=rival-talents]');
      assert.equal(await talent.count(),1);
      await talent.tap();
      assert.equal((await api()).tab,'talents');
      await start(1,'campaign',{rapid:true});
      await settle(false);
      await action('rival-deck').tap();
      assert.equal((await api()).tab,'deck');
      console.log('PASS',width,height,f,g.energy);
    }
    await page.setViewportSize({width:390,height:844});
    await load('alliance');
    for (const [mode,opts] of [['practice',{}],['practice',{sigils:true,banners:true}],['boss_raid',{}],['arena',{}],['bounty',{}],['campaign',{stage:2}]]) {
      await start(1,mode,opts);await settle(false);
      assert.equal(await page.locator('.rival-advice').count(),1);
      await action('home').tap();
    }
    await load('horde');
    for(const [tier,amount] of [35,30,20,0].entries()){
      const launch=action('bounties');
      assert((await launch.innerText()).includes(amount?'红卡碎片 +'+amount+' ·':'今日三阶悬赏已全通'));
      await launch.tap();
      const play=page.locator('.bounty-fight');
      assert.equal(+await play.getAttribute('data-value'),Math.min(tier,2));
      await play.tap();
      const report=await settle(true);
      assert.equal(report.bounty.stars,Math.min(tier+1,3));
      assert.equal(!!report.bounty.reward,tier<3);
      await action('home').tap();
    }
    // Only this offline, stats-disabled copy may set deterministic river and
    // clock boundaries. All screenshots above used the untouched bundle.
    let inspect=false;
    await page.route(/\/assets\/index-[^/]+\.js$/,route=>{
      const u=new URL(route.request().url());
      assert.equal(u.origin,fixtureOrigin);
      const file=path.join(dist,'assets',path.basename(u.pathname));
      const body=fs.readFileSync(file,'utf8').replace(/fireSkyArrow:\(\)=>([\w$]+)\?\.sim\.fireSkyArrow\(\)/,
        'inspect:fn=>fn($1),$&');
      inspect=body.includes('inspect:fn=>fn(');
      return route.fulfill({contentType:'application/javascript',body});
    });
    await load('alliance');
    assert(inspect);
    await require('./arrow-crisis.cjs')({page,start,settle,action,shot});
    await start(2,'campaign',{ai:false});
    const boundary=await page.evaluate(()=>{
      const api=window.__AZEROTH_DEBUG__;
      return api.inspect(c=>{
        const s=c.sim;
        s.store.data.skyArrowCount=2;
        s.elixir[0]=1;
        const tip=()=>!!document.querySelector('.arrow-rescue');
        const attempt=t=>{s.elapsed=t;c.action('card',3);return tip()};
        return [attempt(1),attempt(16.1),attempt(31.1)];
      });
    });
    assert.deepEqual(boundary,[false,false,true]);
    await page.locator('.arrow-rescue').waitFor({state:'detached',timeout:10500});
    await settle(false);
    await action('home').tap();
    for(const [stage,stock] of [[2,1],[1,0],[3,1]]) {
      await start(stage,'campaign',{ai:false});
      const result=await page.evaluate(stock=>window.__AZEROTH_DEBUG__.inspect(c=>{
        const s=c.sim;
        s.store.data.skyArrowCount=stock;
        s.elixir[1]=10;
        if(!s.deploy(0,4.2,-2.3,1))throw Error('fixture deployment');
        const enemy=s.units.find(a=>a.side===1);
        enemy.stealth=0;
        function check(z,fee){
          enemy.z=z; s.elixir[0]=fee; c.hud();
          return !!document.querySelector('.arrow-rescue');
        }
        return [check(1.59,2),check(1.61,4),check(1.61,3.99)];
      }),stock);
      assert.deepEqual(result,[false,false,stage===2&&stock>0]);
      await page.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(c=>c.settle(false,'平局')));
      assert.equal(await page.locator('.rival-advice').count(),0);
      await action('home').tap();
    }
    await startChess();
    async function startChess(){
      await page.locator('.tavern-game').tap();
      await page.locator('.chess').waitFor();
      await settle(false);
      assert.equal(await page.locator('.rival-advice,.rival-forge').count(),0);
    }
    console.log('PASS rescue 15s/8s, river and energy boundaries, empty stock, draws, chess');
    assert.deepEqual(errors,[]);
    console.log('PASS',evidence.length,'DPR 1.5, three recovery routes, all tiers, replay');
  } finally {
    fs.writeFileSync(path.join(out,'heroic-ui.json'),JSON.stringify({errors,evidence},null,2));
    await browser.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
