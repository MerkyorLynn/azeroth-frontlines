// Render both lanes at the very same simulation tick. Only the right actor's skill is ready.
// No application entry point, analytics bundle, HTTP server, device audio or real player save.
const { probePage, fixtureOrigin } = require('./probe.cjs');
const { chromium } = require('playwright');
const { build } = require('esbuild');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

function fixture() {
  const { CombatSim } = require('../engine/CombatSim');
  const { Battlefield3D } = require('../engine/Battlefield3D');
  const { SymphonicAudioEngine } = require('../audio/SymphonicAudioEngine');
  const { PlayerStore, memoryStore } = require('../state/PlayerStore');
  const { loadArt, loaded } = require('../data/sprites');
  const { UNITS } = require('../data/units');
  const { SKILLS } = require('../data/skills');
  const sim = new CombatSim(new PlayerStore(() => '2026-12-14',memoryStore(),true), {mode:'practice', ai:false});
  loadArt();
  const ids = [136,244,134,240,206,208,101,121,103];
  const audio = new SymphonicAudioEngine(true,-1);
  const rises = [];
  audio.charge = (u,x) => rises.push([u.id,x]);
  const field = new Battlefield3D(document.querySelector('#field'), sim, audio, () => {}, [...ids,201]);
  const casts = [];
  sim.onWeapon = (u,x,signature) => casts.push([u?.id,x,signature]);
  let pair, dt = 1/60;
  const step = () => {
    sim.tick(dt);
    field.render(sim.elapsed,dt);
  };
  window.ids = ids;
  window.ready = () => {
    field.render(0,0);
    const { motion } = field.snapshot();
    return loaded.size >= 33 && motion.loaded === motion.requested;
  };
  window.phase = ({ id, charge }) => {
    const u = UNITS[id], side = sim.factions.indexOf(u.faction);
    if (charge) {
      document.querySelector('header').textContent = u.name + '  ·  ' + SKILLS[id].name;
      for (const el of document.querySelectorAll('.floating')) {
        for (const animation of el.getAnimations()) animation.cancel();
      }
      sim.units.length = sim.storms.length = rises.length = casts.length = 0;
      for (const t of sim.towers) t.cd = 99;
      sim.elapsed += 2;
      pair = [-4.2,4.2].map((x,i) => {
        const far = !!u.projectileKind;
        const z = (side ? -1 : 1) * (far ? 2.08 : 3.1);
        const a = sim.spawn(side,id,x-.51,z);
        const target = sim.spawn(1-side,side ? 101 : 201,x+.51,far ? -z : z);
        // Both trained identically. Keep the target passive and the first strike simultaneous.
        Object.assign(a,{age:4, strikes:a.opener, skillCD:i ? 0 : 4, cd:.31, mask:1<<3, stepCD:8});
        Object.assign(target,{age:4, hp:50000, maxHp:50000, stun:8});
        return a;
      });
      // Summons are excluded so their strikes cannot hide the projectile under test.
      for (let i=sim.units.length-1;i>=0;i--) if (sim.units[i].summonName) sim.units.splice(i,1);
      field.render(sim.elapsed,2);
      for (let i=0; i<30 && !(pair[1].charging && pair[1].windup >= .42); i++) step();
    } else {
      for (let i=0;i<24 && !casts.length;i++) step();
      for (let i=0;i<(u.projectileKind ? 5 : 8);i++) step();
      for (const el of document.querySelectorAll('.floating')) {
        for (const animation of el.getAnimations()) {
          animation.pause();
          animation.currentTime = u.projectileKind ? 100 : 150;
        }
      }
    }
    const fx = field.effects;
    const shapes = [fx.floor,fx.mesh].flatMap(mesh => Array.from({length:mesh.count},
      (_,i) => mesh.geometry.getAttribute('shape').getX(i)));
    return {
      id, charge, rises, casts,
      charging:pair.map(a=>a.charging), windup:pair.map(a=>a.windup),
      skill:SKILLS[id].name,
      badge:[...document.querySelectorAll('.floating.signature')].some(el =>
        el.textContent===SKILLS[id].name && el.getAnimations().length>0),
      bolts:fx.bolts.filter(p=>p.age<p.life).map(p=>[p.x,p.style]),
      shapes:[...new Set(shapes)],
      ...field.snapshot(),
    };
  };
  window.sound = async (active) => {
    const engine = new SymphonicAudioEngine(true,-1);
    const c = new OfflineAudioContext(2,48000,48000);
    engine.ctx = c;
    engine.layers = {charge:engine.tone(c,true), resonance:engine.tone(c,false)};
    const bow = await (await fetch('./assets/sfx/frontlines/bow.wav')).arrayBuffer();
    engine.buffers.set('bow',await c.decodeAudioData(bow));
    for (let i=0;i<24;i++) {
      const gain = c.createGain(), pan = c.createStereoPanner();
      gain.connect(pan).connect(c.destination);
      engine.voices.push({gain,pan});
    }
    const u = UNITS[206];
    engine.charge(u,-3,.24);
    engine.weapon(u,-3,true);
    const silent = engine.snapshot().played;
    engine.muted = false;
    if (active) for(let i=0;i<3;i++) engine.charge(u,-3,.24);
    const mark = c.suspend(.24);
    const out = c.startRendering();
    await mark;
    engine.weapon(u,3,active);
    await c.resume();
    const result = await out;
    const left = result.getChannelData(0), right = result.getChannelData(1);
    let before=0, after=0, peak=0;
    for(let i=0;i<left.length;i++){
      const power=left[i]**2+right[i]**2;
      peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));
      if(i<11520) before+=power; else after+=power;
    }
    return {silent, before,after,peak,...engine.snapshot()};
  };
}

