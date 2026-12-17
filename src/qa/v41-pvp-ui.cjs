'use strict';
const assert=require('node:assert/strict');
const {setTimeout:sleep}=require('node:timers/promises');
const {chromium}=require('playwright');
const {withServer,client,phase,until,inspectDuel,deploy,emote,finishMatch,copyLink,replay,
  sizes,report,write,live}=require('./v39-pvp-ui.cjs');
const {track,action,clearance,beginWarm,monitorFrame,handGap,firstFrame,verifyBeacon,veteran}=require('./v40-pvp-ui.cjs');

report.switches=[];
async function create(browser,home,view,id,faction){
  const profile=faction?{...veteran(faction),arrowTaught:false}:false;
  const c=await client(browser,home,view,id,profile);
  track(c,home);
  await c.page.addInitScript(()=>{
    const real=HTMLCanvasElement.prototype.getContext;
    const seen=new WeakSet(),pending=new Set();
    const stats=window.__fieldLife={peak:0,created:0};
    stats.live=()=>{
      for(const gl of pending)if(gl.isContextLost())pending.delete(gl);
      return pending.size;
    };
    HTMLCanvasElement.prototype.getContext=function(kind,...args){
      const gl=real.call(this,kind,...args);
      if(gl&&kind.startsWith('webgl')&&!seen.has(gl)){
        seen.add(gl);pending.add(gl);stats.created++;
        stats.peak=Math.max(stats.peak,stats.live());
      }
      return gl;
    };
  });
  return c;
}
const life=c=>c.page.evaluate(()=>{
  const r=window.__fieldLife;
  return {peak:r.peak,left:r.live(),created:r.created};
});
const inventory=c=>c.page.evaluate(()=>{
  const d=JSON.parse(localStorage.getItem('azeroth.frontlines.v4'));
  const a=d[d.faction];
  return {arrows:d.skyArrowCount,used:d.days[0].arrowsUsed,history:d.history.length,matches:d.days[0].matches,
    rating:a.rating,wins:a.wins,stage:a.stage,deck:a.deck};
});
async function settle(c,stage,mode='campaign',practice='both'){
  // Only the solo fixture uses the debug interface. The real queue is never simulated.
  await c.page.evaluate(({stage,mode,practice})=>window.__AZEROTH_DEBUG__.startBattle({
    mode,stage,ai:false,seed:5,sigils:mode==='practice'&&['both','sigils'].includes(practice),
    banners:mode==='practice'&&['both','banners'].includes(practice)
  }),{stage,mode,practice});
  await c.page.locator('#field canvas').first().waitFor();
  await c.page.evaluate(()=>window.__AZEROTH_DEBUG__.forceSettleBattle(true));
  await c.page.locator('.outcome').waitFor();
}
async function buttons(c,ice){
  const answer=c.control('match-now'),flag=c.control('queue-next'),friend=c.control('friend-now');
  await (ice?flag:answer).waitFor();
  assert.equal(await (ice?answer:flag).count(),0);
  assert.equal(await friend.count(),Number(ice));
  for(const name of ['home','again']){
    const reachable=await action(c,name).evaluate(el=>{
      const r=el.getBoundingClientRect();
      return r.bottom<=innerHeight+.5&&r.top>=0&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    });
    assert(reachable,name+' clipped');
  }
  return ice?Math.min(await clearance(c,flag,'.outcome'),await clearance(c,friend,'.outcome')):
    clearance(c,answer,'.outcome');
}
async function field(c){
  const capsule=c.page.locator('.net-bg-queue.in-field');
  await capsule.waitFor();
  const m=await capsule.evaluate(p=>{
    const a=p.getBoundingClientRect(),gaps={};
    for(const sel of ['.tower-life','.duel .hs-card','.upcoming','#arrow','.elixir','.battle-hud [data-action=exit]','#field','.battle-tools > *','.myth-cue','.cast-title']){
      const rects=[...document.querySelectorAll(sel)].map(n=>n.getBoundingClientRect()).filter(r=>r.width&&r.height);
      if(!rects.length && (sel==='.myth-cue'||sel==='.cast-title'))continue;
      gaps[sel]=rects.length?Math.min(...rects.map(b=>Math.hypot(Math.max(0,b.left-a.right,a.left-b.right),Math.max(0,b.top-a.bottom,a.top-b.bottom)))):-1;
    }
    const towers=[...document.querySelectorAll('.duel .tower-life')].map(el=>el.getBoundingClientRect());
    const clear=towers.length===6&&towers.every((t,i)=>towers.slice(i+1).every(u=>
      t.bottom<=u.top||u.bottom<=t.top||t.right<=u.left||u.right<=t.left));
    const b=p.querySelector('[data-pvp=cancel]'),r=b.getBoundingClientRect();
    return {gaps,clear,hit:b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),
      fits:a.left>=0&&a.bottom<=innerHeight&&a.right<=innerWidth&&p.scrollWidth<=p.clientWidth+1};
  });
  const gap=Math.min(...Object.values(m.gaps));
  assert(gap>=7.99&&m.clear&&m.hit&&m.fits,JSON.stringify(m));
  return +gap.toFixed(2);
}
async function idle(c){
  await c.page.locator('.hub').waitFor();
  await until(()=>c.beacons.length>0,'initial hub response',30000);
  assert.equal(c.beacons.at(-1).waiting,0);
}
async function queued(a){
  await until(async()=>{const state=await a.state();return state?.background&&state.phase==='queue'&&state.connected&&a.sent.includes('match')},'banner');
  await a.page.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle?.phase==='combat');
  assert.equal(a.stats.opened-a.stats.closed,1);
  assert.equal(await a.page.locator('dialog.pvp:visible').count(),0);
}
async function wake(a,b,gl){
  const [sa,sb]=await Promise.all([phase(a,'countdown'),phase(b,'countdown')]);
  assert.equal(sa.room,sb.room);
  assert.deepEqual([sa.side,sb.side],[0,1]);
  assert.equal(await a.page.locator('#app .duel,.net-bg-queue,.modal').count(),0);
  assert(await gl.evaluate(x=>x.isContextLost()),'solo canvas still alive');
  await gl.dispose();
  const resource=await life(a);
  assert.equal(resource.peak,1,JSON.stringify(resource));
  assert.equal(resource.left,1);
  return resource;
}

