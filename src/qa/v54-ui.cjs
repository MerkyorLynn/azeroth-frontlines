'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const {probePage,mountCandidate,fixtureOrigin,fixtureURL} = require('./probe.cjs');
assert(!process.env.AF_PVP_URL && !process.env.AF_PVP_DIST,'V54 runs only on local builds');
const {withServer,client,openLobby,phase,report:network} = require('./v39-pvp-ui.cjs');

const out = path.resolve(process.env.AF_QA_OUT || 'artifacts/qa','v54');
const shots = path.join(out,'shots');
fs.mkdirSync(shots,{recursive:true});
const key = 'azeroth.frontlines.v4';
const portals = [[1024,576],[1120,630]];
const sizes = [...portals,[1440,900],[390,844],[360,740],[844,390]];
const report = {passed:false,views:[],pvp:[],carry:{},errors:[]};
const action = name=>'[data-action="'+name+'"]';
const ready = async page=>{
  await page.locator('#boot-splash').waitFor({state:'detached'});
  await page.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  });
};
const shot = (p,label)=>p.screenshot({path:path.join(shots,label+'.png'),animations:'disabled'});
function profile(stage) {
  return {faction:'alliance',factionChosen:true,firstStep:'done',levelScale:15,muted:true,
    arenaPoints:450,talentPoints:18,introMatches:2,
    alliance:{stage,wins:stage-1,matches:stage-1,starterBondGranted:true,deck:[245,240,226,244,246,201,203,206]},
    horde:{stage:3,matches:3,wins:2}};
}
async function isolated(browser,[width,height]) {
  const page=await probePage(browser,{viewport:{width,height},deviceScaleFactor:1.5,
    reducedMotion:'reduce',hasTouch:width<900});
  page.setDefaultTimeout(12000);
  page.context().on('weberror',e=>report.errors.push(e.error().stack));
  return page;
}
function visible(r,[width,height]) {
  assert(r && r.width>0 && r.height>0 && r.left>=-.1 && r.top>=-.1 &&
    r.right<=width+.1 && r.bottom<=height+.1,JSON.stringify({r,width,height}));
}
const overlaps=(a,b)=>a.right>b.left && b.right>a.left && a.bottom>b.top && b.bottom>a.top;
async function boxes(p,selectors) {
  return p.evaluate(list=>Object.fromEntries(list.map(sel=>{
    const el=document.querySelector(sel);
    if(!el) throw Error('Missing '+sel);
    return [sel,el.getBoundingClientRect().toJSON()];
  })),selectors);
}

async function hub(page,view,stage) {
  const {size,portal}=view, label=size.join('x')+'-hub-'+stage;
  await page.evaluate(([k,v])=>localStorage.setItem(k,JSON.stringify(v)),[key,profile(stage)]);
  await page.reload();
  await page.locator('.hub').waitFor();
  await ready(page);
  const selectors=['.feature','.bond-guide','.net-entry','.modes','.supplies','.page','.home > nav'];
  const rects=await boxes(page,selectors);
  const measure=await page.evaluate(()=>{
    const q=s=>document.querySelector(s), pane=q('.page'), side=q('.supplies');
    const net=q('.net-entry'), mark=q('.net-entry [data-pvp=open]');
    const bottom=el=>el.getBoundingClientRect().bottom;
    const before=[bottom(net),bottom(mark)];
    const overflow=['.feature','.net-entry','.modes','.supplies','.page','.home > header']
      .filter(s=>q(s).scrollWidth>q(s).clientWidth);
    const hidden=[...document.querySelectorAll('.net-entry button,.modes button')].filter(el=>{
      const r=el.getBoundingClientRect();
      return !el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }).map(e=>e.textContent);
    const scroll=[pane.scrollHeight-pane.clientHeight,side.scrollHeight-side.clientHeight];
    const update=document.createElement('button');
    update.className='update-pill';
    update.innerHTML='<strong>✦ 发现线上新版本</strong><small>当前进度已自动保存 · 点此无缝刷新 ›</small>';
    side.insertBefore(update,q('.dispatch-entry'));
    const delta=[bottom(net)-before[0],bottom(mark)-before[1]];
    return {before,delta,overflow,hidden,scroll};
  });
  view.hubs.push({stage,rects,...measure});
  assert.deepEqual(measure.delta,[0,0],label+' V53');
  if(portal) {
    assert.deepEqual(measure.overflow,[],label);
    assert.deepEqual(measure.hidden,[],label);
    assert.deepEqual(measure.scroll,[0,0],label);
    for(const r of Object.values(rects)) visible(r,size);
    for(const s of ['.net-entry','.modes','.supplies']) assert(rects[s].bottom<=rects['.home > nav'].top);
    await shot(page,label+'-update');
  }
  await page.locator('.supplies > .update-pill').evaluate(el=>el.remove());
  await shot(page,label);
}

