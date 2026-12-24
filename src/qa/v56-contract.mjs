import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {lockstepHashes} from './v55-contract.mjs';

// Exercise the actual serializer without browser storage, timers or a network.
const attempts = {name:'offline-attempts',setup(api) {
  api.onLoad({filter:/\/platform\/analytics\.ts$/},({path})=>({
    loader:'ts',contents:readFileSync(path,'utf8')+`
    export function attemptRows() {
      enabled=true;match='a'.repeat(32);backlog=[];seq=0;
      for (const id of [136,244,151,152,153,154,251,252,253,254]) {
        metrics.attempt('bad_zone',id,1.25,'snap');
        metrics.attempt('bad_zone',id,2.5);
      }
      enabled=false;match='';
      return backlog.flatMap(batch=>batch.rows);
    }`,
  }));
}};

export async function momentumFixture(plugins = []) {
  const {outputFiles} = await build({
    stdin:{resolveDir:process.cwd(),contents:`
      export {attemptRows} from './src/platform/analytics';
      export {onboardingVictory,settlement} from './src/ui/BattleView';
      export {earlyDropFallback} from './src/ui/EarlyDrop';
      export {PlayerStore,memoryStore} from './src/state/PlayerStore';
      export {SoloCombatSim} from './src/engine/CombatSim';
      export {army,Lockstep} from './src/engine/PvpMatch';
      export {FIRST_BATTLE_DECK,UNITS} from './src/data/units';
      export {BRIDGE_X,BANK} from './src/engine/geometry';`},
    bundle:true, write:false, platform:'node', format:'esm', plugins:[attempts,...plugins],
    loader:{'.css':'empty'}, define:{'import.meta.env.VITE_STATS_HOSTS':'""',
      'location.protocol':'"http:"','navigator.doNotTrack':'"1"','document.baseURI':'"https://frontlines.invalid/"'},
  });
  return import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
}

// SHA256 of the complete V55 (259c6d7) replay markup, including whitespace.
// Use a fixed receipt so random shard drops cannot change the reference.
const replay = {
  horde:'c95f315f0e445bc3c7fbc3ddbfc98c5eed2ed20e09a00bc9dbdee47346557186',
  alliance:'a67d17bd34c54cb104d9eac990741cb8af602078ddcd4fa49361c159b9c145f8',
};

export function momentumContract(game, hashes = lockstepHashes(game)) {
  const {PlayerStore,memoryStore,onboardingVictory,settlement,SoloCombatSim,earlyDropFallback,BRIDGE_X,BANK} = game;
  assert.deepEqual(hashes,['1f9171m','ftz556','z191fc','1lj7lp6']);
  const rows = game.attemptRows();
  assert.deepEqual(rows.map(([,,k,v,x,,,n])=>[k,v,x,n]),
    [136,244,151,152,153,154,251,252,253,254].flatMap(id=>[
      ['enter',`unit:${id}:bad_zone`,'snap',1250],
      id%100>=51 ? ['enter',`unit:${id}:bad_zone`,'',2500] : ['bad_zone',String(id),'',2500],
    ]),'only marked bad_zone envelopes and plain rejections');
  for (const faction of ['horde','alliance']) {
    const s = new PlayerStore(()=>'2026-12-24',memoryStore());
    Object.assign(s.data,{factionChosen:true,firstStep:'done',faction});
    s.army.stage = 9;
    s.save();
    const r = {mode:'campaign',victory:true,playerFaction:faction,stageNumber:1,stageTitle:'第 1 关',
      crowns:[2,0],durationSec:56,reason:'对战结束',deck:s.deck,damageStats:[],
      rewards:{arenaPoints:0,talentPoints:1,heroShards:1,drops:{[s.deck[0]]:1},trophyDelta:0,doubled:false,welcomeBonus:0}};
    assert.equal(onboardingVictory(r,s),false,'M1 replay at frontier 9');
    assert.equal(createHash('sha256').update(settlement(r,'',s,1)).digest('hex'),replay[faction],'V55 replay HTML');
    s.army.stage = 3;
    assert.equal(onboardingVictory(r,s),false,'replay at frontier 3');
    for (const stageNumber of [1,2]) {
      const win = {...r,stageNumber};
      s.army.stage = stageNumber + 1;
      assert.equal(onboardingVictory(win,s),true);
      const html = settlement(win,'<aside class="lesson"></aside>',s,1);
      assert.equal(html.match(/class="next-up"/g)?.length,1);
      assert.equal(html.match(/data-action="again"/g)?.length,2);
      assert.match(html,/<section class="next-up">[^]*?data-action="again"[^>]*>⚔ 继续第 [23] 关 ›<\/button>\s*<\/section>\s*<aside class="lesson">/);
      assert.match(html,/<div class="actions"><button[^>]*data-action="home"[^>]*>稍后再玩<\/button><button[^>]*class="primary" data-action="again"[^>]*>下一关<\/button>/);
      for (const change of [{victory:false},{rapid:true},{playerFaction:faction==='horde'?'alliance':'horde'},
        ...['rapid','bounty','arena','practice'].map(mode=>({mode}))]) {
        assert.equal(onboardingVictory({...win,...change},s),false,JSON.stringify(change));
      }
    }
    s.army.stage = 4;
    assert.equal(onboardingVictory({...r,stageNumber:3},s),false);

    const raw = {x:-3,z:-7};
    for (const stage of [4,5,9,1,2,3]) {
      const sim = new SoloCombatSim(s,{mode:'campaign',stage,seed:56});
      if (stage >= 4) {
        assert.equal(earlyDropFallback(sim,raw),undefined,'M2 stage 4 and later');
        continue;
      }
      for (const x of [-8,-0.01,0.01,8]) {
        const p = earlyDropFallback(sim,{...raw,x});
        assert(p && p.z > BANK && sim.canDeploy(0,p.x,p.z));
        assert.equal(p.x,Math.sign(x)*BRIDGE_X,'M3 same lane');
        assert.equal(p.z,BANK+0.04);
      }
      assert.equal(earlyDropFallback(sim,{x:3,z:1}),undefined);
    }
    const guard = {mode:'campaign',stage:1,opts:{},canDeploy:()=>true};
    for (const change of [{rapid:true},{opts:{pvp:{}}},...['rapid','bounty','arena','practice','boss_raid'].map(mode=>({mode}))])
      assert.equal(earlyDropFallback({...guard,...change},raw),undefined);
    assert.equal(earlyDropFallback({...guard,canDeploy:()=>false},raw),undefined);
    const blocked = {...guard,canDeploy:(side,x,z)=>side===0 && x===BRIDGE_X && z>=BANK+0.12};
    assert.deepEqual(earlyDropFallback(blocked,{x:0,z:-1},2),{x:BRIDGE_X,z:BANK+0.12});
  }
}
