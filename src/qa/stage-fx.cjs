const { probePage, fixtureURL, mountCandidate } = require('./probe.cjs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

const range = first => Array.from({length:54}, (_,i)=>first+i);
const roster = [...range(101),...range(201)];
const keyframes = { 235:320,234:380,138:420,242:480,134:280,238:350,228:390,222:410,253:410,114:460,221:290,250:300 };
const selected = process.env.AF_STAGE_IDS?.split(',').map(Number);
const ids = selected ?? roster;

async function check(browser, dir, id, width=1280, height=800) {
  const page=await probePage(browser, { offline:true, viewport:{width,height}, deviceScaleFactor:2 });
  const isolated=await mountCandidate(page);
  const errors=[];
  page.on('pageerror', e=>errors.push(e.message));
  page.on('response', r=>{if(r.status()>=400) errors.push(r.url());});
  page.setDefaultTimeout(8500);
  const label=id+'-'+width+'x'+height;
  try {
    await page.addInitScript(()=>{
      const start=new MutationObserver(()=>{
        const stage=document.querySelector('.showcase-body');
        if(!stage || stage.querySelector('[data-local=cast]')?.disabled) return;
        window.readyAt ??= performance.now();
        if(stage.dataset.phase==='cast'){
          window.intervalMs=performance.now()-window.readyAt;
          start.disconnect();
          // The host can be busy saving a different high-DPI frame. Latch
          // the first cast here before the stage starts its next loop.
          setTimeout(()=>{
            stage.querySelector('[data-local=pause]').click();
            window.firstHeld=true;
          },560);
        }
      });
      start.observe(document,{attributes:true,subtree:true,attributeFilter:['disabled','data-phase']});
    });
    await page.goto(fixtureURL+'?showcase='+id,{waitUntil:'domcontentloaded',timeout:30000});
    const stage=page.locator('.showcase-body'), fire=page.locator('[data-local=cast]');
    await page.waitForSelector('.showcase-body[data-phase=cast][data-cast-fx]',{timeout:30000});
    await page.waitForFunction(()=>window.firstHeld);
    const m=await stage.evaluate(el=>{
      const box=el.getBoundingClientRect();
      const inside=b=>b.left>=box.left-1 && b.right<=box.right+1 && b.top>=box.top-1 && b.bottom<=box.bottom+1;
      const buttons=[...el.querySelectorAll('footer button')];
      const bounds=buttons.map(b=>b.getBoundingClientRect());
      const bundle=document.querySelector('script[type=module][src]')?.src.split('/').pop();
      return {...el.dataset,bundle,ms:window.intervalMs,title:el.querySelector('.show-beat').textContent,
        fit:inside(el.querySelector('.show-beat').getBoundingClientRect()) &&
          bounds.every((b,i)=>inside(b) && b.width>0 && (!i || b.left>=bounds[i-1].right-.5) &&
            buttons[i].scrollWidth<=buttons[i].clientWidth+1)};
    });
    // Lock the requested frame in the page. Capturing a 2x PNG may take
    // longer than a whole spell, particularly while another tab compiles.
    await fire.evaluate((button,delay)=>{
      button.addEventListener('click',()=>{
        const start=performance.now();
        const stop=()=>{
          if(performance.now()-start<delay) return requestAnimationFrame(stop);
          document.querySelector('[data-local=pause]').click();
          window.frozenAt=performance.now()-start;
        };
        requestAnimationFrame(stop);
      },{once:true});
    },keyframes[id] ?? 310);
    await fire.click();
    await page.waitForFunction(()=>window.frozenAt>0);
    const manual=await stage.evaluate(el=>({...el.dataset,frameMs:window.frozenAt}));
    await page.screenshot({ timeout:30000, path:path.join(dir,label+'.png') });
    await isolated();
    const result={id,width,height,...m,manual:manual.castAt,manualCount:manual.casts,manualSignature:manual.signature,manualFx:manual.castFx,frameMs:manual.frameMs,errors};
    await fs.writeFile(path.join(dir,label+'.json'),JSON.stringify(result));
    const detail=JSON.stringify(result);
    assert.equal(m.phase,'cast',detail);
    assert.equal(+m.signature,id,detail);
    assert.equal(+m.casts,1,detail);
    assert.ok(+m.basicAt>0 && +m.basicAt<=.65 && +m.castAt>+m.basicAt && +m.castAt<=1.8 && m.ms<=2300,detail);
    assert.ok(+m.basicFx>0 && +m.castFx>=+m.basicFx+8 && +m.castFx>=+m.basicFx*1.3,detail);
    assert.ok(m.title.startsWith('大招 · ') && m.fit,detail);
    assert.ok(+manual.casts===2 && +manual.signature===id && +manual.castAt<=.017 && manual.phase==='cast' && +manual.castFx>0,detail);
    assert.deepEqual(errors,[]);
    console.log('OK',label,(+m.castAt).toFixed(3),m.basicFx,m.castFx,Math.round(m.ms));
    return result;
  } finally { await page.close(); }
}
async function run(){
  const dir=process.env.AF_STAGE_OUT || await fs.mkdtemp(path.join(os.tmpdir(),'stage-fx-'));
  await fs.mkdir(dir,{recursive:true});
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--use-gl=angle','--disable-background-networking']});
  const rows=[],errors=[],attempts=[];
  const cases=ids.map(id=>[id]);
  if (!selected) cases.unshift([235,320,568],[234,390,844],[242,568,320],[151,844,390],[145,375,600]);
  try{
    console.log('Stage effects',dir,'PID',process.pid);
    // One page at a time by default. Permit two independent contexts on a QA host;
    // keep the report ordered by card, never by completion time.
    const failed = [];
    let next=0;
    async function worker() {
      while(next < cases.length) {
        const i=next++, test=cases[i];
        try { rows[i]=await check(browser,dir,...test); }
        catch(e) { attempts.push([test,e.message]);failed.push([i,test]); console.error('First run',test,e.message); }
      }
    }
    const jobs = process.env.AF_STAGE_JOBS==='2' ? 2 : 1;
    await Promise.all(Array.from({length:jobs}, worker));
    for(const [i,test] of failed) {
      try { rows[i]=await check(browser,dir,...test); }
      catch(e) { errors.push([test,e.message]);console.error('FAIL',test,e.message); }
    }
  }finally{await browser.close();}
  const report={rows,errors,attempts};
  await fs.writeFile(path.join(dir,'report.json'),JSON.stringify(report,null,2));
  assert.equal(errors.length,0,'Inspect '+path.join(dir,'report.json'));
  if(!selected) {
    assert.deepEqual(rows.filter(x=>x.width===1280).map(x=>x.id),roster);
    assert.equal(new Set(rows.map(x=>x.bundle)).size,1);
    assert.ok(rows.every(x=>x.bundle));
    assert.equal(rows.length,113);
  }
  console.log('PASS',ids.length,'cards',rows.length,'views');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
