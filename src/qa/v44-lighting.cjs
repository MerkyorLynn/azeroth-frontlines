'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {chromium} = require('playwright');
const {PNG} = require('pngjs');
const {mountCandidate,probePage,fixtureURL} = require('./probe.cjs');
const folder = path.join(process.env.AF_QA_OUT || fs.mkdtempSync(path.join(os.tmpdir(),'af-light-')), 'v44');
const cases = [
  [151,'fire','烈焰','#ff9664'], [244,'frost','冰霜','#76e0ff'],
  [145,'fel','邪能','#adf66b'], [243,'holy','圣光','#ffda72'],
];
function compare(off,on,minimum) {
  const a=PNG.sync.read(off), b=PNG.sync.read(on);
  assert.equal(a.width,b.width);assert.equal(a.height,b.height);
  let changed=0, strong=0, peak=0;
  const totals=[0,0,0];
  for(let j=0;j<a.data.length;j+=4) {
    let magnitude=0;
    for(let k=0;k<3;k++){
      const diff=b.data[j+k]-a.data[j+k];
      totals[k]+=diff;
      magnitude=Math.max(magnitude,Math.abs(diff));
    }
    if(magnitude)changed++;
    if(magnitude>=12)strong++;
    peak=Math.max(peak,magnitude);
  }
  assert(changed>minimum && strong>minimum/5,JSON.stringify({changed,strong,peak}));
  return {width:a.width,height:a.height,changed,strong,peak,totals};
}
async function run(){
  fs.mkdirSync(folder,{recursive:true});
  const code=(await require('esbuild').build({entryPoints:['src/qa/v44-lighting.ts'],bundle:true,write:false})).outputFiles[0].text;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true,args:['--use-gl=angle']});
  const errors=[],views=[],sheets=[];
  try{
    const p=await probePage(browser,{offline:true,viewport:{width:512,height:768},deviceScaleFactor:2,reducedMotion:'no-preference'});
    p.on('pageerror',e=>{errors.push(String(e));console.error(String(e))});
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,500))});
    const verify=await mountCandidate(p);
    await p.route(fixtureURL,r=>r.fulfill({contentType:'text/html',body:
      '<meta charset=utf-8><style>body{margin:0}#field{width:512px;height:768px}canvas{width:100%;height:100%}</style><div id=field></div>'}));
    await p.goto(fixtureURL);
    await p.addScriptTag({content:code});
    try {
      await p.waitForFunction(()=>!!window.v44,null,{timeout:20000});
    } catch(e){throw Error(errors.join(' ')||String(e))}
    assert.equal(await p.evaluate(()=>devicePixelRatio),2);
    const report=await p.evaluate(()=>window.v44.invariants());
    for(const [id,name,label,accent] of cases){
      const {on,off,clean,calls,shards}=await p.evaluate(id=>window.v44.shot(id),id);
      const raw=url=>Buffer.from(url.split(',')[1],'base64');
      const a=raw(off),b=raw(on);
      fs.writeFileSync(path.join(folder,name+'-off.png'),a);
      fs.writeFileSync(path.join(folder,name+'-on.png'),b);
      const stats=compare(a,b,500);
      assert.equal(stats.totals.indexOf(Math.max(...stats.totals)),name==='frost'?2:name==='fel'?1:0);
      const particles=compare(raw(clean),b,60);
      fs.writeFileSync(path.join(folder,name+'-no-debris.png'),raw(clean));
      assert(calls>0 && calls<=10);
      assert.equal(shards,8);
      console.log(name,stats.changed,'relit',particles.changed,'impact pixels',calls,'draws');
      views.push({name,id,calls,shards,particles,...stats});
      sheets.push({on,off,label,accent,id,name});
    }
    const transitions=await p.evaluate(()=>window.v44.transitions());
    await p.emulateMedia({reducedMotion:'reduce'});
    await p.waitForFunction(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
    const quiet=await p.evaluate(()=>window.v44.quiet());
    await p.evaluate(()=>window.v44.close());
    await boards(p,sheets);
    await verify();
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(folder,'lighting.json'),JSON.stringify({passed:true,errors,...report,views,transitions,quiet},null,2));
    console.log('PASS',folder,report,transitions,quiet);
  } finally {await browser.close()}
}
async function boards(p,sheets) {
  await p.setViewportSize({width:1080,height:480});
  await p.evaluate(async rows=>{
    document.body.innerHTML=`<style>
      body{background:#0e121b;color:#eadfc8;font:15px system-ui}
      section{height:480px;box-sizing:border-box;padding:0 20px;overflow:hidden}
      header{height:60px;display:flex;align-items:center;gap:18px}
      small{font:13px ui-monospace,monospace;color:#afb9cd;letter-spacing:1px}
      b{font-size:21px}aside{margin-left:auto;color:#c0c8d8}
      main{display:grid;grid-template-columns:512px 512px;gap:16px}
      div{height:370px;overflow:hidden;border-radius:5px}
      img{display:block;width:512px;margin-top:-188px}
      footer{line-height:43px;letter-spacing:1px}
    </style>`+rows.map(({label,accent,id,on,off})=>`
    <section><header><small>V44 / ${id}</small><b style="color:${accent}">${label} · 战场受光</b>
    <aside>同一命中帧　/　相同镜头与粒子　/　DPR 2</aside></header><main>
    <article><div><img src="${off}"></div><footer>原始精灵</footer></article>
    <article><div><img src="${on}"></div><footer style="color:${accent}">开启动态点光</footer></article>
    </main></section>`).join('');
    await Promise.all(Array.from(document.images,img=>img.decode()));
    await document.fonts.ready;
  },sheets);
  for(let i=0;i<sheets.length;i++)
    await p.locator('section').nth(i).screenshot({path:path.join(folder,sheets[i].name+'-200pct.png')});
  await p.evaluate(()=>window.scrollTo(0,0));
  await p.screenshot({path:path.join(folder,'v44-200pct.png'),fullPage:true});
}
run().catch(e=>{console.error(e);process.exitCode=1});
