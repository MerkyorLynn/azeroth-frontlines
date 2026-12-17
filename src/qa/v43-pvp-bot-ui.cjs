'use strict';
// Local uses a disposable WebSocket and SQLite file. Public runs require the
// short-lived QA protocol in v39-pvp-ui, including the same isolated GET lane.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {setTimeout:sleep}=require('node:timers/promises');
const {chromium}=require('playwright');
const {withServer,phase,until,visibleControls,openLobby,inspectDuel,deploy,finishMatch,copyLink,replay,
  report,write,live,out}=require('./v39-pvp-ui.cjs');
const {beginWarm,monitorFrame,handGap,firstFrame,verifyBeacon}=require('./v40-pvp-ui.cjs');
const {create,life,idle,settle,queued,wake,inventory}=require('./v41-pvp-ui.cjs');
const scenes=[[360,640],[390,844],[414,896],[568,320],[768,1024],[844,390],[1440,900]];
const dir=path.join(out,'v43');
fs.mkdirSync(dir,{recursive:true});

function watch(c){
  const stream=c.events=[];
  c.page.on('websocket',ws=>ws.on('framereceived',({payload})=>{
    const e=JSON.parse(String(payload));
    if(['seat','preempt','go','end','state','queue','reject','gone'].includes(e.type)){
      stream.push({type:e.type,when:Date.now(),bot:e.bot,match:e.data?.match});
    }
  }));
}
async function layout(c,selector){
  const info=await c.page.evaluate(selector=>{
    const rects=Array.from(document.querySelectorAll(selector)).flatMap(el=>{
      const r=el.getBoundingClientRect();
      if(!r.width||!r.height||getComputedStyle(el).visibility==='hidden')return [];
      return [{x:r.x,y:r.y,r:r.right,b:r.bottom,text:el.textContent.slice(0,26),
        outside:r.x<-.5||r.y<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5}];
    });
    let overlap=0;
    rects.forEach((x,i)=>rects.slice(i+1).forEach(y=>{
      overlap+=Math.max(0,Math.min(x.r,y.r)-Math.max(x.x,y.x))*Math.max(0,Math.min(x.b,y.b)-Math.max(x.y,y.y));
    }));
    return {rects,overlap};
  },selector);
  assert(info.rects.length>=3&&!info.rects.some(x=>x.outside)&&!info.overlap,selector+' '+JSON.stringify(info));
  return info.overlap;
}
const panel='.net-panel>header,.net-panel>.net-search,.net-panel>button,.net-explain,.net-arrival,.net-count,.net-vs,.net-panel>.net-seeking,.net-result,.net-ledger';
async function banner(c,v){
  await c.page.locator('.net-duel .net-bubble.top:not([hidden])').waitFor({timeout:9000});
  assert.match(await c.page.locator('.net-bubble.top').innerText(),/为了(部落|联盟)/);
  v.overlap+=await layout(c,'.net-duel header>*');
  await c.shot('04-greeting');
}
// Check the actual loaded VS image independently of rarity, order and the
// production resolver. Two of the instructor titles differ from their bond.
const canon=new Map([
  ['暴风教官·瓦里安',245],['暗夜哨卫·泰兰德',242],['白银圣骑·乌瑟尔',243],
  ['洛萨游侠·奥蕾莉亚',235],['绯红神官·怀特',253],['霜狼督军·萨尔',134],
  ['火刃剑圣·萨穆罗',133],['雷霆长老·凯恩',127],['暗影术士·古尔丹',138],['日怒导师·凯尔',151]
].map(([name,id])=>[name+' [AI]',id]));
async function checkMedal(c){
  const coach=c.page.locator('.net-vs > div').nth(1);
  const info=await coach.evaluate(async el=>{
    const img=el.querySelector('img');
    await img.decode();
    return {name:el.querySelector('b').textContent,bond:el.querySelector('small').textContent,
      file:new URL(img.currentSrc).pathname.split('/').pop(),pixels:img.naturalWidth,
      visible:img.getBoundingClientRect().width>0&&img.getBoundingClientRect().height>0};
  });
  const id=canon.get(info.name);
  assert(id&&info.visible&&info.pixels>0,JSON.stringify(info));
  assert.equal(info.file,id===151?'151-card.webp':id+'.webp',info.name);
  if(id===253)assert.equal(info.bond,'龙火圣契');
  if(id===133)assert.equal(info.bond,'银月剑星');
  return {id,...info};
}

