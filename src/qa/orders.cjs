const {probePage,mountCandidate,fixtureURL}=require('./probe.cjs');
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path');
const out=process.env.AF_QA_OUT?path.join(process.env.AF_QA_OUT,'orders'):fs.mkdtempSync(path.join(require('os').tmpdir(),'af-order-'));
fs.mkdirSync(out,{recursive:true});
const cases=[[320,568],[568,320],[390,844],[360,640],[1280,800],[1920,1080]];
const report={cases:[],errors:[]};
async function run(){
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--use-gl=angle','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
 try {
  for(const [width,height] of cases){
   const mobile=width<=568;
   const page=await probePage(browser,{offline:true,viewport:{width,height},deviceScaleFactor:1.5,hasTouch:mobile,reducedMotion:width===320?'reduce':'no-preference'});
   page.setDefaultTimeout(10000);
   const isolated=await mountCandidate(page);
   page.on('pageerror',e=>report.errors.push(e.message));
   await page.addInitScript(()=>localStorage.setItem('azeroth.frontlines.v4',JSON.stringify({
     factionChosen:true,faction:'alliance',firstStep:'paused',muted:true,levelScale:15,skyArrowCount:3,alliance:{stage:1,deck:[204,206,203,244,144,247,201,240]}
   })));
   await page.goto(fixtureURL);
   await page.locator('.hub').waitFor();
   await page.locator('#boot-splash').waitFor({state:'hidden'});
   const sim=()=>page.evaluate(()=>window.__AZEROTH_DEBUG__.getState().battle);
   const button=sel=>mobile?page.locator(sel).tap():page.locator(sel).click();
   const card=i=>'.hand [data-action="card"][data-value="'+i+'"]';
   const tapCard=i=>button(card(i));
   const state=()=>page.locator('.order-seal').isVisible();
   const shot=label=>page.screenshot({timeout:30000,path:path.join(out,label+'-'+width+'x'+height+'.png')});
   await page.evaluate(()=>window.__AZEROTH_DEBUG__.startBattle({mode:'campaign',stage:1,ai:false,rapid:false}));
   await page.locator('#field canvas').waitFor();
   const f=await page.locator('#field').boundingBox();
   const land=(u,v)=>mobile?page.touchscreen.tap(f.x+f.width*u,f.y+f.height*v):page.mouse.click(f.x+f.width*u,f.y+f.height*v);
   assert.equal((await sim()).hand[3],244);
   assert.equal(await page.locator('.battle-hud button[data-action="exit"]').count(),1);
   assert.equal(await page.locator('.battle-hud button:not([data-action="exit"],.storm-toggle)').count(),0);
   await tapCard(0);await land(.3,.72);
   await page.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle.hand[0]===144);
   // First miss: a six-cost card is immediately reservable after the opener.
   await tapCard(3);
   assert(!await state());
   assert(await page.locator('.fee-clock.reservable').isVisible());
   assert.match(await page.locator('.drop-note').textContent(),/点草地预约出兵/);
   assert.match(await page.locator('#guide').textContent(),/点草地预约/);
   // A second miss triggers the existing first-battle rescue. Do not stack prompts.
   await tapCard(0);
   assert((await sim()).energy<3.5);
   assert(await page.locator('.fee-clock:not(.reservable)').isVisible());
   assert(await page.locator('.arrow-rescue').isVisible());
   assert(!await page.locator('.drop-note').isVisible());
   await land(.72,.79);assert(!await state(),'far deficit');
   await tapCard(3);
   assert(await page.locator('.fee-clock.reservable').isVisible());
   await land(.34,.28);assert(!await state(),'enemy zone');
   if(!mobile){
     const rect=await page.locator(card(3)).boundingBox();
     await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);
     await page.mouse.down(); await page.mouse.move(f.x+f.width*.25,f.y+f.height*.72,{steps:6});await page.mouse.up();
   }else await land(.25,.72);
   assert(await state(),'reserve');
   await land(.8,.79);
   const ring=page.locator('.order-seal > i');
   const mark=await ring.boundingBox();assert(mark.x+mark.width/2 > f.x+.68*f.width);
   assert.equal(await page.locator('.deploy-target:visible,.drop-path:visible').count(),0);
   assert.equal((await sim()).rapid,false);
   const boxes=await page.evaluate(()=>{
     const hud=document.querySelector('.battle-hud').getBoundingClientRect();
     const parts=Array.from(document.querySelectorAll('.battle-hud > :is(button,.score,.map-label,#timer)')).map(n=>n.getBoundingClientRect());
     const cancel=document.querySelector('.order-cancel').getBoundingClientRect();
     const board=document.querySelector('#field').getBoundingClientRect();
     return {width:hud.width,gap:Math.min(...parts.slice(1).map((b,i)=>b.left-parts[i].right)),
       inside:parts.every(b=>b.x>=hud.left && b.right<=hud.right && b.top>=hud.top && b.bottom<=hud.bottom),
       label:cancel.left>=board.left && cancel.right<=board.right && cancel.top>=board.top && cancel.bottom<=board.bottom,
       score:document.querySelector('#crowns').textContent};
   });
   await shot('reserved');
   assert(boxes.label&&boxes.inside&&boxes.gap>=7.95,JSON.stringify(boxes));
   if(mobile)await button('.order-cancel');else await page.keyboard.press('Escape');
   assert(!await state());assert.equal((await sim()).hand[3],244);
   await tapCard(3);await land(.16,.86);
   assert.equal((await sim()).usedSkyArrowThisMatch,false,'board tap must not fire the rescue');
   assert(await state());
   await tapCard(2);assert(!await state(),'replacement');
   await tapCard(3);await land(.25,.7);assert(await state());
   const t0=await page.evaluate(()=>[performance.now(),window.__AZEROTH_DEBUG__.getState().battle.elapsed]);
   await page.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle.hand[3]!==244);
   const t1=await page.evaluate(()=>[performance.now(),window.__AZEROTH_DEBUG__.getState().battle.elapsed]);
   const ratio=1000*(t1[1]-t0[1])/(t1[0]-t0[0]);
   assert(ratio>.89&&ratio<1.11,'real-time multiplier '+ratio);
   const done=await sim();assert(!await state());
   assert(done.energy<.35);assert.equal(done.units.filter(u=>u.id===244).length,1);
   assert.equal(await page.locator('[data-deploy-step]').count(),0);
   assert.deepEqual(done.hand.slice(0,3),[144,206,203]);
   await shot('deployed');
   assert.equal(await page.locator('.battle-hud button[data-action="exit"]').count(),1);
   assert.equal(await page.locator('.battle-hud button:not([data-action="exit"],.storm-toggle)').count(),0);
   await page.evaluate(()=>window.__AZEROTH_DEBUG__.forceSettleBattle(true));
   assert.equal(await page.locator('.order-seal').count(),0);
   await isolated();await page.close();
   report.cases.push({width,height,ratio,boxes});
   console.log('PASS',width,height,'elapsed ratio',ratio.toFixed(3),'gap',boxes.gap);
  }
  assert.deepEqual(report.errors,[]);
 }finally{fs.writeFileSync(path.join(out,'orders.json'),JSON.stringify(report,null,2));await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1});
