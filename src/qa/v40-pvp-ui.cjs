// Cross-browser queue handoff, result prompts and first visible frame.
// Live runs require a private probe namespace negotiated at the socket handshake.
'use strict';
const assert=require('node:assert/strict');
const {setTimeout:sleep}=require('node:timers/promises');
const {chromium}=require('playwright');
const {withServer,client,phase,until,visibleControls,openLobby,hubGeometry,inspectDuel,
  deploy,emote,finishMatch,copyLink,replay,sizes,report,write,live,out}=require('./v39-pvp-ui.cjs');

const deck={
  alliance:[204,206,203,244,144,247,201,240],
  horde:[103,104,114,136,145,122,101,150]
};
const allCards=[...deck.alliance,...deck.horde].sort((a,b)=>a-b);
const veteran=faction=>({
  factionChosen:true,faction,firstStep:'done',levelScale:15,muted:true,talentPoints:0,
  deployTaught:true,rapidSeen:true,arrowTaught:true,
  [faction]:{stage:4,wins:3,deck:deck[faction]}
});

function track(c,home) {
  c.beacons=[];
  c.portraits=new Map();
  c.requests=[];
  c.sent=[];
  c.page.on('websocket',socket=>{
    socket.on('framesent',({payload})=>{
      try{c.sent.push(JSON.parse(String(payload)).type)}catch{}
    });
  });
  const beacon=new URL('pvp',home).href;
  c.page.on('request',req=>{
    const u=new URL(req.url());
    if(u.href===beacon)c.requests.push(Date.now());
    if(/\/assets\/ui\/(?:retina|portraits)\/\d+(?:-card)?\.webp$/.test(u.pathname)){
      const history=c.portraits.get(u.pathname)||[];
      history.push(u.search);
      c.portraits.set(u.pathname,history);
    }
  });
  c.page.on('response',async response=>{
    if(response.url()!==beacon)return;
    try{
      assert.equal(response.status(),200,'beacon status');
      assert.match(response.headers()['content-type'],/^application\/json/i);
      assert.match(response.headers()['cache-control'],/no-store/i);
      const body=await response.body();
      assert(body.length<120,'oversized beacon');
      const value=JSON.parse(body);
      assert.deepEqual(Object.keys(value).sort(),['online','playing','waiting']);
      assert(Object.values(value).every(n=>Number.isInteger(n)&&n>=0));
      c.beacons.push(value);
    }catch(e){report.errors.push(c.id+' beacon: '+e.message)}
  });
}

const action=(c,name,value)=>c.page.locator('[data-action="'+name+'"]'+(value?'[data-value="'+value+'"]':'')+':visible').first();

// Compare visible hit rectangles, excluding occluded pages beneath a modal and
// clipping parents. Scrolling to look for a banner would hide a layout failure.
async function clearance(c,loc,scope='body'){
  await loc.waitFor({state:'visible'});
  const result=await loc.evaluate((el,scope)=>{
    const rect=node=>node.getBoundingClientRect();
    const t=rect(el),at=(n,x,y)=>n.contains(document.elementFromPoint(x,y));
    const hit=n=>{
      const b=rect(n);
      return b.width>0&&b.height>0&&at(n,b.x+b.width/2,b.y+b.height/2);
    };
    const hits=[...el.querySelectorAll('button')];
    let gap=Infinity,nearest;
    function clipped(node){
      const r=rect(node),box={left:r.left,right:r.right,top:r.top,bottom:r.bottom};
      for(let p=node.parentElement;p;p=p.parentElement){
        const rule=getComputedStyle(p), b=rect(p);
        if(rule.overflowX!=='visible'){
          box.left=Math.max(box.left,b.left);box.right=Math.min(box.right,b.right);
        }
        if(rule.overflowY!=='visible'){
          box.top=Math.max(box.top,b.top);box.bottom=Math.min(box.bottom,b.bottom);
        }
      }
      return box;
    }
    for(const other of document.querySelector(scope).querySelectorAll('button,input,select,a[href],summary,[role=button]')){
      if(other.contains(el)||el.contains(other)||getComputedStyle(other).visibility!=='visible')continue;
      const b=clipped(other);
      if(b.right<=b.left||b.bottom<=b.top||!at(other,(b.left+b.right)/2,(b.top+b.bottom)/2))continue;
      const d=Math.hypot(Math.max(0,t.left-b.right,b.left-t.right),Math.max(0,t.top-b.bottom,b.top-t.bottom));
      if(d<gap){gap=d;nearest=other.dataset.action||other.dataset.pvp||other.tagName}
    }
    return {gap,nearest,inside:t.left>=-.1&&t.top>=-.1&&t.right<=innerWidth+.1&&t.bottom<=innerHeight+.1,
      hit:hits.length?hits.every(hit):hit(el),textFits:el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1};
  },scope);
  assert(result.inside&&result.hit&&result.textFits&&Number.isFinite(result.gap)&&result.gap>=7.95,
    c.id+' layout '+String(loc)+' '+JSON.stringify(result));
  return +result.gap.toFixed(2);
}

