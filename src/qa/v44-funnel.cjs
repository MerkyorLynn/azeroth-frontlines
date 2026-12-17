// V44: actual cold documents + delayed loopback response, never a public queue.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {setTimeout:sleep,setImmediate:flush}=require('node:timers/promises');
const {chromium}=require('playwright');
const {client,withServer,live,out,report,until,phase}=require('./v39-pvp-ui.cjs');
const {track,veteran,clearance}=require('./v40-pvp-ui.cjs');
const {queued}=require('./v41-pvp-ui.cjs');
assert(!live,'The V44 settlement test only runs on the disposable local match server');
const folder=path.join(out,'v44');
const sizes=[[360,640],[390,844],[414,896],[568,320],[768,1024],[844,390],[1440,900]];
fs.mkdirSync(folder,{recursive:true});

// Exercise production code under a deterministic clock. Only the unit test
// simulates timeouts. The browser tests below use real timers and responses.
async function timing(){
  const {transformSync}=require('esbuild');
  const source=fs.readFileSync('src/ui/PvpBeacon.ts','utf8');
  const {code}=transformSync(source,{loader:'ts',format:'cjs'});
  const timers=new Map(),requests=[],fired=[];
  let seq=0,now=2499;
  const status={},target={dataset:{},classList:{toggle(){}},querySelector:()=>status,isConnected:true};
  const window={addEventListener(){},setTimeout(fn,ms){timers.set(++seq,{fn,ms});return seq}};
  const context={
    window,module:{exports:{}},clearTimeout:id=>timers.delete(id),AbortController,
    performance:{now:()=>now},document:{visibilityState:'visible'},navigator:{onLine:true},
    location:{protocol:'https:'},
    fetch:(url,opts)=>new Promise((resolve,reject)=>{
      requests.push({url,opts,resolve,reject});
      opts.signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});
    })
  };
  const Beacon=require('node:vm').runInNewContext(code+'\nmodule.exports.PvpBeacon',context);
  const fire=async ms=>{
    assert.equal(timers.size,1);
    const [[key,task]]=timers;
    assert.equal(task.ms,ms);
    timers.delete(key);
    now+=ms;
    fired.push(ms);
    task.fn();await flush();
  };
  const b=new Beacon(()=>target);
  b.refresh();b.refresh();
  assert.equal(requests.length,0);
  await fire(180);
  assert.equal(requests.length,1);
  assert.equal(requests[0].opts.priority,'high');
  await fire(6500);
  assert(requests[0].opts.signal.aborted);
  await fire(2200);
  await fire(6500);
  await fire(10000);
  requests.at(-1).resolve(Response.json({waiting:1,online:1,playing:0}));
  await flush();
  assert.match(status.textContent,/1 人求战秒开/);
  await fire(10000);
  await fire(4000);
  await fire(10000);
  requests.at(-1).resolve(new Response(null,{status:404}));
  await flush();
  b.refresh();
  assert.equal(timers.size,0,'unsupported server must stop polling');

  const c=new Beacon(()=>target);
  now=2500;
  c.refresh();
  assert.equal(requests.length,6,'no delay on a late first visit');
  c.stop();await flush();
  assert(requests.at(-1).opts.signal.aborted);
  assert.equal(timers.size,0,'no stale retry after closing the page');
  c.refresh();
  requests.at(-1).reject(new Error('network failure'));
  await flush();await fire(2200);
  c.stop();await flush();
  assert.equal(timers.size,0);
  return {bootMs:180,coldTimeoutMs:6500,fastRetryMs:2200,steadyMs:10000,
    provenTimeoutMs:4000,fired,teardownTimers:timers.size};
}

