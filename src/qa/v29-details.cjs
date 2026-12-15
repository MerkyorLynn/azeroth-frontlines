const { chromium } = require('playwright');
const { probePage, mountCandidate, fixtureURL } = require('./probe.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const output = process.env.AF_DETAILS_OUT || fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'v29-details-'));
const sizes = [[390,844],[360,640],[320,568],[568,320],[1280,800]];
const bondIds = new Set([245,240,226,238,242,227,236,243,237,229,235,234,233,134,135,143,125,133,142,139,127,140,126,138,148,128]);
(async () => {
  const browser = await chromium.launch({ headless:true, executablePath:process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args:['--use-gl=angle'] });
  const results = [];
  try {
    fs.mkdirSync(output,{recursive:true});
    for (const [width,height] of sizes) {
      const page = await probePage(browser, {viewport:{width,height}, deviceScaleFactor:1.5, hasTouch:true, reducedMotion:'reduce'});
      const isolated = await mountCandidate(page);
      const art = [], errors = [];
      page.on('request', r => {
        const url = new URL(r.url());
        const full = url.pathname.match(/ui\/portraits\/(\d+)\.webp$/);
        if (/chessboard/.test(url.pathname)) errors.push(url.pathname);
        if (full && bondIds.has(+full[1])) art.push(+full[1]);
      });
      page.on('pageerror', e => errors.push(e.message));
      page.on('response', r => { if (r.status() >= 400) errors.push(r.url()); });
      page.setDefaultTimeout(12000);
      const shot = tag => page.screenshot({path:path.join(output,tag+'-'+width+'x'+height+'.png'), animations:'disabled'});
      const click = (key,val) => page.locator('[data-action="'+key+'"]'+(val?'[data-value="'+val+'"]':'')).first().click();
      await page.goto(fixtureURL+'?hall=1');
      await click('choose-faction','alliance');
      await click('skip-guide');
      await click('tab','deck');
      await page.waitForSelector('html.has-frames');
      await click('detail',242);
      const opener = page.locator('.bond-detail [data-action="art-open"]');
      await opener.scrollIntoViewIfNeeded();
      await page.waitForFunction(()=>[...document.querySelectorAll('.bond-partner img')].every(i=>i.complete&&i.naturalWidth===384));
      const geometry = await page.locator('.bond-detail').evaluate(box=>{
        const refs=[...box.querySelectorAll('button')];
        const rects=refs.map(b=>b.getBoundingClientRect());
        return {overflow:box.scrollWidth-box.clientWidth, gap:Math.min(...rects.flatMap((a,i)=>rects.slice(i+1).map(b=>Math.max(a.left-b.right,b.left-a.right,a.top-b.bottom,b.top-a.bottom)))),
          reachable: rects.every((r,i)=>refs[i].contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))};
      });
      assert(geometry.overflow<=1 && geometry.gap>=7.95 && geometry.reachable,JSON.stringify({width,geometry}));
      assert.deepEqual(art,[]);
      await shot('detail');
      await opener.click();
      await page.waitForSelector('.art-window > img[data-source*="/242.webp"]');
      const demo = page.locator('.art-options .play-hero');
      await demo.hover();
      await page.waitForFunction(() => {
        const rgb = getComputedStyle(document.querySelector('.art-options .play-hero')).color.match(/\d+/g);
        return rgb.slice(0,3).every(n => +n < 100);
      });
      await shot('direct');
      assert.deepEqual(art,[242]);
      await click('showcase',242);
      await page.waitForSelector('.practice-card .show-field canvas');
      await click('close');
      await page.waitForSelector('.art-window > img[data-source*="/242.webp"]');
      await click('close');
      await page.waitForSelector('[data-guide="242"]');
      await click('close');
      await click('tab','battle');
      await click('launch','campaign');
      await page.waitForSelector('#field canvas');
      await page.waitForTimeout(900);
      assert(art.every(id=>id===242));
      assert.deepEqual(errors,[]);
      await isolated();
      results.push({width,height,geometry,art,errors});
      await page.close();
    }
    fs.writeFileSync(path.join(output,'details.json'),JSON.stringify(results,null,2));
    console.log('PASS V29 five viewports, isolated requests, gallery/stage/return',results);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
