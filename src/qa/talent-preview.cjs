const { probePage, fixtureURL, mountCandidate } = require('./probe.cjs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { buildSync } = require('esbuild');
const code = buildSync({
  stdin: { contents: "export { UNITS } from './src/data/units';export { BONDS } from './src/data/bonds';export { SKILLS } from './src/data/skills';export { tree } from './src/data/talents';", resolveDir: process.cwd() },
  platform:'node',bundle:true,format:'cjs',write:false,
}).outputFiles[0].text;
const data = {};
Function('module',code)(data);
const {UNITS,BONDS,SKILLS,tree} = data.exports;
const ids = Object.keys(UNITS).map(Number);
assert.equal(new Set(ids.map(id=>SKILLS[id].name)).size,108);
const art = new Set([...ids.filter(n=>UNITS[n].rarity===5), ...BONDS.flatMap(b=>[...b.ids,...b.bonus])]);
assert.equal(art.size,36);
assert.equal(tree(0).length,18);
for(const id of ids) {
  const u=UNITS[id], list=tree(id);
  assert.equal(list.length,12);
  assert.equal(list[3].name, SKILLS[id].name);
  if(u.archetype!=='magic'||[154,254].includes(id)) continue;
  assert.equal(list[5].name,u.healerFollow?'祝祷':u.frost?'凝霜':'威压');
  assert.equal(list[9].desc.includes('治疗'),!!u.healerFollow);
  assert.equal(list[9].desc.includes('冰缓'),!!u.frost&&!u.healerFollow);
}
const out = process.env.AF_TALENT_OUT;
const sizes=[[320,568],[390,844],[568,320],[844,390],[1280,800],[1920,1080]];
async function run() {
  if(out)await fs.mkdir(out,{recursive:true});
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--use-gl=angle','--disable-background-networking']});
  const tested=new Set(), linked=new Set();
  try {
    for(const side of ['horde','alliance']) {
      const p=await probePage(browser,{offline:true,viewport:{width:1280,height:800},deviceScaleFactor:1,reducedMotion:'reduce'});
      const verify=await mountCandidate(p, process.env.AF_TEST_DIST), errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      p.setDefaultTimeout(9000);
      const click=(k,v)=>p.locator('[data-action="'+k+'"]'+(v?'[data-value="'+v+'"]':'')).first().click();
      await p.goto(fixtureURL+'?hall=1');
      await click('choose-faction',side);
      await click('skip-guide');
      await click('tab','talents');
      const hero=p.locator('#hero');
      const choices=await hero.locator('option').evaluateAll(opts=>opts.map(o=>Number(o.value)));
      for(const id of choices) {
        await hero.selectOption(String(id));
        const title=p.locator('.tree-title');
        assert.equal(await title.locator('.art-avatar').count(),Number(art.has(id)),String(id));
        assert.equal(await title.locator('.talent-demo').getAttribute('data-value'),String(id));
        if(art.has(id)) {
          await title.locator('.art-avatar').click();
          await p.waitForSelector('.gallery');
          await p.keyboard.press('Escape');
          await p.waitForSelector('.gallery',{state:'detached'});
          assert.equal(await hero.inputValue(),String(id));
          linked.add(id);
        }
        tested.add(id);
      }
      const demos=side==='horde'?[119,151,154,103,134,119]:[235,234,254,201,244,253];
      for(const [i,[width,height]] of sizes.entries()) {
        await p.setViewportSize({width,height});
        const id=demos[i];
        await hero.selectOption(String(id));
        const button=p.locator('.tree-title .talent-demo');
        await button.scrollIntoViewIfNeeded();
        assert(await button.evaluate(el=>{
          const t=el.closest('.tree-title'), r=el.getBoundingClientRect();
          return t.scrollWidth<=t.clientWidth+1 && r.left>=0 && r.right<=innerWidth+1;
        }),side+' '+width);
        if(out)await p.screenshot({path:path.join(out,'talents-'+id+'-'+width+'.png'),animations:'disabled'});
        await button.click();
        await p.waitForSelector('.showcase-body[data-hero="'+id+'"]');
        await p.waitForSelector('[data-local=cast]:enabled');
        await p.locator('[data-local=cast]').click();
        await p.waitForSelector('.showcase-body[data-phase=cast]');
        if(i%2) await p.locator('.modal.showcase button.close').click();
        else await p.keyboard.press('Escape');
        await p.waitForSelector('.showcase-body',{state:'detached'});
        assert.equal(await hero.inputValue(),String(id));
        assert.equal(await p.locator('.branches [data-action=learn]').count(),12);
      }
      await p.locator('[data-action=tree][data-value="0"]').click();
      assert.equal(await p.locator('.branches [data-action=learn]').count(),18);
      assert.equal(await p.locator('.talent-demo').count(),0);
      await verify();
      assert.deepEqual(errors,[]);
      await p.close();
      console.log(side, choices.length,'choices');
    }
    assert.equal(tested.size,108);
    assert.equal(linked.size,36);
    console.log('PASS 108 talents, 36 portraits and 12 return routes');
  } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