async function beginWarm(c){
  await c.page.evaluate(()=>{
    performance.setResourceTimingBufferSize(2000);
    window.__pvpWarmAt=performance.now();
  });
}

async function monitorFrame(c,humansOnly=false){
  await c.page.evaluate(humansOnly=>{
    const log=window.__firstHand={};
    const observer=new MutationObserver(()=>{
      const icons=[...document.querySelectorAll('.net-hand .hs-portrait-well .portrait,.net-hand .upcoming .portrait')];
      // Pre-mounted hands during the countdown are still hidden. Measure the first visible frame.
      if(icons.length!==5||getComputedStyle(icons[0]).visibility!=='visible')return;
      const {assets,phase,tick,bot,room}=window.__AZEROTH_DEBUG__.pvp();
      if(humansOnly&&bot)return;
      observer.disconnect();
      const sources=icons.map(icon=>{
        const id=+(icon.closest('[data-id]')?.dataset.id||0);
        const pseudo=icon.classList.contains('painted')?'::before':'::after';
        const image=getComputedStyle(icon,pseudo).backgroundImage;
        const url=image.match(/url\(["']?([^'")]+)/)?.[1];
        return {id,file:url?new URL(url,document.baseURI).pathname.split('/').pop():null,
          visible:icon.getBoundingClientRect().width>0&&icon.getBoundingClientRect().height>0,
          expected:!!url&&assets?.urls.some(u=>new URL(u,document.baseURI).href===new URL(url,document.baseURI).href)};
      });
      Object.assign(log,{phase,tick,room,ids:assets?.ids.slice(),sources,ready:assets?.ready===true,motion:assets?.motion,images:assets?.images});
    });
    observer.observe(document.body,{subtree:true,childList:true});
  },humansOnly);
}

async function handGap(c){
  const rects=await c.page.locator('.net-hand :is(button.hs-card,.upcoming,[data-pvp=arrow])')
    .evaluateAll(nodes=>nodes.map(node=>{
      const r=node.getBoundingClientRect();
      return {left:r.left,right:r.right,inside:r.width>0&&r.height>0&&r.top>=0&&r.left>=0&&
        r.bottom<=innerHeight+.1&&r.right<=innerWidth+.1};
    }));
  assert.equal(rects.length,6,'expected four hand cards, next card and arrow');
  assert(rects.every(r=>r.inside),c.id+' hand outside viewport');
  const gap=Math.min(...rects.slice(1).map((r,i)=>r.left-rects[i].right));
  assert(gap>=7.95,c.id+' hand clearance '+gap+' '+JSON.stringify(rects));
  return +gap.toFixed(2);
}

async function firstFrame(c,expected=allCards){
  const data=await c.page.evaluate(()=>window.__firstHand);
  assert(data?.ready&&data.phase==='battle'&&data.tick<=60&&data.sources.length===5&&
    data.sources.every(v=>v.id&&v.visible&&v.file&&v.expected),c.id+' first hand '+JSON.stringify(data));
  const assets=(await c.state()).assets;
  assert.deepEqual([...new Set(assets.ids)].sort((a,b)=>a-b),expected,'both decks');
  assert.equal(assets.cards,16);
  assert(assets.motion>=16&&assets.images>=16);
  // The room-to-hand transition is the invariant. Lobby splash and solo
  // training assets can predate this visit, so record their requests separately.
  const transfers=await c.page.evaluate(()=>performance.getEntriesByType('resource')
    .filter(entry=>entry.startTime>=window.__pvpWarmAt&&entry.transferSize>0)
    .map(entry=>new URL(entry.name).pathname));
  const resources=new Map();
  let total=0;
  for(const url of assets.urls){
    const u=new URL(url,c.page.url());
    if(!u.pathname.includes('/ui/retina/'))continue;
    const queries=c.portraits.get(u.pathname);
    const count=transfers.filter(file=>file===u.pathname).length;
    const name=u.pathname.split('/').pop();
    assert.deepEqual([...new Set(queries)],[u.search],c.id+' duplicated version or absent avatar '+name);
    assert(count<=1,c.id+' '+name+' transferred '+count+' times from room to hand');
    total+=count;
    resources.set(u.pathname,u.search);
  }
  assert.equal(resources.size,16,'retina preloads');
  return {...data,uniqueRetina:resources.size,transfers:total,duplicates:0,handGap:await handGap(c)};
}

