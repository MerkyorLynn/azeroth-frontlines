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
   // The same two-cost opener leaves exactly 3.5 on stage one, 3 on stage two.
   // Read each boundary in a single DOM task without altering clocks or elixir.
   const boundary=stage=>page.evaluate(({mobile,stage})=>{
     const debug=window.__AZEROTH_DEBUG__;
     debug.startBattle({mode:'campaign',stage,ai:false,rapid:false});
     const b=()=>debug.getState().battle;
     const visible=sel=>!!document.querySelector(sel)?.checkVisibility({visibilityProperty:true});
     function hit(sel,u=.5,v=.5){
       const el=document.querySelector(sel),r=el.getBoundingClientRect();
       const clientX=r.x+r.width*u,clientY=r.y+r.height*v;
       const target=document.elementFromPoint(clientX,clientY);
       if(!el.contains(target))throw Error('covered '+sel+' by '+target?.className);
       for(const type of ['pointerdown','pointerup'])target.dispatchEvent(new PointerEvent(type,{
         bubbles:true,isPrimary:true,pointerId:1,pointerType:mobile?'touch':'mouse',clientX,clientY
       }));
     }
     const select=i=>hit('.hand [data-action="card"][data-value="'+i+'"]');
     const hand=b().hand.slice();
     select(0);hit('#field',.3,.72);
     select(3);
     const six={clock:visible('.fee-clock.reservable'),order:visible('.order-seal'),
       note:document.querySelector('.drop-note')?.textContent,guide:document.querySelector('#guide')?.textContent};
     select(0);
     const seven={eligible:visible('.fee-clock.reservable'),clock:visible('.fee-clock:not(.reservable)'),rescue:visible('.arrow-rescue'),
       note:visible('.drop-note'),energy:b().energy,elapsed:b().elapsed};
     hit('#field',.72,.79);
     return {hand,drawn:b().hand[0],six,seven,far:visible('.order-seal')};
   },{mobile,stage});
   const opening=await boundary(1);
   assert.equal(opening.drawn,144);
   assert.equal(opening.seven.energy,3.5);
   assert(opening.seven.eligible && opening.far && opening.seven.rescue,JSON.stringify(opening));
   assert(opening.six.clock&&!opening.six.order,JSON.stringify(opening));
   assert.match(opening.six.note,/点草地预约出兵/);
   assert.match(opening.six.guide,/点草地预约/);
   await isolated();
   await page.reload();
   await page.locator('.hub').waitFor();
   await page.locator('#boot-splash').waitFor({state:'hidden'});
   const edge=await boundary(2);
   assert.equal(edge.seven.energy,3);
   assert.equal(edge.hand[3],244);
   assert.equal(edge.drawn,144);
   assert(edge.six.clock&&!edge.six.order,JSON.stringify(edge));
   assert.match(edge.six.note,/点草地预约出兵/);
   assert.match(edge.six.guide,/点草地预约/);
   assert(edge.seven.energy<3.5&&edge.seven.clock&&edge.seven.rescue&&!edge.seven.note,JSON.stringify(edge));
   assert(!edge.far,'far deficit');
   // Use native browser input and the real frame clock for the entire order lifecycle.
   await page.locator('#field canvas').waitFor();
   const f=await page.locator('#field').boundingBox();
   const land=(u,v)=>mobile?page.touchscreen.tap(f.x+f.width*u,f.y+f.height*v):page.mouse.click(f.x+f.width*u,f.y+f.height*v);
   assert.equal(await page.locator('.battle-hud button[data-action="exit"]').count(),1);
   assert.equal(await page.locator('.battle-hud button:not([data-action="exit"],.storm-toggle)').count(),0);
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
   report.cases.push({width,height,ratio,boxes,opening,edge});
   console.log('PASS',width,height,'elapsed ratio',ratio.toFixed(3),'gap',boxes.gap);
  }
  assert.deepEqual(report.errors,[]);
 }finally{fs.writeFileSync(path.join(out,'orders.json'),JSON.stringify(report,null,2));await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1});