async function rotationPortraits(browser,home){
  const v={size:[390,844],clients:{},shots:[]};
  const a=await create(browser,home,v,'portraits','alliance');
  const portraits=[];
  try{
    await a.enter();await idle(a);await openLobby(a);await a.press('match');await phase(a,'queue');
    for(let n=0;n<canon.size;n++){
      await a.press('spar');
      assert((await phase(a,'countdown')).bot);
      const portrait=await checkMedal(a);
      portraits.push(portrait);
      await a.shot('canon-'+portrait.id+'-02-instructor');
      await phase(a,'battle',40000);
      await a.press('surrender');await a.press('confirm');await phase(a,'end');
    }
    assert.equal(a.stats.opened,1);
    assert.deepEqual(new Set(portraits.map(x=>x.id)),new Set(canon.values()));
    const seq=a.beacons.length;
    await a.press('close');
    await until(()=>a.beacons.length>seq,'fresh hub beacon after instructor rotation');
    assert.equal(a.beacons.at(-1).waiting,0);
    console.log('PASS 10 canonical instructor portraits',portraits.map(x=>x.id).join(','));
    return {portraits,shots:v.shots};
  }finally{await a.finish()}
}
async function exercise(a,home,browsers,v,i){
  await beginWarm(a);
  await openLobby(a);
  await monitorFrame(a);
  await a.press('match');
  await phase(a,'queue');
  await visibleControls(a,['minimize','spar','cancel']);
  assert.match(await a.page.locator('.net-seconds').textContent(),/^(10|9)$/);
  v.overlap+=await layout(a,panel);
  // The transient quick-room packet must never build the friend deck editor,
  // even when the browser cache would mask its duplicate portrait requests.
  await a.page.evaluate(()=>{
    const watch=window.__quickDeck=new MutationObserver(changes=>{
      if(changes.some(row=>Array.from(row.addedNodes).some(n=>
        n.nodeType===1&&(n.matches('.net-deck')||n.querySelector('.net-deck')))))watch.appeared=true;
    });
    watch.observe(document.body,{childList:true,subtree:true});
  });
  await a.shot('01-search');
  const start=await phase(a,'countdown');
  assert(start.bot&&start.instructor);
  const queue=a.events.find(x=>x.type==='queue'),seat=a.events.find(x=>x.type==='seat');
  v.autoMs=seat.when-queue.when;
  assert(v.autoMs>=9800&&v.autoMs<13000,'auto-entry '+v.autoMs);
  assert.match(await a.page.locator('.net-panel h2').innerText(),/锦标赛陪练/);
  v.overlap+=await layout(a,panel);
  assert.equal(await a.page.evaluate(()=>{
    const w=window.__quickDeck;
    w.disconnect();delete window.__quickDeck;
    return !!w.appeared;
  }),false,'quick match should not mount the friend deck editor');
  v.portrait=await checkMedal(a);
  await a.shot('02-instructor');
  await phase(a,'battle',40000);
  // The 2.5 s greeting can expire while a DPR2 screenshot is being encoded.
  // Arm its visibility check immediately. monitorFrame retains the tick-zero hand.
  await Promise.all([banner(a,v),a.shot('03-spar')]);
  const first=a.events.find(e=>e.type==='state').match;
  assert(first.instructor&&first.players[1].name.endsWith(' [AI]'));
  v.botFirst=await firstFrame(a,first.players.flatMap(p=>p.deck).sort((x,y)=>x-y));
  assert.equal(v.botFirst.tick,0);
  assert.match(await a.page.locator('.rtt').innerText(),/排真人中/);
  assert.match(await a.page.locator('.net-duel header b').innerText(),/\[AI 教官\]/);
  v.overlap+=await layout(a,'.net-duel header>*');
  await deploy(a,0);
  await a.press('emotes');await a.press('emote',2);
  if(live||i===0){
    // Let the instructor play this one to completion. Other local viewports
    // also cover deliberate resignation, which must NOT behave like preemption.
    await phase(a,'end',196000);
    assert(!a.stats.commands.surrender&&!a.stats.commands.timeout);
    v.natural=true;
  }else{
    await a.press('surrender');await a.press('confirm');
  }
  const result=await phase(a,'end');
  assert(result.replay&&result.bot);
  v.botFinal={tick:result.tick,bytes:a.stats.replayBytes,hash:result.hash,replay:result.replay};
  assert(v.botFinal.bytes>0&&v.botFinal.bytes<1100);
  assert.match(await a.page.locator('.net-result').innerText(),/AI 教官陪练.*[\s\S]*后台仍在/);
  await visibleControls(a,['spar','replay-copy']);
  v.overlap+=await layout(a,panel);
  await a.shot('05-settlement');
  const url=await copyLink(a,home,'replay-copy','replay',result.replay);
  const reader=await create(browsers[1],home,v,'botReplay');
  const shot=reader.shot;
  reader.shot=name=>shot('bot-'+name);
  const check={};
  try{await replay(reader,url,result,check);v.botReplayVerified=check.replayVerified}
  finally{await reader.finish()}
  await a.press('spar');
  await phase(a,'countdown');
  const next=a.events.filter(e=>e.type==='state').at(-1).match;
  assert(next.instructor&&next.players[1].name!==first.players[1].name&&next.arenaId!==first.arenaId);
  await phase(a,'battle',40000);
  await until(async()=>(await a.state()).tick>155,'active second instructor');
  assert.equal(a.stats.opened,1);
  await a.shot('06-next-instructor');
}

