import { build } from 'esbuild';
import assert from 'node:assert/strict';
const mod=(await build({stdin:{contents:`export { CombatSim } from './src/engine/CombatSim';
export { PlayerStore, memoryStore } from './src/state/PlayerStore';
export { BONDS } from './src/data/bonds';
export { getCounterMultiplier } from './src/data/counterMatrix';
export { skillCooldown, SKILLS } from './src/data/skills';`,resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm'})).outputFiles[0].text;
const {CombatSim,PlayerStore,memoryStore,BONDS,skillCooldown,SKILLS,getCounterMultiplier}=await import('data:text/javascript;base64,'+Buffer.from(mod).toString('base64'));
let count=0;
const near=(x,y)=>assert(Math.abs(x-y)<1e-6,`${x} != ${y}`);
for(const [i,bond] of BONDS.entries())for(const third of [0,...bond.bonus]){
 const f=bond.faction;
 const s=new PlayerStore(()=>'2026-12-14',memoryStore(),true);
 s.switchFaction(f);
 s.army.deck=[...new Set([...bond.ids,...(third?[third]:[]),...s.deck])].slice(0,8);
 const game=new CombatSim(s,{mode:'campaign',stage:5,ai:false,seed:4});
 const titles=[];
 game.onFx=e=>{if(e.text?.startsWith('✦ 羁绊'))titles.push(e.text)};
 const make=(id,guard=false)=>game.spawn(0,id,4,6,guard);
 const a=make(bond.ids[0]), same=make(bond.ids[0]),reinforcement=make(bond.ids[1],true);
 assert(!a.bondActive && !same.bondActive && !reinforcement.bond && !titles.length);
 const start={hp:a.maxHp,range:a.range,speed:a.speed};
 const b=make(bond.ids[1]);
 assert(a.bondActive && b.bondActive && same.bondActive && !reinforcement.bond);
 assert.equal(a.bondFull,!!third);
 assert.deepEqual(titles,['✦ 羁绊 · '+bond.name]);
 near(a.range,start.range+(third&&i===1?.45:0));
 near(a.speed,start.speed*(third&&(i===0||i===6)?1.12:1));
 near(a.maxHp,start.hp*(i===4?1.18:third&&i===3?1.14:third&&i===7?1.12:1));
 if(i===4) {game.interrupt(a,1); near(a.stun,.75);near(a.shield,.08*a.maxHp)}
 if(i===2) near(a.shield,.15*a.maxHp)
 const target=game.keeps[1];target.hp=target.maxHp=100000;
 const initial=target.hp;
 a.hp-=60;
 game.damage(a,target,100,'','basic');
 const factor=getCounterMultiplier(a.unit.attackType,target.armor);
 near(initial-target.hp,100*factor*[1.15,1.15,1.14,1.16,1,1,1.16,1.16,1.16,1.16][i]);
 near(a.hp,a.maxHp-60+(i===3?11.6*factor:0));
 a.stealth=b.stealth=0;
 a.skillCD=a.silence=0; a.strikes=10; a.stun=0;
 game.strike(a,target);
 near(a.skillCD,skillCooldown(SKILLS[a.unit.id],a.unit.rarity,a.has(3))*(third?.85:1)*(third && i===9?.9:1));
 near(a.cd,a.interval/(i===5?1.15:(i===0||i===6)&&third?1.12:1));
 b.revived=true; game.damage(target,b,1e6);
 assert(!a.bondActive && !same.bondActive);
 near(a.maxHp,start.hp); near(a.range,start.range); near(a.speed,start.speed);
 a.shield=0;
 if (i>=8 && third) {
   const support=make(third);
   assert(!a.bondActive && !support.bondActive && titles.length===1);
 }
 const next=make(i>=8 ? bond.ids[1] : third||bond.ids[1]); assert(a.bondActive && next.bondActive); near(a.shield,0);
 assert.equal(titles.length,2);
 count++;
}
console.log('PASS',count,'pair/trio fixtures with combat effects, duplicate, withdrawal and refresh checks');