async function minimize(c){
  await c.press('minimize');
  await until(async()=>{const s=await c.state();return s?.background&&s.phase==='queue'&&s.connected},'background waiting');
  await c.page.locator('dialog.pvp').waitFor({state:'hidden'});
  await visibleControls(c,['expand','cancel']);
  const pill=c.page.locator('.net-bg-queue');
  assert.match(await pill.innerText(),/\d+:\d\d/);
  assert.equal(c.stats.opened-c.stats.closed,1);
  assert.equal(c.page.url().includes('probe='),false);
  return pill;
}

async function browse(c,view){
  const pill=await minimize(c);
  view.pillGap=await clearance(c,pill);
  assert.equal(await c.page.locator('.net-demand:visible').count(),0,'self beacon');
  await c.shot('03-background');
  if(!live){
    await c.press('expand');
    await visibleControls(c,['minimize']);
    await minimize(c);
    for(const tab of ['deck','talents','honorShop','records','battle']){
      const el=c.page.locator((tab==='records'?'header':'nav')+' [data-action=tab][data-value="'+tab+'"]');
      await c.touch(el);
      await c.page.locator('.content.'+tab).waitFor();
      await visibleControls(c,['expand','cancel']);
      assert((await c.state()).background);
    }
  }
  await c.touch(c.page.locator('.hub [data-action=art-open]').first());
  await c.touch(action(c,'art-motion','live2d'));
  const canvas=c.page.locator('.masterwork.painted-ready .epoch-canvas');
  await canvas.waitFor({state:'visible'});
  const gl=await canvas.evaluateHandle(el=>el.getContext('webgl2'));
  assert(await gl.evaluate(ctx=>ctx&&!ctx.isContextLost()));
  view.galleryGap=await clearance(c,pill,'.masterwork');
  await c.shot('04-queued-gallery');
  return gl;
}


async function verifyBeacon(b,view){
  const badge=b.page.locator('.net-demand[data-pvp=open]');
  await badge.waitFor();
  await until(()=>b.beacons.some(n=>n.waiting===1&&n.playing===0),'one genuine waiting seat');
  assert.match(await badge.innerText(),/1\s*(?:位|人).*求战/);
  await hubGeometry(b,view);
  assert(await badge.evaluate(el=>[el,...el.children].every(n=>n.scrollWidth<=n.clientWidth+1||!n.clientWidth)),
    'badge text overflow');
  await b.shot('05-challenge');
}

async function solo(c,stage,duration=300) {
  assert(!live);
  await c.page.evaluate(stage=>window.__AZEROTH_DEBUG__.startBattle({mode:'campaign',stage,ai:false,seed:9}),stage);
  await c.page.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle?.phase==='combat');
  const count=c.requests.length;
  await sleep(duration);
  assert.equal(c.requests.length,count,'beacon polled during campaign');
  await c.page.evaluate(()=>window.__AZEROTH_DEBUG__.forceSettleBattle(true));
  await c.page.locator('.outcome').waitFor();
}