async function accept(a,b,v){
  const old=await a.page.evaluateHandle(()=>document.querySelector('.net-duel canvas').getContext('webgl2'));
  assert(await old.evaluate(gl=>gl&&!gl.isContextLost()));
  const endCount=a.events.filter(e=>e.type==='end').length;
  await Promise.all([monitorFrame(a,true),monitorFrame(b,true),beginWarm(a),beginWarm(b)]);
  a.syncs.clear();a.deployments.length=0;a.stats.commands={};
  await b.press('open');
  const [s,t]=await Promise.all([phase(a,'countdown'),phase(b,'countdown')]);
  assert(!s.bot&&!t.bot&&s.room===t.room&&s.side===0&&t.side===1);
  const e=a.events.findLastIndex(m=>m.type==='preempt');
  assert(e>=0&&a.events[e+1]?.type==='seat');
  assert.equal(a.events.filter(m=>m.type==='end').length,endCount);
  assert(await old.evaluate(gl=>gl.isContextLost()),'old canvas retained');
  await old.dispose();
  const count=await life(a);
  assert(count.peak===1&&count.left===1,JSON.stringify(count));
  assert.match(await a.page.locator('.net-arrival').innerText(),/真人统帅.*已应战/);
  if(v){
    v.overlap+=await layout(a,panel);
    v.preempted=true;v.flagHandoff=true;
    await a.shot('08-human-arrival');
  }
  await Promise.all([phase(a,'battle'),phase(b,'battle')]);
  const first=await Promise.all([firstFrame(a),firstFrame(b)]);
  for(const frame of first){
    assert.equal(frame.room,s.room,'first visible hand belongs to the human room');
    assert.deepEqual([...frame.ids].sort((x,y)=>x-y),[...s.assets.ids].sort((x,y)=>x-y));
    assert.equal(frame.tick,0);
    assert.equal(frame.motion,16);
    assert.equal(frame.images,16);
    assert.equal(frame.duplicates,0);
  }
  if(v)v.first=first;
}
async function run(browsers,home,size,i){
  const [width,height]=size;
  const v={width,height,size,dpr:2,overlap:0,shots:[],clients:{}};
  report.cases.push(v);
  const a=await create(browsers[0],home,v,'host','alliance');
  const b=await create(browsers[1],home,v,'guest','horde');
  watch(a);
  try{
    await a.enter();await idle(a);
    const before=await inventory(a);
    await exercise(a,home,browsers,v,i);
    await b.enter();await verifyBeacon(b,v);
    await accept(a,b,v);
    assert.equal(a.sent.filter(k=>k==='match').length,1);
    assert.equal(a.stats.opened,1);
    assert.deepEqual(await inventory(a),before);
    await Promise.all([a.shot('09-human-a'),b.shot('10-human-b')]);
    await Promise.all([deploy(a,0),deploy(b,1)]);
    v.hands=await Promise.all([inspectDuel(a,'alliance','horde'),inspectDuel(b,'horde','alliance')]);
    v.handGaps=await Promise.all([handGap(a),handGap(b)]);
    const result=await finishMatch(a,b,v);
    assert.notEqual(v.botFinal.replay,result.replay);
    const l=await life(a);
    assert(l.left===0&&l.peak===1);
    v.released=true;v.contextPeak=l.peak;
    const url=await copyLink(a,home,'replay-copy','replay',result.replay);
    const reader=await create(browsers[1],home,v,'replay');
    try{await replay(reader,url,result,v)}finally{await reader.finish()}
    assert.deepEqual(report.errors,[]);
    v.pass=true;
    console.log('PASS',size,v.autoMs,'ms',v.botFinal.bytes,'bytes',v.commonSyncs,'paired hashes');
  }catch(e){
    await a.shot('failure-host').catch(()=>{});
    if(b.page.url()!=='about:blank')await b.shot('failure-guest').catch(()=>{});
    throw e;
  }finally{
    await Promise.all([a,b].map(c=>c.page.url()==='about:blank'?c.page.context().close():c.finish()));
    write();
  }
}

