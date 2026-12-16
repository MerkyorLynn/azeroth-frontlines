// Loaded by heroic-ui only after its offline index hook is active.
const assert = require('node:assert/strict');
module.exports = async function crisisCases({page, start, settle, action, shot}) {
  const run = async (stage=1, mode='campaign') => {
    await start(stage,mode,{ai:false});
    await page.waitForFunction(() => window.__AZEROTH_DEBUG__.inspect(c => {
      const m = c.graphics()?.motion;
      return !m || (m.loaded > 0 && m.loaded === m.requested);
    }));
    await page.evaluate(() => window.__AZEROTH_DEBUG__.inspect(c => {
      cancelAnimationFrame(c.frame);
      const s=c.sim;
      s.store.data.skyArrowCount=2;
      s.store.data.arrowTaught=true;
      window.pulse = t => {
        s.elapsed=t;
        c.hud();
        c.field.render(t,0);
        return document.querySelector('.arrow-crisis') ? 'crisis'
          : document.querySelector('.arrow-rescue') ? 'bridge'
          : document.querySelector('#arrow.arrow-ready') ? 'idle' : '';
      };
    }));
  };
  const back = async () => { await settle(false); await action('home').tap(); };
  await page.setViewportSize({width:390,height:844});
  await run();
  assert.deepEqual(await page.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(c=>{
    const s=c.sim;
    for (const [t, id] of [[4.517,206],[9.65,204]]) {
      s.elapsed=t; s.elixir[0]=6;
      if(!c.deploy(s.queue.indexOf(id),-4.2,5)) throw Error('opening deployment '+id);
    }
    s.elapsed=13.533;
    s.elixir[0]=6;
    const enemy=s.spawn(1,103,4.2,2.1);
    enemy.stealth=0;
    const ok=c.deploy(s.queue.indexOf(244),-4.2,4);
    c.lastInput=0;
    return [ok,s.energy,c.lastAllyMythicAt,window.pulse(13.533),window.pulse(17.132),c.rescued,c.reminderShown];
  })),[true,0,13.533,'','',false,false]);
  await shot('mythic-grace','#arrow');
  assert.deepEqual(await page.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(c=>{
    const s=c.sim;
    s.elapsed=17;
    const caster=s.units.find(u=>u.side===0);
    c.cues.cast({signature:244,from:caster});
    const blocked=window.pulse(17.14);
    const count=document.querySelectorAll('.myth-cue.ally').length;
    window.pulse(18.5);
    return [blocked,count,window.pulse(18.51),c.rescued];
  })),['',1,'bridge',true]);
  await shot('bridge-after-mythic','.arrow-rescue,#arrow');
  assert.deepEqual(await page.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(c=>{
    const t=c.sim.towers.find(t=>t.side===0);
    t.hp=t.maxHp*.68;
    const boundary=window.pulse(18.52);
    t.hp-=1;
    return [boundary,window.pulse(18.53),c.crisisRescued];
  })),['bridge','crisis',true]);
  await shot('tower-crisis','.arrow-crisis,#arrow');
  await page.locator('.arrow-crisis').tap();
  assert.deepEqual(await page.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(c=>[
    c.sim.store.data.skyArrowCount,c.sim.usedSkyArrowThisMatch,window.pulse(91),document.querySelector('#arrow').disabled
  ])),[1,true,'',true]);
  await back();
  await run(2);
  assert.deepEqual(await page.evaluate(()=>window.__AZEROTH_DEBUG__.inspect(c=>{
    c.deployedHand=true;c.lastInput=21;c.sim.elixir[0]=2;
    const idle=window.pulse(27);
    c.clearReminder();
    c.sim.crowns[1]=1;
    return [idle,window.pulse(27.001),window.pulse(27.002)];
  })),['idle','crisis','crisis']);
  await page.locator('.arrow-crisis').waitFor({state:'detached',timeout:10700});
  assert.equal(await page.evaluate(()=>window.pulse(95)),'');
  await back();
  for(const [stage,mode,stock,expected] of [[1,'campaign',1,'crisis'],[2,'campaign',0,''],[3,'campaign',2,'crisis'],
      [9,'campaign',0,''],[10,'campaign',2,'crisis'],[1,'bounty',2,'crisis'],
      [5,'boss_raid',2,'crisis'],[1,'practice',1,''],[9,'arena',2,'']]){
    await run(stage,mode);
    assert.equal(await page.evaluate(stock=>window.__AZEROTH_DEBUG__.inspect(c=>{
      c.sim.store.data.skyArrowCount=stock;
      if (window.pulse(28)) throw Error('ordinary play should be quiet');
      c.sim.overtime=true;return window.pulse(130.683);
    }),stock),expected);
    await back();
  }
  console.log('PASS crisis 13.533s, cast, bridge, hp, immediate escalation, 10s TTL, single use, crown, overtime, exclusions');
};
