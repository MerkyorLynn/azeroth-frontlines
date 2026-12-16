// The MVP must come from actual damage. Only the end of the test battle is forced.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { probePage, mountCandidate, fixtureURL } = require('./probe.cjs');
const out = process.env.AF_RESULT_OUT || fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'frontlines-result-'));
fs.mkdirSync(out, { recursive: true });
const findings = [];
const errors = [];

async function inspect(browser, hero, faction, stage, canInspect, reduced) {
  const page = await probePage(browser, {
    offline:true, hasTouch:true, viewport:{ width:390, height:844 }, deviceScaleFactor:1.5,
    reducedMotion:reduced ? 'reduce' : 'no-preference',
  });
  page.setDefaultTimeout(17000);
  const verify = await mountCandidate(page);
  const artwork = new Set();
  page.on('response', res => {
    const u = new URL(res.url());
    if (res.ok() && u.pathname.endsWith('/' + hero + '.webp')) artwork.add(u.pathname + u.search);
  });
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(({ hero, faction, stage }) => {
    const deck = faction === 'horde' ? [hero,104,114,144,122,101,150,106] : [hero,206,203,144,247,201,240,204];
    const cards = Object.fromEntries(deck.map(id => [id, { level:10, mask:0, shards:0, owned:true }]));
    localStorage.setItem('azeroth.frontlines.v4', JSON.stringify({
      faction, factionChosen:true, firstStep:'done', muted:true, levelScale:15, deployTaught:true,
      rapidSeen:true, arrowTaught:true, introMatches:3,
      [faction]: { stage,wins:stage-1,command:0,deck,cards },
    }));
  }, { hero,faction,stage });
  const button = action => page.locator('.modal [data-action="'+action+'"]').first();
  const snapshot = () => page.evaluate(() => {
    const api = window.__AZEROTH_DEBUG__, state = api.getState();
    return [api.getHistory(), state.deck, state.stage, state.arenaPoints, state.talentPoints, state.heroShards,
      state.battle.result, JSON.parse(localStorage.getItem('azeroth.frontlines.v4')).matchVariant];
  });
  try {
    await page.goto(fixtureURL);
    await page.locator('.hub').waitFor();
    await page.locator('#boot-splash').waitFor({ state:'detached' });
    await page.evaluate(stage => window.__AZEROTH_DEBUG__.startBattle({
      mode:'campaign',stage,seed:1,ai:false,rapid:true,
    }), stage);
    await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().battle?.phase === 'combat');
    assert(await page.evaluate(hero => {
      const api = window.__AZEROTH_DEBUG__;
      return api.getState().battle.hand[0] === hero && api.deploy(0,-4.2,3.12);
    }, hero));
    await page.waitForFunction(() => window.__AZEROTH_DEBUG__.getState().battle.elapsed >= 11);
    const result = await page.evaluate(() => window.__AZEROTH_DEBUG__.forceSettleBattle(true));
    const mvp = result.damageStats.find(row => row.key === result.mvpKey);
    assert(mvp && mvp.unitId === hero && mvp.damageDealt > 0, JSON.stringify(result.damageStats));
    const card = page.locator('.result-mvp');
    assert((await card.innerText()).includes(mvp.name));
    assert((await card.innerText()).includes('伤害 ' + mvp.damageDealt));
    assert.equal(await button('result-art').count(), Number(canInspect));
    const before = await snapshot();
    await button('result-scout').tap();
    await page.locator('#result-scout').waitFor();
    if (stage===4) {
      assert.equal(await button('result-bonds').count(),1);
      await button('result-bonds').tap();
      assert(await page.evaluate(() => document.activeElement.closest('.bond-guide')?.dataset.stage === '5'));
    } else if (stage===2) {
      assert.match(await page.locator('#result-scout').innerText(),/第 5 关预告/);
      assert.equal(await button('result-bonds').count(),1);
      await button('result-bonds').tap();
      assert(await page.evaluate(()=>{
        const t=document.activeElement;
        return t.closest('.starter-guide')?.dataset.stage==='3' &&
          t.matches('summary,.restore-core') && t.getBoundingClientRect().height>0;
      }));
    }
    if (hero===136) {
      for (const [width,height] of [[320,568],[360,640],[390,844],[568,320],[1280,800],[1920,1080]]) {
        await page.setViewportSize({width,height});
        await card.evaluate(el => el.scrollIntoView({block:'start'}));
        await page.evaluate(async () => {await document.fonts.ready; await new Promise(requestAnimationFrame);});
        const geometry = await card.evaluate(el => {
          const pane = el.closest('.outcome-scroll');
          const buttons = Array.from(document.querySelectorAll('.outcome .actions button, .result-mvp button, .result-scout'));
          const hit = buttons.every(b => {
            const r = b.getBoundingClientRect();
            return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
          });
          const rect = el.querySelector('button').getBoundingClientRect();
          const gap = document.querySelector('.result-scout').getBoundingClientRect().top - rect.bottom;
          return { hit, gap, overflow:Math.max(el.scrollWidth-el.clientWidth,pane.scrollWidth-pane.clientWidth) };
        });
        assert(geometry.hit && geometry.gap >= 8 && geometry.overflow <= 1, JSON.stringify({width,height,geometry}));
        findings.push({width,height,...geometry});
        await page.screenshot({path:path.join(out,'mvp-'+width+'x'+height+'.png')});
      }
      await page.setViewportSize({width:390,height:844});
    }
    if (canInspect) {
      await page.evaluate(() => {document.querySelector('.outcome details').open = true;});
      for (const keyboard of [true,false]) {
        await button('result-art').evaluate(el => el.scrollIntoView({block:'center'}));
        // Touch automation may scroll during tap. Compare against the actual click, not an earlier frame.
        await button('result-art').evaluate(button => {
          button.addEventListener('click', () => {
            window.scrollAtOpen = button.closest('.outcome-scroll').scrollTop;
          }, {capture:true,once:true});
        });
        await button('result-art').tap();
        await page.locator('.masterwork[data-portrait="'+hero+'"] .art-window img').waitFor({state:'attached'});
        if (reduced) await page.locator('[data-action=art-motion][data-value=live2d]').tap();
        await page.locator('.masterwork.painted-ready .epoch-canvas').waitFor();
        assert.equal(await page.locator('[data-action=showcase]:visible,[data-action=epoch]:visible').count(),0);
        if (hero === 227 || hero === 235) {
          for (const dir of ['retina','portraits']) {
            const prefix = '/assets/ui/' + dir + '/' + hero + '.webp';
            assert.deepEqual([...artwork].filter(u => u.startsWith(prefix)), [prefix + '?v=37']);
          }
        }
        if (keyboard) {
          await button('art-immerse').tap();
          await page.keyboard.press('Escape');
          assert.equal(await page.locator('.masterwork.immersive').count(),0);
          await page.keyboard.press('Escape');
        } else await page.locator('.art-options [data-action=close]').tap();
        await button('result-art').waitFor();
        assert(await button('result-art').evaluate(el => document.activeElement === el));
        assert(await page.locator('.outcome details').first().evaluate(el => el.open));
        assert.equal(await button('result-scout').getAttribute('aria-expanded'),'true');
        assert.equal(await page.locator('.masterwork,.epoch-canvas').count(),0);
        assert(await page.locator('.outcome-scroll').evaluate(el => Math.abs(el.scrollTop - window.scrollAtOpen) <= 2));
      }
    }
    await page.keyboard.press('Escape');
    assert.equal(await button('result-scout').getAttribute('aria-expanded'),'false');
    assert(await button('result-scout').evaluate(el=>el === document.activeElement));
    assert.deepEqual(await snapshot(),before);
    await button('again').tap();
    await page.waitForFunction(s => window.__AZEROTH_DEBUG__.getState().battle?.stage === s,stage+1);
    assert.equal((await page.evaluate(() => window.__AZEROTH_DEBUG__.getHistory())).length,before[0].length);
    assert.equal(await page.evaluate(() => localStorage.getItem('af.stats.choice')),'off');
    console.log('PASS MVP',hero,stage,canInspect,mvp.damageDealt);
  } finally { await verify(); await page.close(); }
}
(async () => {
  console.log('Result QA',out);
  const browser=await chromium.launch({
    headless:true,executablePath:process.env.CHROME_PATH,
    args:['--use-gl=angle','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'],
  });
  try {
    await inspect(browser,136,'horde',4,true,false);
    await inspect(browser,227,'alliance',2,true,false);
    await inspect(browser,235,'alliance',2,true,true);
    await inspect(browser,245,'alliance',2,true,true);
    await inspect(browser,103,'horde',2,false,false);
    assert.deepEqual(errors,[]);
  } finally {
    fs.writeFileSync(path.join(out,'result-bridge.json'),JSON.stringify({findings,errors},null,2));
    await browser.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