// Neither document is refreshed during the five changes of opponent.
async function repeat(browsers,home){
  const v={size:[390,844],clients:{},shots:[]};
  const a=await create(browsers[0],home,v,'repeat-a','alliance');
  const b=await create(browsers[1],home,v,'repeat-b','horde');
  watch(a);
  try{
    await a.enter();await idle(a);
    await b.enter();await idle(b);
    await settle(a,3);await a.press('queue-next');await queued(a);
    await sleep(10600);
    await queued(a);
    assert(!a.events.some(e=>e.bot));
    const gl=await a.page.evaluateHandle(()=>document.querySelector('#field canvas').getContext('webgl2'));
    await b.control('open').waitFor();
    await b.press('open');
    await wake(a,b,gl);
    await Promise.all([phase(a,'battle'),phase(b,'battle')]);
    const leave=async()=>{
      await b.press('surrender');await b.press('confirm');
      await Promise.all([phase(a,'end'),phase(b,'end')]);
      await a.press('close');await b.press('close');
      await until(()=>a.stats.closed===a.stats.opened&&b.stats.closed===b.stats.opened,'sockets closed');
      await Promise.all([a.page.locator('.hub').waitFor(),b.page.locator('.hub').waitFor()]);
      const count=await life(a);
      assert(count.peak===1&&count.left===0,JSON.stringify(count));
    };
    await leave();
    for(let i=0;i<5;i++){
      await openLobby(a);await a.press('match');await phase(a,'queue');
      if(!i){
        await a.press('minimize');await sleep(10500);
        const state=await a.state();assert(state.phase==='queue'&&state.background&&!state.bot);
        await a.press('expand');
      }
      await a.press('spar');
      assert((await phase(a,'battle')).bot);
      await b.page.locator('.net-demand[data-pvp=open]').waitFor({timeout:25000});
      await accept(a,b);
      await leave();
    }
    report.consecutive=a.events.filter(e=>e.type==='preempt').length;
    assert.equal(report.consecutive,5);
    report.life=await life(a);
    console.log('PASS background & repeated preemption',report.life);
  }finally{await Promise.all([a.finish(),b.finish()])}
}

withServer(async home=>{
  const browsers=[];
  try{
    for(let i=0;i<2;i++)browsers.push(await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,
      args:['--use-gl=angle','--disable-background-networking','--disable-background-timer-throttling',
        '--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']}));
    if(live)await run(browsers,home,[390,844],0);
    else{
      for(const [i,size] of scenes.entries())await run(browsers,home,size,i);
      await repeat(browsers,home);
      const {portraits,shots:medals}=await rotationPortraits(browsers[0],home);
      const shots=report.cases.flatMap(v=>v.shots).concat(medals);
      assert.equal(new Set(shots).size,shots.length);
      for(const file of shots)fs.copyFileSync(path.join(out,file),path.join(dir,file));
      assert.equal(report.cases.length,7);
      assert(report.cases.every(v=>v.pass&&v.preempted&&v.botReplayVerified&&v.replayVerified));
      assert.deepEqual(report.errors,[]);
      fs.writeFileSync(path.join(dir,'geometry.json'),JSON.stringify({
        passed:true,views:report.cases,portraits,screens:shots.length,consecutive:report.consecutive,life:report.life
      },null,2));
    }
  }finally{await Promise.allSettled(browsers.map(b=>b.close()));write()}
}).catch(e=>{console.error(e);process.exitCode=1});
