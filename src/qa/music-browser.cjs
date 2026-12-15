const { chromium } = require('playwright');
const { probePage, fixtureURL, mountCandidate } = require('./probe.cjs');
const { buildSync } = require('esbuild');
const assert = require('node:assert/strict');

async function run() {
  const src = buildSync({entryPoints:['src/audio/SymphonicAudioEngine.ts'],
    write:false,bundle:true,format:'iife',globalName:'Bgm'}).outputFiles[0].text;
  const browser=await chromium.launch({headless:true, executablePath:process.env.CHROME_PATH,
    args:['--autoplay-policy=no-user-gesture-required','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    const page=await probePage(browser,{offline:true});
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    const verify=await mountCandidate(page);
    await page.route(fixtureURL, r=>r.fulfill({contentType:'text/html',body:'<button>Play</button>'}));
    await page.goto(fixtureURL);
    await page.addScriptTag({content:src});
    await page.evaluate(()=>{ window.engine=new Bgm.SymphonicAudioEngine(false,4); });
    await page.locator('button').click();
    await page.waitForFunction(()=>engine.snapshot().playing);
    const check=async(rate,gain)=>{
      // Rate changes synchronously. A scheduled AudioParam write is
      // observable on the audio rendering thread's next quantum.
      assert.equal(await page.evaluate(()=>engine.snapshot().rate),rate);
      await page.waitForFunction(target=>Math.abs(engine.snapshot().gain-target)<.001,gain,{timeout:100});
      const s=await page.evaluate(()=>engine.snapshot());
      assert.equal(s.rate,rate);
      assert(Math.abs(s.gain-gain)<.001,JSON.stringify(s));
      assert(s.preservesPitch);
      console.log(s.track,s.rate,s.gain.toFixed(2),s.preservesPitch);
    };
    const phase=async(first,late,rate)=>{
      await page.evaluate(({first,late})=>engine.battleMusic(first,late),{first,late});
      await page.waitForFunction(n=>engine.snapshot().rate===n,rate);
      await check(rate,rate===1.2?.50:.46);
    };
    await check(1,.46);
    await phase(true,false,1.08);
    await page.evaluate(()=>{engine.duckBgm(.26,740);engine.playTrack(6);});
    await check(1,.46);
    await page.waitForFunction(()=>engine.snapshot().playing);
    await phase(false,true,1.15);
    await phase(true,true,1.2);
    await page.evaluate(()=>engine.settle(true));
    await check(1,.46);
    await page.evaluate(()=>engine.battleMusic(true,true));
    await page.waitForFunction(()=>engine.snapshot().rate>1);
    await page.evaluate(()=>engine.resetBattleMusic());
    await page.waitForTimeout(560);
    await check(1,.46);
    for(const id of [0,9,5]) {
      await page.evaluate(i=>engine.playTrack(i),id);
      await check(1,.46);
    }
    await verify();
    assert.deepEqual(errors,[]);
    console.log('PASS real media rate, gain, preserved pitch, source switch and teardown');
  } finally { await browser.close(); }
}
run().catch(e=>{ console.error(e);process.exitCode=1; });
