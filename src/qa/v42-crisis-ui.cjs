'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const {client, withServer, live, out, report, phase} = require('./v39-pvp-ui.cjs');
const {veteran} = require('./v40-pvp-ui.cjs');
assert(!live,'Crisis fixtures require a disposable local server');
const folder=path.join(out,'v42');
fs.mkdirSync(folder,{recursive:true});
const sizes=[[360,640],[390,844],[414,896],[568,320],[768,1024],[844,390],[1440,900]];
const crisis='.arrow-lesson.arrow-rescue.arrow-crisis';
const views=[];
async function battle(c){
  await c.page.evaluate(()=>window.__AZEROTH_DEBUG__.startBattle({stage:9,rapid:true,mode:'campaign',seed:18,ai:false}));
  await combat(c);
}
async function combat(c){
  await c.page.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle?.phase==='combat');
  await c.page.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(ctrl=>{
    cancelAnimationFrame(ctrl.frame);
    if(!ctrl.sim.rapid || ctrl.sim.stage!==9)throw Error('expected rapid campaign 9');
  }));
  await c.page.waitForFunction(()=>!document.querySelector('#message.show'));
}
async function warning(c,flag,shot){
  const {page}=c;
  const initial=await page.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(ctrl=>{
    const s=ctrl.sim, tower=s.towers[0], stock=s.store.data.skyArrowCount;
    s.elixir[0]=.25;
    s.spawn(0,245,-4.1,2.5); s.spawn(0,240,-4,4.8);
    s.spawn(1,102,-4,1.9); s.spawn(1,114,4.2,6.4); s.spawn(1,108,4,4);
    s.elapsed=13.99; tower.hp=.67*tower.maxHp; ctrl.hud(true);
    if(document.querySelector('.arrow-rescue'))throw Error('premature rescue');
    s.elapsed=14;tower.hp=.68*tower.maxHp;ctrl.hud(true);ctrl.hud(true);
    if(document.querySelector('.arrow-rescue'))throw Error('pressure alone is not a tower crisis');
    tower.hp=.67*tower.maxHp;ctrl.hud();ctrl.field.render(14,0);
    return {stock,energy:s.energy};
  }));
  assert(initial.stock>0);
  const button=page.locator(crisis);
  await button.waitFor();
  assert.equal(await button.textContent(),'🏹 塔防告急！点此释放【穿云箭】0 费四金救场 ›');
  assert.equal(await page.locator('#arrow.crisis-pulse:enabled').count(),1);
  assert.equal(await page.locator('.net-pill.in-field').count(),Number(flag));
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  const geo=await button.evaluate((el,flag)=>{
    const box=n=>n.getBoundingClientRect(), a=box(el);
    const targets=['.hand','#arrow','#field',...(flag?['.net-pill.in-field']:[])];
    const rects=targets.map(sel=>box(document.querySelector(sel)));
    const hit=n=>{const b=box(n);return n.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))};
    const overlap=Math.max(...rects.map(b=>Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*
      Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top))));
    return {overlap,overflow:Math.max(0,el.scrollWidth-el.clientWidth,el.scrollHeight-el.clientHeight,
      -a.top,-a.left,a.right-innerWidth,a.bottom-innerHeight),box:a.toJSON(),clickable:hit(el)&&hit(document.querySelector('#arrow'))&&
      (!flag || hit(document.querySelector('.net-pill.in-field button[data-pvp=cancel]'))),dpr:devicePixelRatio};
  },flag);
  await shot(flag?'flag':'solo');
  assert(geo.dpr===2&&geo.clickable&&!geo.overflow&&!geo.overlap,JSON.stringify(geo));
  await c.touch(button);
  const state=await page.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(ctrl=>{
    ctrl.hud(); const s=ctrl.sim;
    return [s.usedSkyArrowThisMatch,s.store.data.skyArrowCount,s.energy,
      new Set(s.units.filter(u=>!u.side && u.arrowGuard).map(u=>u.unit.id)).size,
      s.fireSkyArrow(),!!document.querySelector('.arrow-rescue,#arrow.crisis-pulse')];
  }));
  assert.deepEqual(state,[true,initial.stock-1,initial.energy,4,false,false]);
  return {...geo,stock:initial.stock,after:state};
}
async function loss(c,shot){
  const {page}=c;
  await page.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(ctrl=>{
    const s=ctrl.sim;
    s.store.data.talentPoints=20;
    for(const id of s.deck)s.store.army.cards[id].shards=100;
    s.store.save();
    s.elapsed=85;s.crowns[1]=2;s.crowns[0]=1;
  }));
  const receipt=await page.evaluate(()=>window.__AZEROTH_DEBUG__.forceSettleBattle(false));
  assert.equal(receipt.usedSkyArrow,false);
  await c.control('queue-next').waitFor();
  await page.locator('.arrow-supply').waitFor();
  const geo=await page.evaluate(()=>{
    const get=s=>{const n=document.querySelector(s);if(!n)throw Error('missing '+s);return n};
    const messages=get('.arrow-supply'), scroll=get('.outcome-scroll'),fixed=get('.outcome>.actions'), row=get('.net-icebreaker');
    const button=['rival-talents','forge-result','rival-bounty','rival-deck'].map(a=>get('.rival-links [data-action='+a+']'));
    const list=[messages,...button,get('.outcome-scroll > details:first-of-type > summary'),...row.querySelectorAll('button'),...fixed.querySelectorAll('button')];
    const box=n=>n.getBoundingClientRect(), top=box(fixed).top, b=box(scroll);
    let overlap=Math.max(0,b.bottom-box(row).top,box(row).bottom-top);
    let overflow=Math.max(0,scroll.scrollWidth-scroll.clientWidth,box(fixed).bottom-innerHeight);
    for(const n of list){
      if(scroll.contains(n))scroll.scrollTop+=box(n).top-b.top-(b.height-box(n).height)/2;
      const r=box(n), y=r.y+r.height/2;
      if(!r.width||!r.height||!n.contains(document.elementFromPoint(r.x+r.width/2,y)))throw Error('unreachable '+n.textContent);
      overflow=Math.max(overflow,-r.left,r.right-innerWidth,n.scrollWidth-n.clientWidth,n.scrollHeight-n.clientHeight,
        scroll.contains(n)?Math.max(b.top-r.top,r.bottom-b.bottom):Math.max(-r.top,r.bottom-innerHeight));
      for(const m of list)if(m!==n){
        const t=box(m);
        if(scroll.contains(m)===scroll.contains(n))
          overlap=Math.max(overlap,Math.min(r.bottom,t.bottom)-Math.max(r.top,t.top)>0 ? Math.min(r.right,t.right)-Math.max(r.left,t.left):0);
      }
    }
    scroll.scrollTop=scroll.scrollHeight;
    if(box(fixed).top!==top)throw Error('actions moved');
    const advice=get('.rival-advice');
    const space=b.height-(box(button.at(-1)).bottom-box(messages).top);
    scroll.scrollTop+=Math.max(box(advice).top-b.top-3,box(messages).top-b.top-Math.max(2,space-6));
    const details=box(get('.outcome-scroll > details:first-of-type > summary'));
    if(details.bottom-box(messages).top+4 <= b.height)scroll.scrollTop+=Math.max(0,details.bottom-b.bottom+2);
    if(box(messages).top<b.top || box(button.at(-1)).bottom>b.bottom)throw Error('defeat remedies clipped');
    return {overlap,overflow,copy:messages.textContent,buttons:list.length,scroll:scroll.scrollHeight-b.height};
  });
  await shot('loss');
  assert.match(geo.copy,/存有 \d+ 支穿云箭 · 危急时局内 0 费召四金救场/);
  assert(!geo.overlap&&!geo.overflow&&geo.buttons>=10,JSON.stringify(geo));
  return geo;
}
withServer(async home=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,
    args:['--use-gl=angle','--disable-background-networking','--disable-background-timer-throttling']});
  try{
    for(const size of sizes){
      const [width,height]=size;
      const profile={...veteran('alliance'),skyArrowCount:8,
        alliance:{stage:9,wins:8,deck:[245,240,226,244,246,201,203,206]}};
      const c=await client(browser,home,{size,clients:{}},'host',profile);
      await c.page.route(/\/assets\/index-[^/]+\.js$/, route => {
        const u = new URL(route.request().url());
        assert.equal(u.origin,home.origin);
        const file = path.join('dist','assets',path.basename(u.pathname));
        const body = fs.readFileSync(file,'utf8').replace(/fireSkyArrow:\(\)=>([\w$]+)\?\.sim\.fireSkyArrow\(\)/,
          'inspect:fn=>fn($1),$&');
        assert(body.includes('inspect:fn=>fn('));
        return route.fulfill({contentType:'application/javascript',body});
      });
      const shot=async label=>{
        const png=await c.page.screenshot({path:path.join(folder,size.join('x')+'-'+label+'.png'),animations:'disabled'});
        assert.equal(png.readUInt32BE(16),width*2);
        assert.equal(png.readUInt32BE(20),height*2);
      };
      try{
        await c.enter();
        await c.page.locator('.hub').waitFor();
        await battle(c);
        const solo=await warning(c,false,shot);
        const used=await c.page.evaluate(()=>window.__AZEROTH_DEBUG__.forceSettleBattle(false));
        assert.equal(used.usedSkyArrow,true);
        await c.page.locator('.outcome').waitFor();
        assert.equal(await c.page.locator('.arrow-supply').count(),0);
        await c.page.reload();
        await c.page.locator('.hub').waitFor();
        await battle(c);
        const defeat=await loss(c,shot);
        await c.press('queue-next');
        await phase(c,'queue');
        await combat(c);
        await c.page.locator('.net-pill.in-field').waitFor();
        const state=await c.state();
        assert(state.connected&&state.background);
        const flag=await warning(c,true,shot);
        await c.press('cancel');
        await c.page.locator('.net-pill').waitFor({state:'detached'});
        views.push({width,height,dpr:2,solo,flag,loss:defeat});
        console.log('PASS',size.join('x'),'solo, loss, queue, four guards, no overlap');
      } finally {await c.finish()}
    }
    assert.deepEqual(report.errors,[]);
    fs.writeFileSync(path.join(folder,'geometry.json'),JSON.stringify({passed:true,views,screens:views.length*3},null,2));
  } finally {await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