async function field(page,view) {
  const {size,portal}=view;
  await page.evaluate(k=>localStorage.removeItem(k),key);
  await page.goto(fixtureURL+'?autostart=1&faction=alliance');
  await page.locator('.deploy-target').waitFor();
  await page.waitForFunction(()=>document.querySelectorAll('.tower-life').length===6);
  await ready(page);
  const selectors=['#field','.console','.battle-hud','.hand','.upcoming','.battle-tools',
    '.elixir','#arrow','#energy','#timer','.drop-note','.territory-home','.territory-away',
    '.deploy-target','.drop-path .finger',...[0,1,2,3].map(i=>'.hand [data-value="'+i+'"]')];
  for(let step=1;step<=2;step++) {
    await page.locator('#field[data-deploy-step="'+step+'"]').waitFor();
    await page.locator('.hand .suggested').waitFor();
    await ready(page);
    const rects=await boxes(page,selectors);
    const field=rects['#field'], tray=rects['.console'], ring=rects['.deploy-target'];
    const ratio=field.width*field.height/(209*314);
    const guide=await page.evaluate(()=>{
      const rect=el=>el.getBoundingClientRect().toJSON();
      const path=document.querySelector('.drop-path .stroke');
      const points=Array.from({length:51},(_,i)=>{
        const {x,y}=path.getPointAtLength(path.getTotalLength()*i/50).matrixTransform(path.getScreenCTM());
        return [x,y];
      });
      const storm=document.querySelector('.storm-tools');
      return {towers:[...document.querySelectorAll('.tower-life')].map(rect),points,
        storm:storm && rect(storm),card:rect(document.querySelector('.hand .suggested'))};
    });
    view.field.push({step,rects,ratio,...guide});
    assert(!guide.towers.some(t=>overlaps(ring,t)),size.join('x')+' target overlaps tower');
    if(portal) {
      assert(field.right<=tray.left && field.width>=340 && field.height>=510 && ratio>=2.6);
      for(const r of Object.values(rects)) visible(r,size);
      const hud=rects['.battle-hud'];
      assert(hud.bottom<=tray.top && hud.left>=field.right);
      if(guide.storm) {
        visible(guide.storm,size);
        assert(!overlaps(guide.storm,hud));
      }
      for(const s of ['.deploy-target','.territory-home','.territory-away','.drop-note','.drop-path .finger']) {
        assert(!guide.towers.some(t=>overlaps(rects[s],t)),s+' overlaps tower');
        assert(!overlaps(rects[s],rects['.hand']),s+' overlaps hand');
      }
      const [x,y]=guide.points[0], [tx,ty]=guide.points.at(-1);
      assert(Math.abs(x-guide.card.x-guide.card.width/2)<2 && Math.abs(y-guide.card.top)<16);
      assert(Math.hypot(tx-ring.x-ring.width/2,ty-ring.y-ring.height/2)<=ring.width/2);
      for(const [x,y] of guide.points) {
        for(const t of [...guide.towers,rects['.hand']]) assert(x<t.left || x>t.right || y<t.top || y>t.bottom);
      }
    }
    await shot(page,size.join('x')+'-field-'+step);
    await page.locator('.hand .suggested').click();
    await page.locator('.deploy-target.ready').waitFor();
    if(portal) {
      const target=await boxes(page,['.deploy-target span','.deploy-target']);
      for(const r of Object.values(target)) {
        visible(r,size);
        assert(!guide.towers.some(t=>overlaps(r,t)));
      }
      await shot(page,size.join('x')+'-selected-'+step);
    }
    await page.mouse.click(ring.x+ring.width/2,ring.y+ring.height/2);
  }
  await page.locator('.deploy-target').waitFor({state:'detached'});
  if(portal) assert(view.field[1].rects['.deploy-target'].y>view.field[0].rects['.deploy-target'].y);
}

