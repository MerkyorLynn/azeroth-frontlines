import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {deflateRawSync} from 'node:zlib';
import {build} from 'esbuild';

// Both the gate and each mutant use the same unminified, in-memory bundle.
export async function portalFixture(mutation) {
  let applied = 0;
  const {outputFiles} = await build({
    stdin:{contents:`
      export * from './src/platform/saveTransfer';
      export {PlayerStore,memoryStore,KEY} from './src/state/PlayerStore';
      export {choices} from './src/state/DeckPlanner';
      export {SoloCombatSim,CombatSim} from './src/engine/CombatSim';`,resolveDir:process.cwd()},
    bundle:true,write:false,platform:'node',format:'esm',
    plugins:mutation ? [{name:'mutant',setup(api) {
      api.onLoad({filter:/\/(saveTransfer|CombatSim)\.ts$/},({path})=>{
        if (!path.endsWith('/'+mutation.file)) return;
        const source = readFileSync(path,'utf8');
        assert.equal(source.split(mutation.from).length,2,'mutation target '+mutation.id);
        applied++;
        return {contents:source.replace(mutation.from,mutation.to),loader:'ts'};
      });
    }}] : [],
  });
  if (mutation) assert.equal(applied,1);
  return import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
}

function packed(json) {
  const bytes = Buffer.from(json);
  const fnv = bytes.reduce((h,b)=>Math.imul(h^b,16777619),2166136261) >>> 0;
  return 'AF4Z.'+deflateRawSync(bytes).toString('base64url')+'.'+fnv.toString(16).padStart(8,'0');
}