async function run(browsers,home,size,index){
  const view={size,shots:[],clients:{}};
  report.cases.push(view);
  const a=await create(browsers[0],home,view,'host','alliance');
  const b=await create(browsers[1],home,view,'guest','horde');
  try{
    await a.enter();await idle(a);
    await settle(a,3);
    view.iceGap=await buttons(a,true);
    await a.shot('01-ice');
    const stock=await inventory(a);
    const count=a.requests.length;
    await a.press('queue-next');await queued(a);
    await beginWarm(a);
    await a.page.waitForFunction(()=>window.__AZEROTH_DEBUG__.pvp()?.assets.ready);
    assert.equal(await a.page.evaluate(()=>window.__AZEROTH_DEBUG__.getState().battle.stage),4);
    await a.page.waitForFunction(()=>document.querySelector('.net-bg-queue.in-field span')?.textContent.includes('求战中')&&!document.querySelector('#message.show'));
    await sleep(350);
    view.fieldGap=await field(a);
    await a.shot('02-flag');
    assert(await a.page.evaluate(()=>window.__AZEROTH_DEBUG__.fireSkyArrow()));
    assert.equal((await inventory(a)).arrows,stock.arrows-1);
    const gl=await a.page.evaluateHandle(()=>document.querySelector('#field canvas').getContext('webgl2'));
    assert(await gl.evaluate(x=>!!x&&!x.isContextLost()));
    await b.enter();await verifyBeacon(b,view);
    await settle(b,3);view.answerGap=await buttons(b,false);
    await b.shot('06-answer');
    if(index%2===0){
      const seq=b.beacons.length;
      await b.touch(action(b,'home'));
      await until(()=>b.beacons.length>seq,'hub response');
      await b.page.locator('.net-demand[data-pvp=open]').waitFor();
    }
    const accept=view.acceptedFrom=index%2?'match-now':'open';
    await Promise.all([monitorFrame(a),monitorFrame(b)]);
    await beginWarm(b);await b.press(accept);
    view.context=await wake(a,b,gl);
    assert.deepEqual(await inventory(a),stock,'interrupted solo must not change ledger');
    view.flagHandoff=true;
    assert.equal(a.requests.length,count);
    assert.equal(a.sent.filter(v=>v==='match').length,1);
    await a.shot('07-wakeup');
    await Promise.all([phase(a,'battle'),phase(b,'battle')]);
    view.first=await Promise.all([firstFrame(a),firstFrame(b)]);
    assert(view.first.every(s=>s.tick===0));
    for(const c of [a,b]){
      assert.equal(c.sent.filter(v=>v==='loaded').length,1);
      assert.equal(c.stats.opened,1);
    }
    await Promise.all([a.shot('11-initial-a'),b.shot('11-initial-b')]);
    await Promise.all([deploy(a,0),deploy(b,1)]);
    await until(async()=>{
      const s=await a.state();
      return s.tick>=50&&new Set(s.sim.units.map(u=>u.side)).size===2;
    },'first deployments');
    view.firstTroops=(await a.state()).tick;
    await Promise.all([a.shot('12-side-0'),b.shot('13-side-1')]);
    view.hands=await Promise.all([inspectDuel(a,'alliance','horde'),inspectDuel(b,'horde','alliance')]);
    view.handGaps=await Promise.all([handGap(a),handGap(b)]);
    await emote(a,b,view);
    if(!live)await until(()=>a.syncs.size>=30&&b.syncs.size>=30,'paired checks',25000);
    const result=await finishMatch(a,b,view);
    assert.equal(a.requests.length,count);
    if(live)assert(view.commonSyncs>=200);
    const last=await life(a);
    assert(last.peak===1&&last.left===0);
    view.released=true;
    const link=await copyLink(a,home,'replay-copy','replay',result.replay);
    const reader=await create(browsers[1],home,view,'replay');
    await replay(reader,link,result,view);
    await reader.finish();
    assert.deepEqual(report.errors,[]);
    view.pass=true;
    console.log('PASS',size.join('x'),view.commonSyncs,'paired hashes',view.fieldGap,view.iceGap,view.answerGap);
  }catch(err){
    for(const c of [a,b])if(!c.page.isClosed())await c.shot('failure-'+c.id).catch(()=>{});
    console.log('CASE',size,report.errors,err);
    throw err;
  }finally{
    await Promise.all([a,b].map(c=>c.page.url()==='about:blank'?c.page.context().close():c.finish()));write();
  }
}

