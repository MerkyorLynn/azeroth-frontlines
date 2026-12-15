// Local candidate only. Freeze the simulation between real pointer inputs so
// all six viewports capture the same balance, without reaching a live host.
const {probePage,fixtureOrigin,fixtureURL,mountCandidate} = require('./probe.cjs');
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const out = process.env.AF_RESERVE_OUT || fs.mkdtempSync(path.join(require('node:os').tmpdir(),'af-reserve-'));
const sizes = [[390,844],[360,640],[430,932],[844,390],[1280,800],[1440,900]];
const results = [];
fs.mkdirSync(out,{recursive:true});

async function verify(browser,width,height,side) {
  const touch = Math.min(width,height) <= 430;
  const page = await probePage(browser,{offline:true,viewport:{width,height},deviceScaleFactor:2,
    hasTouch:touch,isMobile:touch,reducedMotion:'reduce'});
  page.setDefaultTimeout(12000);
  const isolated = await mountCandidate(page);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) errors.push(r.url()); });
  await page.route(/\/assets\/index-[^/]+\.js$/, route => {
    const u = new URL(route.request().url());
    assert.equal(u.origin,fixtureOrigin);
    const file = path.join('dist','assets',path.basename(u.pathname));
    const body = fs.readFileSync(file,'utf8').replace(/fireSkyArrow:\(\)=>([\w$]+)\?\.sim\.fireSkyArrow\(\)/,
      'inspect:fn=>fn($1),$&');
    assert(body.includes('inspect:fn=>fn('));
    return route.fulfill({contentType:'application/javascript',body});
  });
  await page.addInitScript(faction => {
    const deck = faction==='alliance' ? [204,206,203,244,144,247,201,240] : [103,104,114,136,144,122,101,150];
    localStorage.setItem('azeroth.frontlines.v4',JSON.stringify({
      factionChosen:true,faction,firstStep:'done',deployTaught:true,deployCount:2,arrowTaught:true,
      levelScale:15,muted:true,skyArrowCount:3,[faction]:{stage:4,deck}
    }));
  },side);
  await page.goto(fixtureURL);
  await page.locator('.hub').waitFor();
  await page.locator('#boot-splash').waitFor({state:'hidden'});
  await page.evaluate(()=>window.__AZEROTH_DEBUG__.startBattle({mode:'campaign',stage:4,seed:36,ai:false}));
  await page.waitForFunction(()=>window.__AZEROTH_DEBUG__.inspect(c=>{
    const m=c.graphics()?.motion;
    return c.sim.phase==='combat' && (!m || (m.loaded>0 && m.requested===m.loaded));
  }));
  const fund = energy => page.evaluate(n=>window.__AZEROTH_DEBUG__.inspect(c=>{
    cancelAnimationFrame(c.frame);
    c.sim.elixir[0]=n;
    c.hud();
    c.field.render(c.sim.elapsed,0);
  }),energy);
  await page.waitForFunction(()=>{
    const toast=document.querySelector('#message');
    return !toast || (!toast.classList.contains('show') && !toast.getAnimations().length);
  });
  const target = '.hand [data-action=card][data-value="3"]';
  const note = page.locator('.drop-note');
  const shot = async name => {
    const file = name+'-'+width+'x'+height+'.png';
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame);});
    const bytes=await page.screenshot({path:path.join(out,file),scale:'device',animations:'disabled'});
    assert.equal(bytes.readUInt32BE(16),2*width);
    assert.equal(bytes.readUInt32BE(20),2*height);
    return file;
  };
  await fund(2.499999);
  const card = page.locator(target);
  if (touch) await card.tap(); else await card.click();
  assert(await card.locator('.fee-clock:not(.reservable)').isVisible());
  assert.match(await note.innerText(),/^还差 .* 圣水 · 约 /);
  await fund(2.5);
  assert(await card.locator('.fee-clock.reservable').isVisible());
  await fund(3);
  assert.match(await note.innerText(),/^差 3\.0 费 · 点草地预约出兵（约 [\d.]+ 秒）$/);
  assert.match(await page.locator('#guide').innerText(),/点草地预约/);
  const selected=await shot('reserve');
  const ui = await page.evaluate(selector => {
    const rect = sel => document.querySelector(sel).getBoundingClientRect();
    const ring=rect(selector+' .fee-clock'), text=rect('.drop-note'), field=rect('#field');
    const distance = box => Math.hypot(Math.max(box.left-ring.x-ring.width/2,ring.x+ring.width/2-box.right,0),
      Math.max(box.top-ring.y-ring.height/2,ring.y+ring.height/2-box.bottom,0))-ring.width/2;
    const bars=[...document.querySelectorAll('.battle-hud > :is(button,.score,.map-label,#timer)')]
      .map(n=>n.getBoundingClientRect()).filter(r=>r.width).sort((a,b)=>a.left-b.left);
    return {
      noteInside:text.width>0 && text.left>=field.left-.1 && text.right<=field.right+.1 && text.bottom<=field.bottom+.1,
      hudGap:Math.min(...bars.slice(1).map((b,i)=>b.left-bars[i].right)),
      nameClearance:distance(rect(selector+' .hs-name')),costClearance:distance(rect(selector+' .cost')),
      guideOverflow:document.querySelector('#guide').scrollWidth-document.querySelector('#guide').clientWidth
    };
  },target);
  const field=await page.locator('#field').boundingBox();
  const pos=[field.x+field.width*.27,field.y+field.height*.69];
  if(touch)await page.touchscreen.tap(...pos);else await page.mouse.click(...pos);
  await page.locator('.order-seal > i').waitFor();
  assert(!await note.isVisible());
  await page.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(c=>{
    for(let i=0;i<90;i++)c.sim.tick(1/60);
    c.hud();c.field.render(c.sim.elapsed,0);
  }));
  const reserved=await shot('seal');
  const seal=await page.evaluate(()=>{
    const rect=sel=>document.querySelector(sel).getBoundingClientRect();
    const label=rect('.order-cancel'), ring=rect('.order-seal > i'), board=rect('#field');
    return {gap:Math.max(label.top-ring.bottom,ring.top-label.bottom),
      edge:Math.min(label.left-board.left,board.right-label.right,label.top-board.top,board.bottom-label.bottom),
      hit:document.elementFromPoint(label.x+label.width/2,label.y+label.height/2).closest('.order-cancel')!==null};
  });
  await isolated();
  const row={width,height,side,selected,reserved,ui,seal,errors};
  results.push(row);
  console.log(JSON.stringify(row));
  assert.deepEqual(errors,[]);
  assert(ui.noteInside && ui.hudGap>=7.95 && ui.guideOverflow<=1);
  assert(ui.nameClearance>=7.95 && ui.costClearance>=7.95);
  assert(seal.hit && seal.gap>=7.95 && seal.edge>=7.95);
  await page.close();
}
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,
    args:['--use-gl=angle','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    for(const [i,[w,h]] of sizes.entries())await verify(browser,w,h,i%2?'horde':'alliance');
    console.log('PASS reservation UI',results.length);
  } finally {
    fs.writeFileSync(path.join(out,'reservation.json'),JSON.stringify(results,null,2));
    await browser.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