async function resultPrompt(c,view,index){
  if(index===0){
    await solo(c,1,500);
    await sleep(350);
    assert.equal(await c.page.locator('[data-pvp=match-now]:visible').count(),0,'beacon in tutorial');
    const before=c.beacons.length;
    await c.touch(action(c,'home'));
    await c.page.locator('.net-demand[data-pvp=open]').waitFor();
    await until(()=>c.beacons.length>before,'complete returning hub beacon before next campaign');
  }
  await solo(c,2);
  const join=c.control('match-now');
  await join.waitFor();
  assert.match(await join.innerText(),/1.*求战|1.*应战/);
  await sleep(200);
  view.resultGap=await clearance(c,join,'.outcome');
  for(const name of ['home','again']){
    const reachable=await action(c,name).evaluate(el=>{
      const r=el.getBoundingClientRect();
      return r.bottom<=innerHeight+.5&&r.top>=0&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    });
    assert(reachable,'settlement action unavailable: '+name);
  }
  await c.shot('06-settlement');
  if(index%2)return 'match-now';
  await c.touch(action(c,'home'));
  await c.page.locator('.net-demand[data-pvp=open]').waitFor();
  return 'open';
}

async function cancelForSolo(c,view,index) {
  assert(!live);
  await c.enter();
  await c.page.locator('.hub').waitFor();
  await until(()=>c.beacons.length>0,'idle beacon');
  if(!index){
    await until(()=>c.requests.length>=2,'ten-second refresh',14000);
    const interval=c.requests[1]-c.requests[0];
    assert(interval>=9400&&interval<13000,'beacon interval '+interval);
    view.pollMs=interval;
  }
  await openLobby(c);
  await c.press('match');
  await phase(c,'queue');
  await minimize(c);
  await c.touch(action(c,'launch','campaign'));
  await c.page.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle?.phase==='combat');
  assert.equal(c.stats.closed,0);
  assert.equal((await c.state()).background,true);
  await c.press('cancel');
  await until(()=>c.stats.opened===c.stats.closed,'explicit in-game flag withdrawal');
  assert(await c.page.evaluate(()=>window.__AZEROTH_DEBUG__.getState().battle?.phase==='combat'));
  assert(c.sent.includes('cancel'),'missing queue withdrawal');
  assert.equal(await c.page.locator('.net-bg-queue:visible,dialog.pvp:visible').count(),0);
  const count=c.requests.length;
  if(!index)await sleep(10400);
  assert.equal(c.requests.length,count,'polling during single-player battle');
  await c.page.evaluate(()=>window.__AZEROTH_DEBUG__.forceSettleBattle(true));
  await c.page.locator('.outcome').waitFor();
  await until(()=>c.requests.length>count&&c.beacons.at(-1)?.waiting===0,'post-cancel beacon');
  await c.shot('27-cancelled-solo');
  view.cancelled={sockets:c.stats.opened,closed:c.stats.closed,requestsInCombat:0};
}