async function finish(c,stage,win) {
  await c.page.evaluate(stage=>window.__AZEROTH_DEBUG__.startBattle({
    mode:'campaign',stage,ai:false,seed:21,rapid:false
  }),stage);
  await c.page.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle?.phase==='combat');
  const r=await c.page.evaluate(win=>window.__AZEROTH_DEBUG__.forceSettleBattle(win),win);
  assert.equal(r.stageNumber,stage);
  assert.equal(r.victory,win);
  assert.equal(r.rapidOffer,undefined);
  assert.equal(await c.page.locator('.pace-invite,[data-action=try-rapid]').count(),0);
  await c.page.locator('.outcome').waitFor();
  if(stage<2 || (stage===2&&!win)){
    assert.equal(await c.page.locator('.outcome :is(.net-icebreaker,.net-answer)').count(),0);
    return;
  }
  await c.control('queue-next').waitFor();
  assert.match(await c.control('queue-next').innerText(),win?/边打下一关/:/边打本关/);
  assert.match(await c.control('friend-now').innerText(),/好友约战/);
  assert.equal(await c.control('match-now').count(),0);
}
async function bars(c,scroll){
  const m=await c.page.evaluate(async scroll=>{
    await document.fonts.ready;
    const el=s=>document.querySelector('.outcome '+s);
    const box=s=>el(s).getBoundingClientRect();
    const port=el('.outcome-scroll');
    if(scroll)port.scrollTop=port.scrollHeight;
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    const a=box('.actions'),r=box('.net-icebreaker'),s=box('.outcome-scroll');
    const left=box('[data-pvp=queue-next]'),right=box('[data-pvp=friend-now]');
    const gaps=[r.top-s.bottom,a.top-r.bottom,right.left-left.right];
    const hit=selector=>{
      const t=el(selector),p=t.getBoundingClientRect();
      const x=p.x+p.width/2,y=p.y+p.height/2;
      return p.width>0&&p.height>0 && p.top>=0&&p.left>=0&&p.right<=innerWidth+.1&&
        p.bottom<=innerHeight+.1&&t.contains(document.elementFromPoint(x,y));
    };
    const targets=['[data-pvp=queue-next]','[data-pvp=friend-now]','.actions [data-action=home]','.actions [data-action=again]'];
    const gap=Math.min(...gaps);
    return {gap,overlap:Math.max(0,-gap),gaps,hit:targets.every(hit),
      forge:hit('[data-action=forge-result]'),rapid:!!el('.pace-invite,[data-action=try-rapid]'),
      cta:el('.actions [data-action=again]').textContent.trim(),
      top:port.scrollTop,row:r.top,actions:a.top,max:port.scrollHeight-port.clientHeight};
  },scroll);
  assert(m.hit&&m.overlap===0&&m.gap>=7.99,JSON.stringify(m));
  assert.equal(m.rapid,false);
  assert.equal(m.cta,'下一关');
  if(!scroll)assert(m.forge&&m.top===0,JSON.stringify(m));
  else assert(Math.abs(m.max-m.top)<1.1,JSON.stringify(m));
  for(const name of ['queue-next','friend-now'])await clearance(c,c.control(name),'.outcome');
  return m;
}

async function view(browser,home,size,index) {
  const [width,height]=size;
  const deck=[245,240,226,244,246,201,203,206];
  const profile={...veteran('alliance'),rapidSeen:false,alliance:{
    stage:2,wins:1,starterBond:0,starterBondGranted:true,deck,
    cards:Object.fromEntries(deck.map(id=>[id,{owned:true,level:1,shards:45,mask:0}]))
  }};
  const c=await client(browser,home,{size,clients:{}},'host',profile);
  track(c,home);
  const {page}=c;
  try{
    const endpoint=new URL('pvp',home).href;
    const finished=[];
    let cancelled=0;
    page.on('requestfinished',r=>{if(r.url()===endpoint)finished.push(Date.now())});
    page.on('requestfailed',r=>{if(r.url()===endpoint)cancelled++});
    // Hold one real response beyond the old 4 s abort. Do not fake the counts.
    const holdMs=index===0?4300:0;
    if(holdMs)await page.route(endpoint,async route=>{
      await sleep(holdMs);
      await route.fallback();
    },{times:1});
    await c.enter();
    await until(()=>c.beacons.length&&finished.length,'initial counts');
    await page.locator('.hub [data-pvp=open] small').filter({hasText:/联机就绪|位统帅在线/}).waitFor();
    const beacon={requests:c.requests.length,cancelled,elapsedMs:finished[0]-c.requests[0],holdMs};
    assert.equal(beacon.requests,1);
    assert.equal(beacon.cancelled,0);
    assert.equal(c.beacons[0].waiting,0);
    assert(beacon.elapsedMs>=holdMs&&beacon.elapsedMs<6500,JSON.stringify(beacon));

    await finish(c,2,true);
    const initial=await bars(c,false);
    const shot=size.join('x')+'-stage2-victory.png';
    const png=await page.screenshot({path:path.join(folder,shot),animations:'disabled',timeout:30000});
    assert.equal(png.readUInt32BE(16),width*2);
    assert.equal(png.readUInt32BE(20),height*2);
    const scrolled=await bars(c,true);
    if(index===0){
      for(const [stage,win] of [[1,true],[1,false],[2,false],[3,false]])await finish(c,stage,win);
    }else if(index===1){
      await c.press('queue-next');
      await queued(c);
      assert.equal(await page.evaluate(()=>window.__AZEROTH_DEBUG__.getState().battle.stage),3);
      await c.press('cancel');
      await page.locator('.net-bg-queue').waitFor({state:'detached'});
    }else if(index===2){
      await c.press('friend-now');
      await phase(c,'room');
    }
    return {width,height,dpr:2,shot,...initial,scrollGap:scrolled.gap,beacon};
  }finally{await c.finish()}
}

withServer(async home=>{
  const schedule=await timing();
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,
    args:['--use-gl=angle','--disable-background-networking','--disable-background-timer-throttling',
      '--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']});
  const views=[];
  try {
    for(const [index,size] of sizes.entries()){
      const result=await view(browser,home,size,index);
      views.push(result);
      console.log(result.shot,'gap',result.gap,'cold ms',result.beacon.elapsedMs);
    }
    assert.deepEqual(report.errors,[]);
    const evidence={passed:true,views,screens:views.length,timing:schedule};
    fs.writeFileSync(path.join(folder,'funnel.json'),JSON.stringify(evidence,null,2));
    console.log('PASS V44 victory / cold beacon',views.length,'views',folder);
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
