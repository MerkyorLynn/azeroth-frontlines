// Server only. Instructors use the very same journal and legality checks as players.
import { ARENAS } from '../data/arenas';
import { UNITS } from '../data/units';
import { army, type Lockstep, type Command } from './PvpMatch';
import type { Actor, PvpArmy } from './CombatSim';
import { BRIDGE_X } from './geometry';

function instructor(name:string, deck:number[]) {
  const faction=deck[0]<200?'horde':'alliance';
  const fair=army({name,faction,deck,levels:[],masks:[],command:0},true);
  // Only this allowlist can claim the [AI] badge. Player names stay sanitized.
  return {...fair,name:name+' [AI]'};
}

// Lead, partner, screen, anti-air, third bond member, rotation, commander, reserve.
export const instructors = [
  instructor('暴风教官·瓦里安',[245,240,204,206,226,202,244,212]),
  instructor('暗夜哨卫·泰兰德',[238,242,203,206,227,201,244,247]),
  instructor('白银圣骑·乌瑟尔',[243,237,201,206,229,210,244,202]),
  instructor('洛萨游侠·奥蕾莉亚',[233,235,204,206,234,202,244,208]),
  instructor('绯红神官·怀特',[251,253,203,206,252,202,244,207]),
  instructor('霜狼督军·萨尔',[143,134,103,104,135,108,136,114]),
  instructor('火刃剑圣·萨穆罗',[133,142,103,105,139,101,136,122]),
  instructor('雷霆长老·凯恩',[127,140,103,104,126,110,136,105]),
  instructor('暗影术士·古尔丹',[128,138,103,105,148,114,136,108]),
  instructor('日怒导师·凯尔',[152,151,103,104,153,102,136,122]),
];

export function rotation(faction:PvpArmy['faction'], seed:number, n:number) {
  const offset=((n%2===0)===(faction==='alliance'))?5:0;
  return {profile:instructors[offset+(seed+Math.floor(n/2))%5],arenaId:ARENAS[(seed+n)%ARENAS.length].id};
}

// Separate random stream from combat; decisions depend only on the seed and tick.
function roll(seed:number, tick:number, channel:number) {
  let n=seed^Math.imul(tick,0x9e3779b9)^Math.imul(channel,0x632be5ab);
  n=Math.imul(n^(n>>>16),0x7feb352d);
  n=Math.imul(n^(n>>>15),0x846ca68b);
  return ((n^(n>>>16))>>>0)/4294967296;
}

export class Instructor {
  private nextThink:number;
  private nextMove=0;
  private greeting:number;
  private reply=Infinity;
  private highlight=false;
  private finale=false;
  private spoken=0;
  private push=0;
  private lastLane=0;

  constructor(private readonly g:Lockstep) {
    this.greeting=150+Math.floor(this.rand(1)*121);
    this.nextThink=72+Math.floor(this.rand(2)*55);
  }
  private rand(channel:number) {return roll(this.g.match.seed,this.g.tick,channel)}
  onEmote() {
    if(this.reply===Infinity)this.reply=this.g.tick+75+Math.floor(this.rand(3)*56);
  }
  // Evaluate the board only every 18–30 ticks. Scheduled social responses are
  // independent of tactical cooldowns. The server enforces the seat cooldown too.
  next(lastEmote:number):Command|undefined {
    const {sim:s,tick,match}=this.g;
    if(this.spoken<4 && tick-lastEmote>=240){
      let id=-1;
      if(!this.spoken) {
        if(tick>=this.greeting)id=match.players[1].faction==='horde'?0:1;
      }else if(tick>=this.reply){
        id=this.rand(4)<.5?4:2;
        this.reply=Infinity;
      }else if(this.reply===Infinity && tick>=3600 && !this.finale){
        this.finale=true;
        id=s.crowns[0]===s.crowns[1]?4:s.crowns[1]>s.crowns[0]?5:2;
      }else if(this.reply===Infinity && !this.highlight && (s.usedArrow[0]||s.usedArrow[1]||s.crowns[0]||s.crowns[1])){
        this.highlight=true;
        id=s.crowns[0]||s.crowns[1]?2:3;
      }
      if(id>=0){this.spoken++;return {tick,side:1,kind:'emote',id}}
    }
    if(tick<this.nextThink)return;
    this.nextThink=tick+18+Math.floor(this.rand(5)*13);
    if(tick<this.nextMove)return;
    const move=this.decide();
    if(move)this.nextMove=tick+72+Math.floor(this.rand(6)*56);
    return move;
  }