async function run(browsers,home,size,index){
  const view={size,shots:[],clients:{}};
  report.cases.push(view);
  const clients=[];
  async function add(which,id,profile){
    const c=await client(browsers[which],home,view,id,profile);
    track(c,home);
    clients.push(c);
    return c;
  }
  try{
    const a=await add(0,'host',veteran('alliance'));
    await a.enter();
    await a.page.locator('.hub').waitFor();
    await until(()=>a.beacons.length>0,'first beacon');
    assert.equal(a.beacons.at(-1).waiting,0,'not a fresh queue');
    await beginWarm(a);
    await openLobby(a);
    await until(async()=>{const s=await a.state();return s?.assets?.ready&&s.assets.cards===8},'own deck warm',30000);
    await a.shot('01-lobby');
    await a.press('match');
    await phase(a,'queue');
    await visibleControls(a,['minimize','cancel']);
    await a.shot('02-search');
    const gl=await browse(a,view);
    const b=await add(1,'guest',veteran('horde'));
    await b.enter();
    await verifyBeacon(b,view);
    const accept=live?'open':await resultPrompt(b,view,index);
    view.acceptedFrom=accept;
    await Promise.all([monitorFrame(a),monitorFrame(b)]);
    assert.equal(a.stats.opened,1,'background queue reconnected');
    assert.equal(a.sent.filter(k=>k==='match').length,1,'seat changed');
    let delayed=false;
    if(!live && index===0){
      // A cold opponent atlas can outlast the entire legacy three-second countdown.
      await a.page.route('**/assets/motion/**/136.bin',async route=>{
        delayed=true;await sleep(4200);await route.fallback();
      });
    }
    await beginWarm(b);
    await b.press(accept);
    const [x,y]=await Promise.all([phase(a,'countdown'),phase(b,'countdown')]);
    assert.equal(x.room,y.room);
    assert.deepEqual([x.side,y.side],[0,1]);
    assert(!x.background);
    assert.equal(await a.page.locator('.masterwork,.net-bg-queue:visible').count(),0);
    view.released=await gl.evaluate(ctx=>ctx.isContextLost());
    await gl.dispose();
    assert(view.released,'gallery did not dispose its WebGL context on match');
    await a.shot('07-wakeup');
    if(!live && index===0){
      await sleep(3200);
      assert(delayed,'cold opponent flow must use the delayed URL');
      for(const peer of [a,b]){
        const s=await peer.state();
        assert.equal(s.phase,'countdown');assert.equal(s.tick,0);
      }
      view.delayedMs=4200;
    }
    const [aa,bb]=await Promise.all([phase(a,'battle'),phase(b,'battle')]);
    const counts=[a.requests.length,b.requests.length];
    assert.equal(a.stats.opened,1);
    view.first=await Promise.all([firstFrame(a),firstFrame(b)]);
    for(const peer of [a,b])assert.equal(peer.sent.filter(k=>k==='loaded').length,1,'missing or duplicate client readiness');
    if(live)await Promise.all([a.shot('11-initial-a'),b.shot('11-initial-b')]);
    const [left,right]=await Promise.all([deploy(a,0),deploy(b,1)]);
    view.deployTick=[left.tick,right.tick];
    await until(async()=>{
      const state=await a.state();
      return state.tick>=50 && new Set(state.sim.units.map(v=>v.side)).size===2;
    },'first visible troops');
    view.firstTroops=(await a.state()).tick;
    await Promise.all([a.shot('12-side-0'),b.shot('13-side-1')]);
    view.hands=await Promise.all([inspectDuel(a,'alliance','horde'),inspectDuel(b,'horde','alliance')]);
    view.handGaps=await Promise.all([handGap(a),handGap(b)]);
    await emote(a,b,view);
    assert(aa.hash!=null&&bb.hash!=null);
    assert(a.syncs.size>0&&b.syncs.size>0);
    const result=await finishMatch(a,b,view);
    assert.deepEqual([a.requests.length,b.requests.length],counts,'beacon polled during active PvP');
    assert.equal(a.stats.opened,1);
    assert.equal(b.stats.opened,1);
    const replayLink=await copyLink(a,home,'replay-copy','replay',result.replay);
    const reader=await add(1,'replay',false);
    await replay(reader,replayLink,result,view);
    view.beacons={host:a.beacons,guest:b.beacons};
    for(const c of clients){
      assert(c.stats.opened>0&&c.stats.packets>0);
      if(live)assert.equal(c.stats.tls,'TLS 1.3');
      await c.finish();
    }
    if(!live){
      const soloPlayer=await add(0,'solo',veteran('alliance'));
      await cancelForSolo(soloPlayer,view,index);
      await soloPlayer.finish();
    }
    assert.deepEqual(report.errors,[]);
    view.pass=true;
    console.log('PASS',size.join('x'),view.shots.length,'screens, first troops',view.firstTroops,'common syncs',view.commonSyncs,'replay',result.tick);
  }catch(e){
    for(const c of clients)if(!c.page.isClosed()){
      await c.shot('failure-'+c.id).catch(()=>{});
      const s=await c.state().catch(()=>null);
      console.error(c.id,s?.phase,s?.tick,c.stats,report.errors);
    }
    throw e;
  }finally{
    await Promise.allSettled(clients.map(c=>c.page.context().close()));
    write();
  }
}

module.exports={track,action,clearance,beginWarm,monitorFrame,handGap,firstFrame,verifyBeacon,veteran};
if(require.main===module)withServer(async home=>{
  const browsers=[];
  try{
    for(let i=0;i<2;i++)browsers.push(await chromium.launch({
      headless:true,executablePath:process.env.CHROME_PATH,
      args:['--use-gl=angle','--disable-background-networking','--disable-background-timer-throttling',
        '--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']
    }));
    const selected=live?[[390,844]]:sizes;
    for(const [index,size] of selected.entries())await run(browsers,home,size,index);
    assert.equal(report.cases.length,selected.length);
    assert(report.cases.every(v=>v.pass&&v.replayVerified));
    console.log('PASS',report.transport,selected.length,'viewports',out);
  }finally{
    await Promise.allSettled(browsers.map(browser=>browser.close()));
    write();
  }
}).catch(e=>{console.error(e);process.exitCode=1});