async function geometry(browser,size) {
  const page=await isolated(browser,size);
  const check=await mountCandidate(page);
  const view={size,portal:portals.includes(size),hubs:[],field:[]};
  report.views.push(view);
  try {
    await page.goto(fixtureURL);
    await page.locator('.hall').waitFor();
    await ready(page);
    assert.equal(await page.locator(action('popout-carry')).count(),0);
    if(view.portal) {
      await shot(page,size.join('x')+'-hall');
      const full=page.locator(action('fullscreen'));
      await full.click();
      await page.waitForFunction(()=>!!document.fullscreenElement);
      await full.click();
      await page.waitForFunction(()=>!document.fullscreenElement);
    }
    for(const stage of [5,100]) await hub(page,view,stage);
    await field(page,view);
    await check();
    console.log('PASS',size.join('x'),'field',view.field[0].rects['#field'].width,view.field[0].rects['#field'].height,'update deltas',view.hubs.map(h=>h.delta));
  } finally { await page.context().close(); }
}

async function spar(browser,home,size) {
  const view={size,clients:{},shots:[]};
  const a=await client(browser,home,view,'host',true);
  try {
    await a.enter();
    await openLobby(a);
    await a.press('create');
    await phase(a,'room');
    await a.press('room-spar');
    assert((await phase(a,'battle',40000)).friendWarm);
    await a.press('emotes');
    await a.page.locator('.net-shouts:visible').waitFor();
    const layout=await boxes(a.page,['.pvp-field','.net-duel header','.rtt','.net-duel footer',
      '.net-strip','.net-hand','.net-pool','.net-shouts','[data-pvp=emotes]']);
    for(const r of Object.values(layout)) visible(r,size);
    for(const s of ['.net-duel header','.net-duel footer','.net-shouts']) assert(layout[s].left>=layout['.pvp-field'].right);
    assert(!overlaps(layout['.net-shouts'],layout['.net-hand']));
    assert(!overlaps(layout['.rtt'],layout['.net-strip']));
    await shot(a.page,size.join('x')+'-pvp');
    await a.press('emote');
    report.pvp.push({size,layout});
    console.log('PASS loopback sparring',size.join('x'));
  } finally { await a.finish(); }
}

async function run() {
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-background-networking','--use-gl=angle']});
  try {
    for(const size of sizes) await geometry(browser,size);
    await transfer(browser);
    await withServer(async home=>{ for(const size of portals) await spar(browser,home,size); });
    assert.deepEqual(network.errors,[]);
    assert.deepEqual(report.errors,[]);
    report.passed=true;
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(out,'ui.json'),JSON.stringify(report,null,2));
  }
}

