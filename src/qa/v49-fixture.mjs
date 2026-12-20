import assert from 'node:assert/strict';
import {build} from 'esbuild';

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
  export * from './src/data/veteran';
  export * from './src/data/champions';
  export * from './src/engine/ChampionDuel';
  export * from './src/data/rivals';
  export * from './src/state/PlayerStore';
  export * from './src/state/DeckPlanner';
  export {formation,BONDS} from './src/data/bonds';
  export {UNITS,ROSTER,FIRST_BATTLE_DECK} from './src/data/units';
  export {SoloCombatSim as Sim} from './src/engine/CombatSim';
  export {Lockstep,army} from './src/engine/PvpMatch';
`},bundle:true,write:false,platform:'node',format:'esm'});
export const game=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const {PlayerStore,memoryStore,Sim}=game;
export const sunday='2026-12-20';
export function player(f='horde',date=sunday,all=true){
  const s=new PlayerStore(typeof date==='function'?date:()=>date,memoryStore(),all);
  s.data.firstStep='done';
  s.data.factionChosen=true;
  s.data.faction=f;
  if(all)s.army.deck=[...game.FIRST_BATTLE_DECK[f]];
  s.save();
  return s;
}
export function giftContract(s){
  s.army.cards[136].shards=45;
  s.save();
  const target=s.recommendedGiftRed();
  s.claimGift();
  assert.equal(s.army.cards[136].shards,45,'M1 gifted a fully funded starter');
  assert.equal(s.army.cards[target].shards,45);
  assert.equal(s.day.gift,true);
}
export function sundayContract(s){
  const fight=tier=>new Sim(s,{mode:'bounty',tier,seed:79}).settle(true);
  const r=fight(0);
  const b=r.bounty.sundayBonus;
  assert.deepEqual(b,{redId:b.redId,red:30,talents:6});
  assert.equal(r.bounty.reward.red,5);
  const balance=s.data.talentPoints;
  const again=fight(0);
  assert.equal(again.bounty.sundayBonus,undefined,'M2 duplicate Sunday receipt');
  assert.equal(s.data.talentPoints,balance+again.rewards.talentPoints,'M2 duplicate Sunday credit');
  assert(!fight(1).bounty.sundayBonus);
  return r;
}
export function leapContract(s){
  s.army.stage=2;
  s.save();
  const before=structuredClone(s.data);
  s.leapSecondaryFaction();
  assert.equal(s.army.stage,2,'M3 illegal leap');
  assert.deepEqual(s.data,before);
}
