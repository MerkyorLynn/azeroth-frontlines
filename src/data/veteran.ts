import { MAX_LEVEL, shardCost } from './economy';
import { FACTION_STARTER_RED, FACTION_TRIAL_RED, UNITS } from './units';
import type { FactionId } from '../types';
import type { PlayerStore } from '../state/PlayerStore';

const schedule = [
  {id:136, name:'女妖暗影军令', stage:6},
  {id:244, name:'肯瑞托冰岚军令', stage:8},
  {id:144, name:'冰冠天灾军令', stage:7},
  {id:145, name:'邪能猎魔军令', stage:8},
  {id:151, name:'日怒凤凰军令', stage:11},
  {id:251, name:'龙火圣契军令', stage:11},
];
export const mythics = schedule.map(x=>x.id);
export function duty(date:string) {
  const dow = new Date(date+'T00:00:00Z').getUTCDay();
  return dow === 0 ? mythics.slice() : [mythics[dow-1]];
}
export const factionReds = (f:FactionId) => [FACTION_STARTER_RED[f],144,145,FACTION_TRIAL_RED[f]];
export function order(id:number, current:FactionId) {
  const general = schedule.find(x=>x.id===id)!;
  const faction = UNITS[id].isNeutral ? current : UNITS[id].faction;
  const stage = id===145 && faction==='alliance' ? 6 : general.stage;
  return { ...general, faction, stage };
}

type Army = PlayerStore['army'];
export function shardBalance(a:Army, id:number) {
  const card=a.cards[id];
  let balance=card.shards;
  for(let level=card.level;level<MAX_LEVEL;level++) balance-=shardCost(level,UNITS[id].rarity);
  return balance;
}
export const needsRedShards = (a:Army,id:number) => !!a.cards[id] && UNITS[id].rarity===5 && shardBalance(a,id)<0;
const milestones=[0,15,45,90,150];
export function mastery(a:Army,id:number) {
  const c=a.cards[id], overflow=shardBalance(a,id);
  const stars=c.owned && (c.level===MAX_LEVEL || overflow>0) ? milestones.filter(n=>n<=overflow).length : 0;
  return {stars,overflow,next:milestones[stars]};
}
const ranks = [
  [0,'新锐卫兵'], [12,'先锋百夫长'], [30,'荣耀督军'], [60,'双阵营统帅'],
  [120,'艾泽拉斯大元帅'], [200,'远征霸主'], [320,'六神共主'], [500,'艾泽拉斯不朽传奇'],
] as const;
export function honor(s:Pick<PlayerStore,'data'>) {
  const {horde,alliance}=s.data;
  const stages=horde.stage+alliance.stage, wins=horde.wins+alliance.wins;
  const masters=Object.values(UNITS).filter(u=>{
    const a=s.data[u.faction];
    return a?.cards[u.id]?.owned && mastery(a,u.id).stars;
  });
  const score=wins+stages+masters.length;
  const index=ranks.findIndex(([min])=>min>score);
  const rank=ranks[(index<0?ranks.length:index)-1][1];
  const nextRank=index<0?undefined:{name:ranks[index][1],remaining:ranks[index][0]-score};
  return {rank,nextRank,score,stages,wins,collected:masters.filter(u=>mythics.includes(u.id)).length};
}

// Neutral commanders have a different formation in each faction.
const formations:Record<number,number[]> = {
  136:[133,142,103,105,139,101,136,122],
  244:[233,235,204,206,234,202,244,208],
  144:[127,140,103,104,126,110,144,105],
  145:[128,138,103,105,148,114,145,108],
  151:[152,151,103,104,153,102,136,122],
  251:[251,253,203,206,252,202,244,207],
};
export function dutyDeck(id:number,f:FactionId) {
  if(f==='alliance' && id===144) return [243,237,201,206,229,210,144,202];
  if(f==='alliance' && id===145) return [238,242,203,206,227,201,145,247];
  return formations[id].slice();
}
export const counterSlot=(style:number)=>[2,3,4,0,4,3,1,1][style];