async function transfer(browser) {
  // A cross-site document, not a fake window.top or a mocked popup. The
  // context route also serves the very first navigation of the new tab.
  const host='https://portal.invalid/';
  const game=fixtureOrigin+'/game/';
  const size=portals[0];
  const contexts=[];
  const setup=async (save,frameOnly=false)=>{
    const page=await isolated(browser,size);
    const context=page.context();
    contexts.push(context);
    await context.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin+'/'===host && url.pathname==='/')
        return route.fulfill({contentType:'text/html',body:`<!doctype html><style>body{margin:0}iframe{display:block;border:0}</style><iframe width="1024" height="576" allowfullscreen src="${game}"></iframe>`});
      const sub=url.pathname.slice('/game/'.length);
      if(url.origin===fixtureOrigin && url.pathname.startsWith('/game/')) {
        if(sub==='pvp') return route.fulfill({json:{online:0,waiting:0,playing:0}});
        if(!sub || sub.startsWith('assets/')) return route.fulfill({path:path.resolve('dist',sub||'index.html')});
      }
      report.errors.push('blocked '+url.pathname);
      return route.abort();
    });
    await context.addInitScript(({game,key,save,frameOnly})=>{
      if(location.origin!==new URL(game).origin) return;
      window.initialURL=location.href;
      localStorage.setItem('af.stats.choice','off');
      if(save && (!frameOnly || self!==top) && !localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify(save));
      window.emptyAtBoot=localStorage.getItem(key)===null;
      // Avoid touching the workstation clipboard. Exercise success and denial.
      Object.defineProperty(navigator,'clipboard',{value:{async writeText(code) {
        if(window.denyCopy) throw new Error('denied');
        window.copied=code;
      }}});
      const replace=history.replaceState.bind(history);
      window.cleanups=0;
      history.replaceState=(...args)=>{
        if(location.hash.startsWith('#carry=')) window.cleanups++;
        return replace(...args);
      };
    },{game,key,save,frameOnly});
    return page;
  };
  const read=p=>p.evaluate(k=>localStorage.getItem(k),key);
  const assertSame=async(p,value)=>assert.equal((await read(p))===value,true,'full v4 byte equality');
  const checkURL=async(p,query='')=>{
    const state=await p.evaluate(()=>[location.href,window.cleanups]);
    assert.deepEqual(state,[game+query,1]);
  };
  try {
    const outer=await setup(profile(5),true);
    await outer.goto(host);
    const frame=outer.frames().find(f=>f.url().startsWith(game));
    assert(frame && await frame.evaluate(()=>self!==top && innerWidth===1024 && innerHeight===576));
    await frame.locator('.supplies .popout').waitFor();
    await ready(frame);
    await frame.locator(action('fullscreen')).click();
    await frame.waitForFunction(()=>!!document.fullscreenElement);
    await frame.locator(action('fullscreen')).click();
    await frame.waitForFunction(()=>!document.fullscreenElement);
    await frame.locator('[data-action=launch][data-value=campaign]').click();
    await frame.locator('#field canvas').first().waitFor();
    await frame.evaluate(()=>{
      const debug=window.__AZEROTH_DEBUG__;
      debug.forceSettleBattle(true);
      debug.go('battle');
    });
    await ready(frame);
    const source=await read(frame);
    const incoming=JSON.parse(source);
    assert.equal(incoming.alliance.stage,6);
    assert.equal(incoming.history.length,1);
    await shot(outer,'iframe-hub');
    const [popup]=await Promise.all([outer.context().waitForEvent('page'),frame.locator(action('popout-carry')).click()]);
    await popup.locator('.hub').waitFor();
    await ready(popup);
    const url=await popup.evaluate(()=>window.initialURL);
    assert(url.startsWith(game+'#carry=AF4Z.'));
    assert(await popup.evaluate(()=>opener===null));
    await checkURL(popup);
    await assertSame(popup,source);
    report.carry={sourceStage:6,sourceBytes:Buffer.byteLength(source),codeLength:new URL(url).hash.length-7,
      noopener:true,realPopup:true,popupInitiallyEmpty:await popup.evaluate(()=>window.emptyAtBoot)};
    await popup.close();

    const fresh=await setup();
    await fresh.goto(url);
    await fresh.locator('.hub').waitFor();
    await ready(fresh);
    assert.equal(await fresh.evaluate(()=>window.emptyAtBoot),true);
    await checkURL(fresh);
    await assertSame(fresh,source);
    assert.equal(await fresh.locator('.save-confirm,.popout').count(),0);
    await shot(fresh,'carry-new');
    await fresh.reload();
    await ready(fresh);
    assert.equal(await fresh.evaluate(()=>window.cleanups),0);
    await assertSame(fresh,source);
    report.carry.blankAndRefresh=true;
    const current=await setup(profile(100));
    await current.goto(game);
    await ready(current);
    const high=await read(current);
    const query='?source=test';
    const link=game+query+new URL(url).hash;
    const conflict=async page=>{
      await page.locator('.save-confirm').waitFor();
      assert.match(await page.locator('.save-confirm').innerText(),/当前设备存档[\s\S]*100 关[\s\S]*携入存档[\s\S]*6 关/);
      await assertSame(page,high);
    };
    for (const keep of [true,false]) {
      if (!keep) await current.goto(game);
      await current.goto(link);
      await ready(current);
      await conflict(current);
      await checkURL(current,query);
      if (keep) await shot(current,'carry-compare');
      await current.locator(action(keep?'keep-save':'confirm-import')).click();
      await current.locator('.save-confirm').waitFor({state:'detached'});
      await assertSame(current,keep?high:source);
    }
    report.carry.keptHigh=report.carry.confirmedOverwrite=true;
    await current.goto(game);
    await current.goto(link);
    await ready(current);
    await checkURL(current,query);
    await assertSame(current,source);
    assert.equal(await current.locator('.save-confirm').count(),0);
    report.carry.identical=true;

    await frame.locator('.records-btn').click();
    await frame.locator('.save-panel .popout').waitFor();
    await frame.locator(action('export-save')).click();
    await frame.waitForFunction(()=>!!window.copied);
    const copied=await frame.evaluate(()=>window.copied);
    assert.equal(copied,await frame.locator('#save-code').inputValue());
    await frame.evaluate(()=>{window.denyCopy=true});
    await frame.locator('#save-code').fill('');
    await frame.locator(action('export-save')).click();
    await frame.waitForFunction(()=>{
      const el=document.querySelector('#save-code');
      return document.activeElement===el && el.value.length && !el.selectionStart && el.selectionEnd===el.value.length;
    });
    await shot(outer,'records-export');
    const recipient=await setup(JSON.parse(high));
    await recipient.goto(game);
    await ready(recipient);
    await recipient.locator('.records-btn').click();
    await recipient.locator('#save-code').fill(copied.slice(0,-1)+'!');
    await recipient.locator(action('import-save')).click();
    await recipient.locator('#message',{hasText:'存档码无效'}).waitFor();
    await assertSame(recipient,high);
    await recipient.locator('#save-code').fill(copied);
    await recipient.locator(action('import-save')).click();
    await conflict(recipient);
    await recipient.locator(action('keep-save')).click();
    await assertSame(recipient,high);
    assert(await recipient.locator(action('import-save')).evaluate(el=>document.activeElement===el));
    await recipient.locator(action('import-save')).click();
    await conflict(recipient);
    await recipient.locator(action('confirm-import')).click();
    await recipient.locator('.hub').waitFor();
    await assertSame(recipient,source);
    report.carry.records=report.carry.clipboardFallback=report.carry.corruptRejected=true;
    await recipient.goto(game+'?bad=1#carry=broken');
    await ready(recipient);
    await checkURL(recipient,'?bad=1');
    await assertSame(recipient,source);
    console.log('PASS real iframe, popup, blank, identical, keep, overwrite, records, invalid and fallback',report.carry);
  } finally { for(const context of contexts) await context.close(); }
}

run().catch(error=>{console.error(error); process.exitCode=1;});