async function main() {
  const dir = process.env.AF_SKILL_OUT || await fs.mkdtemp(path.join(os.tmpdir(),'frontlines-skill-'));
  await fs.mkdir(dir,{recursive:true});
  console.log('Skill QA',dir);
  const source = await build({
    stdin:{contents:'('+fixture.toString()+')()', resolveDir:__dirname},
    platform:'browser',bundle:true,write:false,target:'es2022',
  });
  const browser = await chromium.launch({
    executablePath:process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless:true,args:['--use-gl=angle','--mute-audio'],
  });
  const report={shots:[], errors:[]};
  try {
    const page = await probePage(browser,{viewport:{width:512,height:832},deviceScaleFactor:2,reducedMotion:'no-preference'});
    page.on('pageerror',e=>report.errors.push(String(e)));
    page.on('console',m=>{ if(m.type()==='error') report.errors.push(m.text()); });
    await page.addInitScript(()=>localStorage.setItem('af.stats.choice','off'));
    const dist=path.resolve('dist');
    await page.route('**/*',async r=>{
      const url=new URL(r.request().url());
      if(url.origin===fixtureOrigin) {
        if(url.pathname==='/fixture') return r.fulfill({contentType:'text/html',body:
          '<!doctype html><meta charset="utf-8"><body class="duel"><header></header><section><b>普通攻击</b><b>战技</b></section><div id="field"></div>'});
        if(url.pathname==='/favicon.ico') return r.fulfill({status:204});
        const asset=path.resolve(dist,'.'+decodeURIComponent(url.pathname));
        if(asset.startsWith(path.join(dist,'assets')+path.sep)) return r.fulfill({path:asset});
      }
      report.errors.push('Blocked '+url.pathname);
      return r.abort();
    });
    await page.goto(fixtureOrigin+'/fixture');
    for (const name of ['battle','frontlines']) await page.addStyleTag({path:path.resolve('src/styles/'+name+'.css')});
    await page.addStyleTag({content:`
      body.duel{margin:0;padding:0;gap:0;background:#12121B;color:#ffdf9d;font:700 15px system-ui}
      header,section{height:32px;line-height:32px;text-align:center;width:100%}
      section b{display:inline-block;width:50%} section b:first-child{color:#e5eefa}
      body.duel #field{width:512px!important;height:768px!important;border-radius:0}
    `});
    await page.addScriptTag({content:source.outputFiles[0].text});
    await page.waitForFunction(()=>window.ready(),null,{timeout:45000});
    const styles={136:14,244:17,134:22,240:20,206:19,208:18,101:21,121:21,103:12};
    for (const id of await page.evaluate(()=>window.ids)) {
      for (const charge of [true,false]) {
        const shot=await page.evaluate(p=>window.phase(p),{id,charge});
        report.shots.push(shot);
        const label=id+'-'+(charge?'windup':'impact');
        await page.screenshot({path:path.join(dir,label+'.png')});
        assert(shot.webgl2 && shot.drawCalls<=12,label+' calls '+shot.drawCalls);
        assert.equal(shot.rises.length,1,label+' charge count');
        assert(shot.rises[0][1]>0,label+' left lane charged');
        if (charge) {
          assert.deepEqual(shot.charging,[false,true],label);
          assert(shot.shapes.includes(16) && shot.shapes.includes(8),label+' ring and flare');
        } else {
          assert.deepEqual(shot.casts.map(c=>c[2]),[false,true],label+' casts');
          assert(shot.badge && shot.shapes.includes(styles[id]),label+' plaque and shape');
          if(shot.bolts.length) {
            assert(shot.bolts.some(([x,s])=>x<0 && !s) && shot.bolts.some(([x,s])=>x>0 && s===styles[id]),label+' separate missiles');
          }
        }
      }
    }
    const basic=await page.evaluate(()=>window.sound(false));
    const skill=await page.evaluate(()=>window.sound(true));
    report.audio={basic,skill};
    assert.equal(basic.silent+skill.silent,0);
    assert.equal(basic.played,1);
    assert.equal(skill.played,3);
    assert.equal(basic.before,0);
    assert(skill.before>0 && skill.after>0 && skill.peak<1);
    assert.deepEqual(report.errors,[]);
    console.log('Skill clarity PASS',report.shots.length,'frames',report.audio);
  } finally {
    await fs.writeFile(path.join(dir,'report.json'),JSON.stringify(report,null,2));
    await browser.close();
  }
}
if(require.main===module) main().catch(e=>{console.error(e);process.exitCode=1});