// Never reload either tab between cycles. A recreated document would mask leaks.
async function repeat(browsers,home){
  const view={size:[390,844],clients:{},shots:[]};
  const a=await create(browsers[0],home,view,'host','alliance');
  const b=await create(browsers[1],home,view,'guest','horde');
  try{
    await a.enter();await idle(a);
    await b.enter();await idle(b);
    const entered=a.beacons.length;
    await settle(a,2);
    await until(()=>a.beacons.length>entered,'second stage idle');
    assert.equal(await a.control('queue-next').count(),0);
    assert.equal(await a.control('friend-now').count(),0);
    for(let i=0;i<10;i++){
      const [mode,stage,variant]=[
        ['campaign',3],['arena',1],['practice',1,'sigils'],['bounty',1],['practice',1,'banners'],
        ['campaign',6],['practice',1,'none'],['arena',1],['bounty',1],['practice',1,'both']
      ][i];
      await settle(a,stage,mode,variant);
      await buttons(a,true);
      await a.press('queue-next');await queued(a);
      if(i===0){
        // A natural (non-interrupted) solo settlement retains the flag.
        const ws=a.stats.opened;
        await a.page.evaluate(()=>window.__AZEROTH_DEBUG__.forceSettleBattle(true));
        await a.page.locator('.net-flag-status').waitFor();
        assert.equal(await a.control('match-now').count(),0);
        await a.touch(action(a,'again'));await queued(a);
        assert.equal(a.stats.opened,ws);
      }
      const prior=await inventory(a);
      const gl=await a.page.evaluateHandle(()=>document.querySelector('#field canvas').getContext('webgl2'));
      const opened=a.stats.opened;
      await b.touch(action(b,'network','match'));
      const stageLife=await wake(a,b,gl);
      assert.deepEqual(await inventory(a),prior);
      await Promise.all([phase(a,'battle'),phase(b,'battle')]);
      assert.equal(a.stats.opened,opened);
      await b.press('surrender');await b.press('confirm');
      await Promise.all([phase(a,'end'),phase(b,'end')]);
      const counts=[a.beacons.length,b.beacons.length];
      await a.press('close');await b.press('close');
      await until(()=>a.beacons.length>counts[0]&&b.beacons.length>counts[1],'both fresh hub responses');
      await until(()=>a.stats.closed===a.stats.opened&&b.stats.closed===b.stats.opened,'queue closed');
      await a.page.locator('.hub').waitFor();
      const {peak,left,created}=await life(a);
      assert.equal(peak,1);assert.equal(left,0);assert.equal(created,stageLife.created);
      assert.deepEqual(await inventory(a),prior);
      report.switches.push({mode,variant,peak,left,created,losses:0});
      console.log('handoff',i+1,mode,peak,left,created);
      write();
    }
    await settle(a,3);await buttons(a,true);
    await a.press('friend-now');await phase(a,'room');
    assert.match((await a.state()).room,/^\d{4}$/);
    await a.press('close');
    assert.deepEqual(report.errors,[]);
  }finally{await Promise.all([a.finish(),b.finish()])}
}

module.exports={create,life,settle,idle,queued,wake,inventory};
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
    if(!live)await repeat(browsers,home);
    assert.equal(report.cases.length,selected.length);
    assert(report.cases.every(v=>v.pass&&v.replayVerified&&v.flagHandoff));
    assert(report.cases.reduce((s,v)=>s+v.commonSyncs,0)>=200);
    assert.deepEqual(report.errors,[]);
    console.log('PASS',report.transport,selected.length,'viewports',report.switches.length,'handoffs');
  }finally{await Promise.allSettled(browsers.map(b=>b.close()));write()}
}).catch(e=>{console.error(e);process.exitCode=1});
