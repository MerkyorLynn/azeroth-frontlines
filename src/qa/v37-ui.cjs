// Inspect the offline production build without modifying files in dist.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { probePage, fixtureOrigin, fixtureURL, mountCandidate } = require('./probe.cjs');

const dir = process.env.AF_QA_OUT || 'artifacts/qa';
fs.mkdirSync(dir, { recursive:true });

async function check(browser, width, height) {
  const mobile = width < 500;
  const page = await probePage(browser, { offline:true, viewport:{width,height}, deviceScaleFactor:1,
    hasTouch:mobile, isMobile:mobile, reducedMotion:'reduce' });
  const errors = [];
  page.on('pageerror', e=>errors.push(e.message));
  page.setDefaultTimeout(12000);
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
  await page.addInitScript(() => {
    const deck = [238,242,241,204,206,203,244,227];
    const cards = Object.fromEntries(deck.map((id,i)=>[id,{level:14+i%2,mask:4095,owned:true}]));
    localStorage.setItem('azeroth.frontlines.v4',JSON.stringify({
      factionChosen:true,faction:'alliance',firstStep:'done',introMatches:2,rapidSeen:true,muted:true,
      deployTaught:true,deployCount:2,arrowTaught:true,levelScale:15,skyArrowCount:3,
      alliance:{stage:11,command:262143,deck,cards}
    }));
  });
  const shot = async name => {
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(requestAnimationFrame); });
    const file = path.join(dir,'v37-'+name+'-'+width+'x'+height+'.png');
    const bytes = await page.screenshot({path:file, animations:'disabled'});
    assert.equal(bytes.readUInt32BE(16),width);
    assert.equal(bytes.readUInt32BE(20),height);
    console.log(file);
  };
  await page.goto(fixtureURL);
  await page.locator('#boot-splash').waitFor({state:'hidden'});
  await page.locator('nav [data-action=tab][data-value=talents]').click();
  await page.locator('[data-action=tree][data-value="0"]').click();
  const stats = await page.locator('.garrison').innerText();
  assert.match(stats,/14\.5/);
  assert.equal(await page.locator('.branches button.lit').count(),18);
  assert(await page.locator('.garrison, .branches button').evaluateAll(nodes=>
    nodes.every(n=>n.scrollWidth<=n.clientWidth+1 && n.getBoundingClientRect().right<=innerWidth+1)));
  await shot('command');
  const arrow = page.locator('#arrow');
  for (const emergency of [false,true]) {
    if (emergency) {
      await page.goto(fixtureURL);
      await page.locator('#boot-splash').waitFor({state:'hidden'});
    }
    await page.evaluate(()=>window.__AZEROTH_DEBUG__.startBattle({mode:'campaign',stage:11,seed:37,ai:false}));
    await page.waitForFunction(()=>window.__AZEROTH_DEBUG__.inspect(c=>{
      const m = c.graphics()?.motion;
      return c.sim.phase==='combat' && m && m.loaded>0 && m.loaded===m.requested;
    }));
    await page.waitForFunction(()=>!document.querySelector('#message.show'));
    const { towers, stock } = await page.evaluate(crisis=>window.__AZEROTH_DEBUG__.inspect(c=>{
      cancelAnimationFrame(c.frame);
      const s=c.sim;
      s.deploy(2,-4.2,9.3);
      s.deploy(0,-4.2,-9,1);
      s.tick(7.5-s.elapsed);
      if (crisis) s.damage(s.keeps[1],s.towers[0],s.towers[0].maxHp*.29);
      c.view.deal();
      c.hud();
      c.field.render(s.elapsed,0);
      return { towers:s.towers.slice(0,3).flatMap(t=>[t.maxHp,t.atk]),stock:s.store.data.skyArrowCount };
    }),emergency);
    for (const n of towers) assert(stats.includes(String(n)),stats);
    if (!emergency) {
      assert(await arrow.isDisabled());
      assert.equal(await arrow.innerText(),'穿云箭 · 21s');
      assert.equal(await page.locator('.arrow-lesson, .arrow-ready').count(),0);
      await shot('countdown');
      await page.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(c=>{
        const s=c.sim;
        s.tick(22-s.elapsed);
        s.deploy(0,4.2,5);
        s.deploy(1,4.2,-11,1);
        s.tick(28-s.elapsed);
        c.view.deal();
        c.hud();
        c.field.render(s.elapsed,0);
      }));
    }
    assert(await arrow.isEnabled());
    assert.equal(await arrow.innerText(), (emergency?'绝境穿云箭 · ×':'穿云箭 · 四金 ×')+stock);
    await shot(emergency?'emergency':'ready');
    if (mobile) await arrow.tap(); else await arrow.press('Enter');
    assert.equal(await arrow.innerText(),'本局已用');
    assert(await arrow.isDisabled());
    assert.equal(await page.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(c=>c.sim.store.data.skyArrowCount)),stock-1);
  }
  await isolated();
  assert.deepEqual(errors,[]);
  await page.close();
}
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--use-gl=angle']});
  try {
    await check(browser,390,844);
    await check(browser,1920,1080);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
