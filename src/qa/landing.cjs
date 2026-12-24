const { probePage, fixtureOrigin, fixtureBundle } = require('./probe.cjs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const out = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'frontlines-landing-'));
console.log('QA',out);
(async () => {
 const b = await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--use-gl=angle']});
 const base=fixtureOrigin+'/azeroth-frontlines/';
 try {
 for(const side of ['horde','alliance']){
  const h=side==='horde', events=[], errors=[];
  const page=await probePage(b,{viewport:{width:390,height:844},hasTouch:true,reducedMotion:h?'no-preference':'reduce',serviceWorkers:'block'});
  page.setDefaultTimeout(8500);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const url=route.request().url();
   if(!url.startsWith(base))return route.abort();
   const sub=new URL(url).pathname.slice('/azeroth-frontlines/'.length)||'index.html';
   if(sub==='pvp')return route.fulfill({json:{online:0,playing:0,waiting:0}});
   if(sub==='events'){
    events.push(...route.request().postDataJSON().rows);
    return route.fulfill({status:204});
   }
   const file=path.resolve('dist',sub);
   if(!file.startsWith(path.resolve('dist')+path.sep)||!fs.existsSync(file))return route.abort();
   if(/^assets\/index-.*\.js$/.test(sub)){
    const js=fs.readFileSync(file,'utf8');
    return route.fulfill({contentType:'application/javascript',body:fixtureBundle(url,js)});
   }
   return route.fulfill({path:file});
  });
  const action=(k,v)=>page.locator('[data-action="'+k+'"]'+(v===undefined?'':'[data-value="'+v+'"]')).first();
  const snap=k=>page.screenshot({path:path.join(out,side+'-'+k+'.png')});
  const field=page.locator('#field'), state=()=>page.evaluate(()=>window.__AZEROTH_DEBUG__.getState().battle);
  const checkPace=async()=>{
    const pace=action('pace');
    assert.equal(await pace.getAttribute('aria-pressed'),'false');
    await pace.tap();
    assert.equal(await pace.getAttribute('aria-pressed'),'true');
    await pace.tap();
    assert.equal(await pace.getAttribute('aria-pressed'),'false');
  };
  const settle=()=>page.evaluate(()=>window.__AZEROTH_DEBUG__.forceSettleBattle(true));
  try{
   await page.goto(base+'?hall=1');
   await page.waitForSelector('.leader-skill');
   for(const [width,height] of [[320,568],[568,320],[1360,860],[390,844]]){
    await page.setViewportSize({width,height});
    await page.waitForTimeout(160);
    assert(await page.locator('.leader-skill,.choice').evaluateAll(ns=>ns.length===4 && ns.every(el=>{
      const r=el.getBoundingClientRect();return r.x>=0 && r.right<=innerWidth+1 && r.y>=0 && r.bottom<=innerHeight+1 &&
       el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
    })), 'hall at '+width);
    if(h)await snap('hall'+width);
   }
   await page.locator('.leader-skill[data-value="'+(h?136:244)+'"]').tap();
   await page.waitForSelector('.show-field canvas');
   await page.locator('.show-nav button[data-value="'+(h?244:136)+'"]').tap();
   await page.locator('.showcase-body[data-hero="'+(h?244:136)+'"] .show-field canvas').waitFor();
   await action('close').tap();
   await page.waitForSelector('.hall');assert.equal(await page.locator('.modal').count(),0);
   await action('choose-faction',side).tap();
   await checkPace();
   const preview=await page.locator('.muster-deck [data-id]').evaluateAll(els=>els.map(el=>Number(el.dataset.id)));
   assert.equal(new Set(preview).size,8);
   await action('guide-sortie').tap();
   const start=await page.evaluate(()=>window.__AZEROTH_DEBUG__.getState());
   assert.deepEqual(start.deck,preview);
   assert.equal(start.day.gift,true);
   assert.deepEqual(start.battle.hand,preview.slice(0,4));
   const card=action('card',3);
   await card.tap();
   await page.waitForSelector('.fee-clock');
   const selectedAt=(await state()).elapsed;
   assert.equal((await state()).towers[3].hp,h?900:600);
   assert.equal(await page.locator('.drop-grid:visible').count(),1);
   await snap('charge');
   // This arm measures the standard post-placement lesson. The two misses
   // in 15s path (including the full rescue lifetime) is in heroic-ui.cjs.
   await page.waitForSelector('.charged');
   await card.tap();
   assert.equal((await state()).hand[3],h?136:244);
   await page.waitForSelector('.drop-help');
   await page.waitForSelector('.deploy-target.nudged');
   // A double tap can pulse immediately, but hand_only requires 3s with no field input.
   await page.waitForFunction(t=>window.__AZEROTH_DEBUG__.getState().battle.elapsed>=t,selectedAt+3.25);
   await snap('ready');
   const box=await field.boundingBox();
   const pos=v=>({x:box.width*.28,y:box.height*v});
   // Capture the snapped hero before the first movement tick.
   await page.evaluate(()=>window.addEventListener('pointerup',()=>{
    window.dropSnapshot=window.__AZEROTH_DEBUG__.getState().battle;
   },{once:true}));
   await field.tap({position:pos(.46)});
   const snapped=await page.evaluate(()=>window.dropSnapshot);
   const actor=snapped.units.find(u=>u.id===(h?136:244) && u.faction===snapped.playerFaction);
   assert(actor && Math.abs(actor.x+4.2)<.002 && Math.abs(actor.z-1.64)<.002);
   assert.equal(await page.locator('.blocked-note').count(),0);
   await snap('bridge-snap');
   assert.notEqual((await state()).hand[3],h?136:244);
   assert.equal(await page.locator('#field[data-deploy-step="2"]').count(),1);
   await page.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle.energy>=2);
   await action('card',1).tap();
   await page.waitForSelector('.deploy-target.ready');
   await field.tap({position:pos(.66)});
   assert.equal(await page.locator('.drop-path,.fee-clock,.deploy-target:visible').count(),0);
   const arrows=()=>page.evaluate(()=>window.__AZEROTH_DEBUG__.getState().daily.skyArrowCount);
   const startArrows=await arrows();
   await page.waitForSelector('.arrow-lesson');
   assert.equal(await page.locator('#arrow.learn-arrow').count(),1);
   assert.equal(await page.locator('.arrow-rescue').count(),0);
   await snap('arrow-lesson');
   for(const [width,height] of [[320,568],[568,320],[844,390],[390,844]]){
    await page.setViewportSize({width,height});
    await page.waitForTimeout(130);
    const layout=await page.locator('.arrow-lesson,#arrow,.hand [data-action=card],#field,.upcoming,.elixir')
      .evaluateAll(nodes=>nodes.map(el=>{
       const r=el.getBoundingClientRect();
       return [el.id||el.className,r.left,r.top,r.right,r.bottom];
      }));
    assert.equal(layout.length,9);
    for(const [key,x,y,right,bottom] of layout)
      assert(x>=-1&&y>=-1&&right<=width+1&&bottom<=height+1,JSON.stringify({width,height,key,x,y,right,bottom}));
    if(height<=390)assert((await field.boundingBox()).height>=height-150);
    assert(await action('arrow').evaluate(el=>{
     const b=el.getBoundingClientRect();
     return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
    }));
    if(h)await snap('arrow-lesson'+width);
   }
   await action('arrow').tap();
   await page.waitForSelector('.arrow-lesson',{state:'detached'});
   assert.equal(await arrows(),startArrows-1);
   assert(await action('arrow').isDisabled());
   const gold=h?[133,135,138,142]:[237,240,243,245];
   const guards=(await state()).units.filter(u=>u.faction===side&&!u.companion&&gold.includes(u.id));
   assert.deepEqual(guards.map(u=>u.id).sort(),gold);
   await settle();
   assert.equal(await arrows(),startArrows);
   assert.match(await page.locator('.arrow-credit').innerText(),/穿云箭 \+1/);
   assert.equal(await page.locator('.af-feedback,[data-action=feedback],[data-action=double]').count(),0);
   await snap('result');
   assert.equal(await arrows(),startArrows);
   const invite=page.locator('.pace-invite,[data-action=try-rapid]');
   assert.equal(await invite.count(),0);
   assert.equal(await action('guide-talents').count(),1);
   const checkFooter=async step=>{
    const pane=page.locator('.outcome-scroll');
    const check=()=>page.locator('.outcome .actions button').evaluateAll(els=>els.map(el=>{
      const b=el.getBoundingClientRect();
      return b.left>=0 && b.top>=0 && b.bottom<=innerHeight && b.right<=innerWidth
        && el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)) ? b.y : -1;
    }));
    for(const [width,height] of [[320,568],[375,620],[390,670],[568,320],[844,390],[390,844]]){
      await page.setViewportSize({width,height});
      await pane.evaluate(el=>el.scrollTop=0);
      await page.waitForTimeout(100);
      const top=await check();
      assert(top.length===2 && top.every(y=>y>=0),[step,width,height,top].join(' '));
      const cta=step==='talent'?action('guide-talents'):page.locator('[data-pvp=queue-next]');
      assert(await cta.evaluate(el=>{
        const b=el.getBoundingClientRect();
        const pane=el.closest('.outcome-scroll,.outcome').getBoundingClientRect();
        return b.top>=pane.top && b.bottom<=pane.bottom && b.left>=pane.left && b.right<=pane.right
          && el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
      }),[step,width,height,'CTA clipped'].join(' '));
      if(h) await snap(step+'-'+width+'x'+height);
      await pane.evaluate(el=>{ for(const d of el.querySelectorAll('details'))d.open=true; el.scrollTop=el.scrollHeight; });
      assert.deepEqual(await check(),top);
      assert(await pane.evaluate(el=>el.lastElementChild.getBoundingClientRect().bottom<=document.querySelector('.outcome .actions').getBoundingClientRect().top+1));
      await pane.evaluate(el=>{ for(const d of el.querySelectorAll('details'))d.open=false; el.scrollTop=0; });
    }
   };
   await page.waitForSelector('#message.show',{state:'hidden'});
   await page.waitForTimeout(350);
   await checkFooter('talent');
   assert(!events.some(r=>r[2]==='pace_offer'));
   await action('again').tap();
   assert.equal((await state()).rapid,false);
   assert((await state()).energy>=5);
   assert.equal((await state()).towers[3].hp,1470);
   assert.match(await page.locator('.drop-note').innerText(),/攻城/);
   await action('card',0).tap();
   await field.tap({position:pos(.96)});
   await page.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle.units.some(u=>u.faction===window.__AZEROTH_DEBUG__.getState().faction));
   await page.waitForTimeout(3500);
   assert.equal(await page.locator('.arrow-lesson').count(),0);
   await settle(); assert.equal(await arrows(),startArrows+1);
   assert.equal(await action('guide-talents').count(),0);
   assert.equal(await invite.count(),0);
   assert.equal(await page.locator('.outcome .actions [data-action=again]').innerText(),'下一关');
   await page.waitForTimeout(350);
   await page.locator('[data-pvp=queue-next]').waitFor();
   await checkFooter('stage2');
   await snap('stage2-next');
   await action('again').tap();
   assert.equal((await state()).stage,3);
   assert.equal((await state()).rapid,false);
   assert((await state()).energy>=5);
   await page.evaluate(()=>window.__AZEROTH_DEBUG__.forceSettleBattle(false));
   assert.equal(await invite.count(),0);
   await action('home').tap();
   await page.waitForSelector('.bridge-mode');
   await checkPace();
   await snap('seals');
   await action('sigils').tap();
   assert((await state()).sigils);assert.equal((await state()).towers[3].hp,2100);
   await page.evaluate(()=>window.__AZEROTH_DEBUG__.startBattle({mode:'campaign',stage:1,ai:false}));
   await action('teach-deploy').tap();
   await action('arrow').tap();
   await page.waitForSelector('.drop-help');await snap('arrow');
   const c=await action('card',0).boundingBox(), f=await field.boundingBox();
   const before=(await state()).hand[0];
   await page.mouse.move(c.x+c.width/2,c.y+c.height/2);await page.mouse.down();
   await page.mouse.move(f.x+f.width*.72,f.y+f.height*.61,{steps:8});await page.mouse.up();
   assert.notEqual((await state()).hand[0],before);
   await page.waitForTimeout(3500);
   assert.equal(await page.locator('.arrow-lesson').count(),0);
   await page.evaluate(()=>window.__AZEROTH_DEBUG__.go('battle'));
   await page.waitForTimeout(6400);
   const kinds=events.map(row=>row[2]);
   assert(!kinds.includes('vote')&&!kinds.includes('reward'));
   for(const key of ['opening','no_elixir','hand_only','checkpoint','deploy','finish'])
     assert(kinds.includes(key),key);
   assert.equal(kinds.filter(k=>k==='hand_only').length,1);
   assert.equal(kinds.filter(k=>k==='bad_zone').length,0);
   assert.deepEqual(events.filter(r=>r[2]==='enter' && r[3].endsWith(':bad_zone')).map(r=>r.slice(3,5)),
     [[`unit:${h?136:244}:bad_zone`,'snap']]);
   assert.equal(kinds.filter(k=>k==='pace_offer').length,0);
   assert.equal(kinds.filter(k=>k==='pace_join').length,0);
   // Fresh trial in this offline-only context. The hero currently shown determines the faction.
   await page.evaluate(()=>localStorage.clear());
   await page.goto(base+'?hall=1&pace=quick');
   await page.locator('.leader-skill[data-value="'+(h?244:136)+'"]').tap();
   await page.locator('.show-nav button[data-value="144"]').tap();
   assert.equal(await action('preview-sortie').count(),0);
   await page.locator('.show-nav button[data-value="'+(h?136:244)+'"]').tap();
   const join=action('preview-sortie');
   for(const [width,height] of [[320,568],[568,320],[390,844]]){
    await page.setViewportSize({width,height}); await page.waitForTimeout(250);
    await snap('enlist'+width);
    assert(await join.evaluate(el=>{
     const r=el.getBoundingClientRect();
     return r.left>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }), 'preview enlist '+width);
   }
   await join.tap();
   const quick=await page.evaluate(()=>window.__AZEROTH_DEBUG__.getState());
   assert(quick.battle.rapid && quick.battle.stage===1 && quick.day.gift);
   assert.equal(quick.faction,side);
   assert.equal(quick.battle.hand[3],h?136:244);
   await action('card',0).tap();
   await field.tap({position:pos(.3)});
   await page.waitForSelector('.blocked-note');
   assert.match(await page.locator('.blocked-note').innerText(),/左塔/);
   await snap('left-lock');
   assert.equal((await state()).hand[0],quick.battle.hand[0]);
   await field.tap({position:{x:box.width*.96,y:box.height*.65}});
   assert.notEqual((await state()).hand[0],quick.battle.hand[0]);
   await page.waitForFunction(()=>document.querySelector('.drop-grid').hidden);
   await page.waitForTimeout(1200);
   assert(events.some(r=>r[2]==='start'&&r[3]==='rapid'));
   assert(events.some(r=>r[2]==='opening'&&r[3]==='v3'));
   // Isolated replay: use the opening single hero to compare the actual spawn with
   // the centre of the SVG preview. Invalid drops must preserve the selected hand.
   const cases=[
    ['locked',.28,.47,false],['left',.025,.68,true],['right',.975,.68,true],
    ['back',.50,.97,true],['bridge',.72,.52,true],['corner',.975,.97,true]
   ];
   const prior=events.filter(r=>r[2]==='start').length;
   for(const [label,u,v,valid] of cases){
    await page.evaluate(()=>window.__AZEROTH_DEBUG__.startBattle({mode:'campaign',stage:1,rapid:true,ai:false}));
    await page.waitForSelector('.hand [data-action=card]');
    const hero=h?136:244, slot=(await state()).hand.indexOf(hero);
    assert(slot>=0,label+' hero in opening hand');
    const card=await action('card',slot).boundingBox(), board=await field.boundingBox();
    await page.mouse.move(card.x+card.width/2,card.y+card.height/2);
    await page.mouse.down();
    await page.mouse.move(board.x+board.width*u,board.y+board.height*v,{steps:8});
    const aim=await page.locator('.aim').evaluate(svg=>{
     const {width,height}=svg.viewBox.baseVal, c=svg.querySelector('circle');
     return {color:svg.style.color,x:c.cx.baseVal.value-width/2,z:c.cy.baseVal.value-height/2,width};
    });
    const near=(a,b,eps=.002)=>assert(Math.abs(a-b)<eps,label+' '+a+' vs '+b);
    assert.equal(aim.color,valid?'rgb(115, 255, 223)':'rgb(255, 119, 85)',label);
    if(u<.10 || u>.90) near(aim.x,Math.sign(u-.5)*aim.width*.4);
    if(v>.90) near(aim.z,12.8);
    if(label==='bridge') near(aim.z,1.64);
    if(!valid) assert(aim.z<0);
    // Observe synchronously after the controller's pointerup handler, before
    // the next simulation tick can separate the hero and its companions.
    await page.evaluate(()=>{
     window.dropSnapshot=undefined;
     window.addEventListener('pointerup',()=>{
      window.dropSnapshot=window.__AZEROTH_DEBUG__.getState().battle;
     },{once:true});
    });
    await page.mouse.up();
    const after=await page.evaluate(()=>window.dropSnapshot), actor=after.units.find(a=>a.id===hero);
    if(valid){
     assert(actor,label+' did not spawn');
     near(actor.x,aim.x); near(actor.z,aim.z);
     assert.notEqual(after.hand[slot],hero);
     assert.equal(await page.locator('.blocked-note').count(),0);
    } else {
     assert(!actor);
     assert.equal(after.hand[slot],hero);
     await page.waitForSelector('.blocked-note');
     assert.match(await page.locator('.blocked-note').innerText(),/左塔/);
    }
   }
   await page.evaluate(()=>window.__AZEROTH_DEBUG__.go('battle'));
   await page.waitForTimeout(6400);
   // A previous deliberate lock can arrive with a later six-second flush.
   // Count by match, never by the wall time at which the batch arrives.
   const starts=events.filter(r=>r[2]==='start').slice(prior);
   assert.equal(new Set(starts.map(r=>r[6])).size,cases.length);
   assert.equal(starts.length,cases.length);
   for(const [i,[label,,,valid]] of cases.entries()){
    const rows=events.filter(r=>r[6]===starts[i][6]);
    assert.equal(rows.filter(r=>r[2]==='bad_zone').length,Number(!valid),label+' bad_zone');
    assert.equal(rows.some(r=>r[2]==='deploy'),valid,label+' deploy');
   }
   console.log('PASS',side,'5 green drops, 1 red lock, 1 bad_zone');
   assert.deepEqual(errors,[]);
   console.log('PASS',side,events.length);
  }catch(e){await snap('issue');console.log(errors,events.map(row=>row[2]));throw e}
  finally{await page.close()}
 }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