export async function portalContract(api) {
  const {PlayerStore,memoryStore,KEY,choices,SoloCombatSim,CombatSim,encodeSave,decodeSave,
    canAdopt,blankSave,takeCarry,embedded,progressSummary} = api;
  const today = ()=>'2026-12-23';
  const local = memoryStore();
  const high = new PlayerStore(today,local);
  const blank = structuredClone(high.data);
  high.switchFaction('alliance');
  Object.assign(high.army,{stage:100,matches:109,wins:99});
  high.data.firstStep = 'done';
  high.save();
  const before = local.get(KEY);
  const incoming = new PlayerStore(today,memoryStore());
  incoming.switchFaction('horde');
  new SoloCombatSim(incoming,{stage:4,seed:54}).settle(true);
  const data = incoming.data;
  const json = JSON.stringify(data);
  const decode = code=>decodeSave(code,true,today);
  const code = await encodeSave(data);
  assert.match(code,/^AF4Z\./);
  assert.equal(JSON.stringify(await decode(code)),json,'compressed v4 round trip');
  const plain = await encodeSave(data,false);
  assert.match(plain,/^AF4U\./);
  assert.equal(JSON.stringify(await decode(plain)),json,'UTF-8 v4 round trip');
  const bad = code.slice(0,-1)+(code.endsWith('0')?'1':'0');
  assert.equal(await decode(bad),null,'M1 checksum mismatch');
  assert.equal(await decode('AF4U.'+'x'.repeat(32768)),null);
  // Valid JSON and checksum on both sides of the streaming limit.
  const padded = json.padEnd(json.length+131072-Buffer.byteLength(json));
  assert.equal(JSON.stringify(await decode(packed(padded))),json);
  assert.equal(await decode(packed(padded+' ')),null,'inflation limit');
  for(const text of ['{','null','[]','{}',JSON.stringify({...data,alliance:null}),
    JSON.stringify({...data,days:[{date:today(),arrowsUsed:{}}]}),JSON.stringify({...data,history:[{}]}),
    JSON.stringify({...data,history:[{playerFaction:'horde',stageTitle:'<img src=x>'}]})]) assert.equal(await decode(packed(text)),null);
  for (const unlocked of [false,true]) {
    const s=new PlayerStore(today,memoryStore(),unlocked);
    s.switchFaction('alliance');
    for(let i=0;i<40;i++) new SoloCombatSim(s,{stage:i+1,seed:i}).settle(true);
    assert.equal(s.data.history.length,40);
    const full=await encodeSave(s.data);
    assert(full && full.length<=32768);
    assert.equal(JSON.stringify(await decodeSave(full,unlocked,today)),JSON.stringify(s.data));
  }
  const dirty = structuredClone(data);
  dirty.arenaPoints=-1;
  dirty.horde.cards[dirty.horde.deck[0]].level=600;
  const clean = await decode(packed(JSON.stringify(dirty)));
  assert.equal(clean.arenaPoints,0);
  assert.equal(clean.horde.cards[clean.horde.deck[0]].level,15);
  assert(blankSave(blank) && canAdopt(blank,data) && canAdopt(data,await decode(code)));
  for (const side of ['horde','alliance']) for (const diff of [{stage:2},{matches:1}]) {
    const changed = structuredClone(blank);
    Object.assign(changed[side],diff);
    assert(!blankSave(changed));
  }
  assert(!blankSave({...blank,factionChosen:true}));
  assert(!canAdopt(high.data,await decode(code)),'confirmation required');
  assert.match(progressSummary(high.data),/联盟第 100 关.*99 胜/);
  assert.equal(local.get(KEY),before);
  const quota = new PlayerStore(today,{get:local.get,set:()=>{}});
  assert(!quota.adoptTransfer(data));
  assert.equal(quota.army.stage,100);
  assert.equal(local.get(KEY),before);
  assert(high.adoptTransfer(await decode(code)));
  assert.equal(local.get(KEY),json);
  const top={};
  assert(!embedded({self:top,top}) && embedded({self:{},top}));
  let replaced;
  const view={location:{pathname:'/play/',search:'?p=1',hash:'#carry='+code},
    history:{state:54,replaceState:(...args)=>{replaced=args}}};
  assert.equal(takeCarry(view),code);
  assert.deepEqual(replaced,[54,'','/play/?p=1'],'M3 clear carry before decoding');
  view.location.hash='#other';
  assert.equal(takeCarry(view),null);

  for (const faction of ['alliance','horde']) for (let slot=0;slot<4;slot++) {
    const s=new PlayerStore(today,memoryStore());
    s.beginGuide(faction);
    assert(s.selectStarterBond(slot));
    s.acceptCommander();
    s.autoDeck();
    const bond=choices(s)[slot];
    for(const Sim of [CombatSim,SoloCombatSim]) {
      const g=new Sim(s,{stage:5,seed:54,ai:false});
      g.elapsed=9;
      g.spawn(0,bond.ids[0],4,5);
      assert(!g.openingBondAnswered);
      g.spawn(0,bond.ids[1],4,6);
      assert(g.units.some(a=>a.bondActive));
      const eligible=Sim===SoloCombatSim || slot===0;
      assert.equal(g.enemyFlareLockUntil,eligible?81:0,'M2 first field pairing '+bond.name);
      assert.equal(g.openingBondAnswered,eligible);
      g.elapsed=25;
      g.spawn(0,bond.bonus[0],4,7);
      assert.equal(g.enemyFlareLockUntil,eligible?81:0,'no extension');
    }
  }
  const s = new PlayerStore(today,memoryStore());
  s.switchFaction('alliance');
  const opts={stage:5,seed:54};
  for (const hz of [30,60,120]) {
    const g = new SoloCombatSim(s,opts);
    const base = new CombatSim(s,opts);
    assert.deepEqual(g.towers.map(t=>t.maxHp),base.towers.map(t=>t.maxHp));
    assert.deepEqual([g.elixir[1],g.nextAI,g.bossEarliest],[3,3.2,26]);
    assert.deepEqual([base.elixir[1],base.nextAI,base.bossEarliest],[5,1,18]);
    while(!g.result && g.elapsed<34 && g.bossSpawnAt===undefined) g.tick(1/hz);
    assert(g.bossSpawnAt>=26 && g.bossSpawnAt<34);
    assert.equal(g.chapterRecovery,g.bossSpawnAt+8.5);
    g.elapsed=83.99;
    assert(!g.bossFlareReady());
    g.elapsed=84;
    assert(g.bossFlareReady());
    g.towers[3].hp=g.towers[3].maxHp*.54;
    g.elapsed=43.99;
    assert(!g.bossFlareReady());
    g.elapsed=44;
    assert(g.bossFlareReady());
    g.enemyFlareLockUntil=90;
    assert(!g.fireSkyArrow(1));
  }
  for (const mode of ['practice','boss_raid','arena']) {
    const g=new SoloCombatSim(s,{...opts,mode});
    assert.equal(g.bossEarliest,18);
  }
  for(const [i,id] of s.deck.entries()) s.army.cards[id].level=i<4?4:5;
  // levelMean rounds to the nearest level before applying the threshold.
  const veteran=new SoloCombatSim(s,opts);
  assert.equal(veteran.average,5);
  s.army.cards[s.deck[4]].level=4;
  const recruit=new SoloCombatSim(s,opts);
  assert.equal(recruit.average,4);
  assert.equal(recruit.bossEarliest,26);
  assert.deepEqual([veteran.elixir[1],veteran.nextAI,veteran.bossEarliest],[5,1,18]);
}