  private decide(): Command|undefined {
    const {sim:s,tick,match}=this.g;
    const energy=s.elixir[1], hand=s.queues[1], core=match.players[1].deck;
    let foe:Actor|undefined, escort:Actor|undefined;
    for(const a of s.units) {
      if(a.hp<=0||!a.unit)continue;
      if(a.side===0) {
        if(a.stealth<=0 && a.z<1.5 && (!foe||a.z<foe.z))foe=a;
      }else if((a.bondFull||a.unit.roleClass==='tank') && (!escort||a.z>escort.z))escort=a;
    }
    if(!s.usedArrow[1] && tick>=960) {
      let crisis=false;
      if(foe)for(const t of s.towers) {
        if(t.side===1&&t.hp>0&&t.hp<t.maxHp*.62&&(t.x===0||t.x*foe.x>=0))crisis=true;
      }
      if((crisis && (tick>=1680||s.emergencyFor(1))) || s.overtime || (tick>=3600 && (escort||foe||energy>=6.5)))
        return {tick,side:1,kind:'arrow'};
    }
    const enemy=foe?.unit;
    const follow=escort && (escort.z<3 || tick<this.push);
    if(!foe && !follow && energy<6.5)return;
    const probe=!foe && !!escort && escort.z>0 && energy>=7 && this.rand(7)<.28;
    let slot=-1,best=-Infinity;
    for(let i=0;i<4;i++){
      const id=hand[i],u=UNITS[id], cost=u.elixirCost;
      const member=id===core[0]||id===core[1]||id===core[4];
      if(cost>energy && (foe||!member))continue;
      const screen=u.roleClass==='tank'||(!u.buildingOnly && u.attackRange<2);
      let score=this.rand(10+i)*.55 + (member?1:0);
      if(enemy) {
        if(enemy.isFlying)score+=u.canTargetAir?16:0;
        else if(enemy.chargeTrait||enemy.buildingOnly||enemy.assassinDash)
          score+=u.roleClass==='tank'?15:screen?11:0;
        else if(enemy.roleClass==='tank'||foe?.armor==='heavy')
          score+=u.attackType==='magic'?12:u.attackRange>3?9:0;
        else score+=screen?5:u.attackRange>3?4:0;
        score+=u.buildingOnly?-9:cost*.25;
      }else if(probe){
        score+=u.buildingOnly||u.chargeTrait?7:5-cost;
      }else if(member){
        score+=follow?(id===core[1]?10:8):(id===core[0]?10:screen?9:7);
      }else score+=follow?(u.attackRange>3?4:2):screen?5:cost*.4;
      if(score>best){slot=i;best=score}
    }
    if(slot<0 || UNITS[hand[slot]].elixirCost>energy)return;
    const u=UNITS[hand[slot]], back=u.attackRange>3 && !u.buildingOnly;
    const flank=escort?Math.sign(escort.x):this.lastLane;
    const lane=foe?Math.sign(foe.x)||1:probe?-flank:follow?flank:this.rand(8)<.5?1:-1;
    const x=(lane||1)*BRIDGE_X;
    const z=foe?(back?Math.min(-5.5,foe.z-3):Math.min(-2.5,foe.z-1.2)):
      probe?-2.7:follow?-3.5-2*this.rand(9):-6.5-2*this.rand(9);
    const depth=Math.round(Math.max(-9,z)*10)/10;
    if(!s.canDeploy(1,x,depth))return;
    if(!foe&&!follow){this.lastLane=lane;this.push=tick+900}
    return {kind:'deploy',tick,side:1,slot,id:u.id,x,z:depth};
  }
}
