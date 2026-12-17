// Run from the candidate root. No listener, fixture analytics, or network origin.
const { probePage, fixtureOrigin, fixtureURL, mountCandidate } = require('./probe.cjs');
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');

const dist = path.resolve(process.env.AF_BRIDGE_DIST || 'dist');
const out = process.env.AF_BRIDGE_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'frontlines-bridge-'));
const base = fixtureURL;
const sizes = [[390,844],[360,640],[320,568],[568,320],[1280,800]];
const evidence = [];
fs.mkdirSync(out, { recursive: true });
console.log('Settlement QA', out);

(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH,
    args: ['--use-gl=angle', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  });
  const errors = [];
  try {
    const page = await probePage(browser, {
      viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1.5,
      hasTouch: true, offline: true, reducedMotion: 'reduce', timezoneId: 'Asia/Shanghai',
    });
    page.setDefaultTimeout(12000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(origin => {
      if (location.origin !== origin) return;
      localStorage.setItem('af.stats.choice', 'off');
      sessionStorage.removeItem('af.stats.pending');
      const params = new URL(location.href).searchParams;
      const faction=params.get('side'), stage=Number(params.get('stage')), build=params.get('build');
      const deck=faction==='horde'?[103,104,114,136,144,122,101,150]:[204,206,203,244,144,247,201,240];
      const maxed=build!=='resources';
      const cards=Object.fromEntries(deck.map(id=>[id,{
        level:build==='empty'?14:1,mask:maxed?4095:0,shards:build==='empty'?0:15,owned:true,
      }]));
      const day=new Date(Date.now()+28800000).toISOString().slice(0,10);
      localStorage.setItem('azeroth.frontlines.v4', JSON.stringify({
        levelScale:15,faction,factionChosen:true,firstStep:'done',muted:true,introMatches:2,
        rapidSeen:!params.has('unseen'),arrowTaught:true,deployTaught:true,skyArrowCount:3,
        talentPoints:0,bounties:{[day]:Number(params.get('stars'))},
        [faction]:{stage,wins:stage-1,command:maxed?262143:0,deck,cards},
      }));
    }, fixtureOrigin);
    const verifyIsolation = await mountCandidate(page,dist);
    const api = () => page.evaluate(() => window.__AZEROTH_DEBUG__.getState());
    const action = name => page.locator('[data-action="'+name+'"]').first();
    const settle = win => page.evaluate(v=>window.__AZEROTH_DEBUG__.forceSettleBattle(v),win);
    const start = async (stage=1,mode='campaign',opts={})=>{
      await page.evaluate(o=>window.__AZEROTH_DEBUG__.startBattle(o),{mode,stage,seed:0,...opts});
      await page.waitForFunction(()=>window.__AZEROTH_DEBUG__.getState().battle?.phase==='combat');
    };
    const load=async(stage,stars=0,build='empty',extra='')=>{
      const side=[390,320,1280].includes(page.viewportSize().width)?'horde':'alliance';
      await page.goto(base+'?side='+side+'&stage='+stage+'&stars='+stars+'&build='+build+extra);
      await page.locator('.hub').waitFor();
      await page.locator('#boot-splash').waitFor({state:'detached'});
      assert.equal(await page.evaluate(()=>localStorage.getItem('af.stats.choice')),'off');
    };

    const deck=async()=>(await api()).deck;
    const guide=async(sel, tag, stage, rack=false)=>{
      const box=page.locator(sel);
      await box.waitFor();
      const cards=box.locator('[data-action=bond]');
      const count = rack || stage === 12 ? 5 : stage === 9 || stage === 10 ? 4 : 1;
      assert.equal(await cards.count(),count,tag);
      assert.equal(await box.locator('button[data-action=art-open]').count(),rack ? count : 0,tag);
      const reveal = async () => {
        const closed=box.locator('details.bond-library:not([open]) > summary');
        if(await closed.count()) await closed.tap();
      };
      const capture=async(label)=>{
        await reveal();
        await box.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        await page.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame)});
        const medals=await cards.evaluateAll(async nodes=>Promise.all(nodes.map(async button=>{
          const faces=[...button.querySelectorAll('[data-medal]')];
          await Promise.all(faces.map(img=>img.decode()));
          const names=[...button.querySelectorAll('.bond-names span')];
          const link=button.closest('.bond-preset')?.querySelector('[data-action=art-open]');
          return (faces.length===3 && names.length===3 &&
            (!link || link.dataset.value===faces[0].dataset.medal) &&
            faces.every(img=>img.naturalWidth===384 && img.naturalHeight===384 &&
              img.src.endsWith('/retina/'+img.dataset.medal+([151,251].includes(+img.dataset.medal)?'-card':'')+
                '.webp?v='+([227,235].includes(+img.dataset.medal)?37:[151,253].includes(+img.dataset.medal)?34:[152,153,251,252].includes(+img.dataset.medal)?33:29))) &&
            names.every(n=>n.textContent.trim() && n.offsetWidth && n.offsetHeight && n.scrollWidth<=n.clientWidth+1));
        })));
        assert(medals.every(Boolean),tag+' missing bond face or label');
        const {width,height}=page.viewportSize();
        const key=label+'-'+width+'x'+height;
        const results=await box.evaluate(el=>{
          const nodes=[...el.querySelectorAll('button')];
          const rect=nodes.map(button=>button.getBoundingClientRect());
          return {overflow:Math.max(...[el,...el.querySelectorAll('*')].map(e=>e.clientWidth?e.scrollWidth-e.clientWidth:0)),
            doc:document.documentElement.scrollWidth-innerWidth,
            gaps:rect.flatMap((r,i)=>rect.slice(i+1).map(o=>Math.max(o.top-r.bottom,r.top-o.bottom,o.left-r.right,r.left-o.right))),
            bounds:rect.map(r=>[r.x,r.y,r.width,r.height].map(Math.round))};
        });
        evidence.push({key,...results});
        const frame=await page.screenshot({path:path.join(out,key+'.png')});
        assert.equal(frame.readUInt32BE(16),width*1.5);
        assert.equal(frame.readUInt32BE(20),height*1.5);
        assert(results.gaps.every(n=>n>=7.99) && results.doc<=1 && results.overflow<=1,JSON.stringify(evidence.at(-1)));
      };
      const before=await deck();
      await capture(tag);
      for(let i=0;i<count;i++){
        await reveal();
        const card=cards.nth(i);
        const val=Number(await card.getAttribute('data-value'));
        assert.equal(val,count===1 ? (stage===11 ? 4 : stage-5) : i);
        if(await card.isDisabled())continue;
        await card.tap();
        await box.locator('[data-action=bond-undo]').waitFor();
        const after=await deck();
        assert.equal(new Set(after).size,8); assert.notDeepEqual(after,before);
        assert.equal(await card.getAttribute('aria-pressed'),'true');
        if(i===0)await capture(tag+'-equipped');
        await box.locator('[data-action=bond-undo]').tap();
        assert.deepEqual(await deck(),before);
      }
      if(count>=4 && !rack) {
        await reveal();
        await cards.nth(0).tap();
        const first=await deck();
        await reveal();
        await cards.nth(count-1).tap();
        assert.notDeepEqual(await deck(),first);
        await box.locator('[data-action=bond-undo]').tap();
        assert.deepEqual(await deck(),first);
      }
      console.log('PASS',tag,page.viewportSize().width);
    };
    const audit=async(selector,children,tag)=>{
      const box=page.locator(selector).first();
      await box.waitFor();
      const {width,height}=page.viewportSize();
      const key=tag+'-'+width+'x'+height;
      await page.evaluate(async()=>{await document.fonts.ready; await new Promise(requestAnimationFrame);});
      const state=await box.evaluate((el,sel)=>{
        const nodes=[...el.querySelectorAll(sel)].filter(e=>e.getClientRects().length);
        const rect=nodes.map(e=>e.getBoundingClientRect());
        const gaps=rect.flatMap((a,i)=>rect.slice(i+1).map(b=>
          Math.max(b.top-a.bottom,a.top-b.bottom,b.left-a.right,a.left-b.right)));
        const overflow=Math.max(...[el,...nodes].map(e=>e.scrollWidth-e.clientWidth));
        const doc=document.documentElement.scrollWidth-innerWidth;
        const bounds=rect.map(r=>[r.x,r.y,r.width,r.height]);
        return {gaps,overflow,doc,bounds};
      },children);
      evidence.push({key,...state});
      await page.screenshot({path:path.join(out,key+'.png')});
      assert(state.doc<=1 && state.overflow<=1 && state.gaps.every(n=>n>=7.99),JSON.stringify(evidence.at(-1)));
      return state;
    };
    const rotations=async(stage)=>{
      const cards=[], names=[];
      for(let i=0;i<6;i++){
        await action('autoDeck').tap();
        const ids=await deck(), message=await page.locator('.deck-notice').innerText();
        const selected=page.locator('.bond-rack .bond-choice.active[aria-pressed=true]');
        assert.equal(new Set(ids).size,8);
        assert(message.includes('均费') && message.includes('切换流派'),message);
        assert.equal(await selected.count(),i===4?0:1);
        if(i===4) assert(message.includes('双红'));
        else {
          const name=(await selected.locator('strong').innerText()).split('均费')[0].trim();
          assert(message.includes(name),message);
          if(!i && stage<=8)assert.equal(Number(await selected.getAttribute('data-value')),stage-5);
          names.push(name);
        }
        cards.push(ids.slice().sort().join());
        if(!i||i===4)await audit('.deck-panel',':scope > .deck-notice,:scope > .forge-bar,:scope > .bond-rack,:scope > .deck-row','auto'+i);
      }
      assert.equal(new Set(cards).size,5);assert.equal(cards[0],cards[5]);assert.equal(new Set(names).size,4);
    };
    for(const [width,height] of sizes){
      await page.setViewportSize({width,height});
      const stage=[5,6,7,8,5][sizes.findIndex(s=>s[0]===width)];
      await load(stage,0,'resources');
      const hub=await audit('.hub .arena-column',':scope > *','entry'+stage);
      const [campaign,guideRect,network,modes]=hub.bounds;
      const beside=network[0]>=campaign[0]+campaign[2];
      assert(campaign[1]+campaign[3]+7.99<=guideRect[1]);
      if(beside) assert(campaign[0]+campaign[2]+7.99<=network[0]);
      else assert(guideRect[1]+guideRect[3]+7.99<=network[1]);
      assert(Math.max(guideRect[1]+guideRect[3],network[1]+network[3])+7.99<=modes[1]);
      await guide('.hub .bond-guide','hub'+stage,stage);
      await page.locator('[data-action=tab][data-value=deck]').tap();
      await rotations(stage);
      await load(stage,0,'resources');
      await page.locator('[data-action=tab][data-value=deck]').tap();
      await guide('.bond-rack','deck',stage,true);
      await start(stage-1); await settle(true);
      await guide('.outcome .bond-guide','win'+(stage-1),stage);
      await page.locator('.outcome .bond-guide [data-action=bond]').first().tap();
      await action('again').tap();
      assert.equal((await api()).battle.stageNumber,stage);
      await page.waitForFunction(()=>document.querySelector('#guide')?.textContent==='首张放塔后');
      await page.screenshot({path:path.join(out,'lesson-start-'+width+'.png')});
      const opening=(await deck()).slice(0,2);
      const play=slot=>page.waitForFunction(slot=>window.__AZEROTH_DEBUG__.deploy(slot,4,9),slot,{timeout:25000,polling:100});
      await play(0);
      const banner=page.locator('.bond-salute');
      assert.equal(await banner.count(),0);
      await play(1);
      await banner.waitFor();
      const scene=await banner.evaluate(async el=>{
        const faces=[...el.querySelectorAll('[data-medal]')];
        await Promise.all(faces.map(img=>img.decode()));
        const b=el.getBoundingClientRect();
        return {ids:faces.map(img=>+img.dataset.medal).sort(),
          pass:faces.every(img=>img.naturalWidth===384) && getComputedStyle(el).pointerEvents==='none' &&
            b.left>=0 && b.right<=innerWidth && b.top>=0 && b.bottom<innerHeight/2 &&
            el.scrollWidth<=el.clientWidth+1};
      });
      assert(scene.pass); assert.deepEqual(scene.ids,opening.sort());
      await page.screenshot({path:path.join(out,'salute-'+width+'.png')});
      await banner.waitFor({state:'detached'});
      await settle(false);
      assert.equal(await page.locator('.outcome .bond-guide').count(),1);
      await load(stage,0,'resources');await start(stage);await settle(false);
      await guide('.outcome .bond-guide','loss'+stage,stage);
      const exam=width===390||width===844?10:9;
      await load(exam,0,'resources');await guide('.hub .bond-guide','exam'+exam,exam);
      // The hub just undid a switch to the first preset. Start the victory flow with a fresh deck.
      await load(exam-1,0,'resources');await start(exam-1);await settle(true);
      await guide('.outcome .bond-guide','exam-win'+(exam-1),exam);
      await load(exam,0,'resources');await start(exam);await settle(false);
      await guide('.outcome .bond-guide','exam-loss'+exam,exam);
      for(const finale of [11,12]){
        await load(finale,0,'resources');
        await guide('.hub .bond-guide','finale'+finale,finale);
      }
      for(let n=5;n<=12;n++)for(const won of [true,false]){
        await load(n,0,'resources');await start(n);await settle(won);
        const result=page.locator('.outcome');
        await result.waitFor();
        assert.equal(await result.locator('.bond-guide').count(),1);
        if(n===12 && won) assert.equal(await result.locator('.bond-matrix .bond-choice').count(),5);
        await audit('.outcome .actions',':scope > button',(won?'success':'defeat')+n);
        const visible=await result.locator('.actions button').evaluateAll(nodes=>nodes.filter(e=>e.getClientRects().length).every(e=>{
          const b=e.getBoundingClientRect(), hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
          return b.y>=0 && b.bottom<=innerHeight+.5 && e.contains(hit);
        }));
        assert(visible,'inaccessible actions '+width+' '+n+' '+won);
        await verifyIsolation();
      }
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',evidence.length,'views · no analytics');
  } finally {
    fs.writeFileSync(path.join(out,'views.json'),JSON.stringify({dpr:1.5,errors,evidence},null,2));
    await browser.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1});
