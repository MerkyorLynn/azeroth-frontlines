'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const {withServer,phase,openLobby,copyLink,report,live,out,sizes}=require('./v39-pvp-ui.cjs');
const {create,life,idle,inventory}=require('./v41-pvp-ui.cjs');
assert(!live,'Run against the disposable local service');
const dir=path.join(out,'v47');
fs.mkdirSync(dir,{recursive:true});
async function visible(c,selector){
  const node=c.page.locator(selector);
  await node.waitFor({state:'visible'});
  const stats=await node.evaluate(el=>{
    const r=el.getBoundingClientRect();
    const lines=[...el.querySelectorAll('b,small')];
    if(!lines.length)lines.push(el);
    const widths=lines.map(text=>{
      const range=document.createRange();
      range.selectNodeContents(text);
      const rect=range.getBoundingClientRect();
      return {width:rect.width,lines:new Set([...range.getClientRects()].map(x=>Math.round(x.y))).size,
        inside:rect.left>=r.left-1&&rect.right<=r.right+1&&rect.top>=r.top-1&&rect.bottom<=r.bottom+1};
    });
    return {x:r.x,y:r.y,width:r.width,height:r.height,widths,
      fit:r.left>=0&&r.right<=innerWidth+.5&&r.top>=0&&r.bottom<=innerHeight+.5&&el.scrollWidth<=el.clientWidth+1,
      visible:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
  });
  assert(stats.visible&&stats.fit&&stats.widths.every(t=>t.lines===1&&t.inside),selector+JSON.stringify(stats));
  return stats;
}
async function controls(c){
  await visible(c,'[data-pvp=ready]');
  const ok=await c.page.locator('.net-deck img').evaluateAll(cards=>cards.length===8&&cards.every(el=>{
    const r=el.getBoundingClientRect(),button=document.querySelector('[data-pvp=ready]').getBoundingClientRect();
    return r.top>=0&&r.bottom<=innerHeight&&r.width>0&&r.height>0&&
      (r.bottom<=button.top||r.right<=button.left||r.left>=button.right||r.top>=button.bottom);
  }));
  assert(ok,'card thumbnails must not be obscured by the ready button');
}
async function test(browsers,home,size,index){
  const [width,height]=size;
  const v={width,height,size,dpr:2,shots:[],clients:{}};
  report.cases.push(v);
  const a=await create(browsers[0],home,v,'host','alliance');
  const b=await create(browsers[1],home,v,'guest','horde');
  const events=[];
  a.page.on('websocket',ws=>ws.on('framereceived',({payload})=>{
    const e=JSON.parse(String(payload));
    if(['preempt','seat','end','queue','reject'].includes(e.type))
      events.push({type:e.type,friend:e.friend,when:Date.now()});
  }));
  try{
    await a.enter();await idle(a);
    const before=await inventory(a);
    await openLobby(a);await a.press('create');
    const host=await phase(a,'room');
    const room=String(host.room);
    assert.match(room,/^\d{4}$/);
    await controls(a);
    v.button=await visible(a,'[data-pvp=room-spar]');
    const link=await copyLink(a,home,'room-copy','room',room);
    await a.shot('v47-wait');
    if(index===0){
      await a.press('room-spar');
      assert((await phase(a,'battle',40000)).friendWarm);
      await a.press('surrender');
      assert.equal(String((await phase(a,'room')).room),room);
      assert.deepEqual(await inventory(a),before);
      assert.equal((await life(a)).left,0);
    }
    await a.press('room-spar');
    const practice=await phase(a,'battle',40000);
    assert(practice.bot&&practice.friendWarm);
    assert.match(await a.page.locator('.rtt').innerText(),/等好友/);
    await a.shot('v47-practice');
    const gl=await a.page.evaluateHandle(()=>document.querySelector('.net-duel canvas').getContext('webgl2'));
    assert(await gl.evaluate(g=>g&&!g.isContextLost()));
    const cursor=events.length;
    await b.enter(link);
    const [sa,sb]=await Promise.all([phase(a,'room'),phase(b,'room')]);
    assert.equal(String(sa.room),room);assert.equal(String(sb.room),room);
    assert.deepEqual([sa.side,sb.side],[0,1]);
    assert(!sa.bot&&!sa.friendWarm);
    assert(events[cursor]?.type==='preempt'&&events[cursor].friend&&events[cursor+1]?.type==='seat');
    assert(!events.some(e=>['end','queue','reject'].includes(e.type)));
    assert(await gl.evaluate(g=>g.isContextLost()));await gl.dispose();
    assert.equal((await life(a)).left,0);
    assert.deepEqual(await inventory(a),before);
    for(const c of [a,b]){
      assert.equal(await c.page.locator('[data-pvp=room-spar]').count(),0);
      await controls(c);
      await visible(c,'.net-reunion');
      await c.shot('v47-reunion-'+c.id);
    }
    await a.press('ready');await b.press('ready');
    const states=await Promise.all([phase(a,'battle',40000),phase(b,'battle',40000)]);
    assert(states.every(s=>!s.bot&&String(s.room)===room));
    v.life=await life(a);assert.equal(v.life.peak,1);
    assert.equal(a.stats.opened,1);
    v.pass=true;
    console.log('PASS friend practice',size.join('x'),v.life);
  } catch(error){
    console.error('Failed at',size,error.message);
    await a.page.screenshot({path:path.join(dir,size.join('x')+'-failed.png'),timeout:6000}).catch(()=>{});
    throw error;
  } finally {
    if(v.pass)await Promise.all([a.finish(),b.finish()]);
    else await Promise.allSettled([a.page.context().close(),b.page.context().close()]);
  }
}
withServer(async home=>{
  const browsers=[];
  try{
    for(let i=0;i<2;i++)browsers.push(await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,
      args:['--use-gl=angle','--disable-background-networking','--disable-background-timer-throttling','--disable-renderer-backgrounding']}));
    for(const [i,size] of sizes.entries())await test(browsers,home,size,i);
    assert.deepEqual(report.errors,[]);
    for(const name of report.cases.flatMap(v=>v.shots))fs.copyFileSync(path.join(out,name),path.join(dir,name));
    fs.writeFileSync(path.join(dir,'friends.json'),JSON.stringify(report,null,2));
  }finally{await Promise.allSettled(browsers.map(b=>b.close()))}
}).catch(e=>{console.error(e);process.exitCode=1});
