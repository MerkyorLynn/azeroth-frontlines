// Compatibility with pre-V29 reports. Always launch the candidate from disk.
const { probePage, fixtureOrigin, fixtureURL, mountCandidate } = require('./probe.cjs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

const sizes = [[390,844],[360,640],[320,568],[568,320],[1280,800]];
const key = 'azeroth.frontlines.v4';
const fixture = {
  mode: 'chess', date: '2026-12-14', matchId: 'chess-1734100000', stageNumber: 1,
  stageTitle: '皇家战棋 · 12 手', playerFaction: 'horde', victory: false,
  deck: [103,104,114,136,144,122,101,150], reason: '认输', durationSec: 44, crowns: [0,3],
  rewards: { arenaPoints: 55, talentPoints: 2, heroShards: 5, drops: { 104: 5 },
             trophyDelta: 0, doubled: false, welcomeBonus: 0 },
  damageStats: [], mvpKey: null, topTankKey: null,
};
const history = [
  fixture,
  { matchId:'legacy', playerFaction:'horde', mode:'chess' },
  { matchId:'archived', playerFaction:'horde', mode:'retired' },
  { ...fixture, matchId:'alliance', playerFaction:'alliance', stageTitle:'皇家战棋 · 6 手' },
];
const save = {
  levelScale:15, faction:'horde', factionChosen:true, firstStep:'done', muted:true,
  horde:{stage:5,wins:4,matches:7,deck:fixture.deck}, alliance:{stage:2,wins:1,matches:2},
  history, introMatches:2, deployTaught:true, arrowTaught:true,
};
const retired = '[data-value="chess"],[data-action=square],[data-action=promote],.tavern-game,.chess';
async function main() {
  const out = process.env.AF_HISTORY_OUT || await fs.mkdtemp(path.join(os.tmpdir(),'frontlines-history-'));
  await fs.mkdir(out, {recursive:true});
  const audit = { errors:[], boardRequests:[], views:[] };
  const browser = await chromium.launch({
    headless:true, executablePath:process.env.CHROME_PATH,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--use-gl=angle'],
  });
  try {
    for (const [width,height] of sizes) {
      const page = await probePage(browser, {
        viewport:{width,height}, deviceScaleFactor:1.5, hasTouch:true, offline:true, reducedMotion:'reduce',
      });
      const verifyIsolation = await mountCandidate(page);
      page.setDefaultTimeout(12000);
      page.on('pageerror', e => audit.errors.push(e.message));
      page.on('console', m => { if (m.type()==='error') audit.errors.push(m.text()); });
      page.on('request', r => { if (r.url().includes('chessboard.jpg')) audit.boardRequests.push(r.url()); });
      await page.addInitScript(({origin,key,save}) => {
        if (location.origin===origin && !localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify(save));
      }, {origin:fixtureOrigin,key,save});
      const ready = async () => {
        await page.locator('.hub').waitFor();
        await page.locator('#boot-splash').waitFor({state:'detached'});
        assert.equal(await page.locator(retired).count(),0);
        assert.deepEqual(await page.evaluate(()=>window.__AZEROTH_DEBUG__.getHistory()), history);
      };
      const snap = async name => {
        await page.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame);});
        const shot = await page.screenshot({path:path.join(out,name+'-'+width+'x'+height+'.png'),scale:'device'});
        assert.equal(shot.readUInt32BE(16),width*1.5);
        assert.equal(shot.readUInt32BE(20),height*1.5);
      };
      await page.goto(fixtureURL);
      await ready();
      const ladder = page.locator('.arena-column .modes .ranked');
      await ladder.scrollIntoViewIfNeeded();
      assert.match(await ladder.innerText(),/天梯竞技.*杯/);
      assert.match(await ladder.locator('small').innerText(),/再赢 \d+ 杯进入|已到达最高赛区/);
      assert.equal(await page.locator('.arena-column .ladder,.arena-column .thumbs').count(),0);
      await snap('hub-end');
      const tab = async id => {
        await page.locator((id==='records'?'header':'nav')+' [data-action=tab][data-value="'+id+'"]').tap();
        await page.locator('.content.'+id).waitFor();
        assert.equal(await page.locator('.home > :is(header,nav) [aria-current=page]').getAttribute('data-value'),id);
        assert.equal(await page.locator(retired).count(),0);
      };
      const tabs = ['records','deck','talents','honorShop','battle'];
      for (const id of tabs) {
        await tab(id);
        if (id!=='records') continue;
        const rows = await page.locator('.record').allInnerTexts();
        assert.equal(rows.length,3);
        assert.match(rows[0],/皇家战棋 · 12 手/);
        assert.match(rows[0],/竞技点 \+55/);
        assert.match(rows[1],/皇家战棋/);
        assert.match(rows[2],/历史对局/);
        assert.doesNotMatch(rows.join(' '),/undefined|NaN|null/);
        await snap('records');
      }
      await page.evaluate(()=>window.__AZEROTH_DEBUG__.startBattle({mode:'chess'}));
      await ready();
      await page.locator('header [data-action=switch]').tap();
      await tab('records');
      assert.equal(await page.locator('.record').count(),1);
      assert.match(await page.locator('.record').innerText(),/皇家战棋 · 6 手/);
      assert.deepEqual(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).history,key),history);
      await page.goto(fixtureURL+'?autostart=1&mode=chess');
      await ready();
      await verifyIsolation();
      await page.context().close();
      audit.views.push({width,height,tabs});
    }
    assert.deepEqual(audit.boardRequests,[]);
    assert.deepEqual(audit.errors,[]);
    console.log('PASS old records, both factions, four main tabs, header records and five viewports, retired entry and board requests absent',out);
  } finally {
    await fs.writeFile(path.join(out,'history.json'),JSON.stringify(audit,null,2));
    await browser.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
