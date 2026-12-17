import { CombatSim, type PvpArmy, type Side } from './CombatSim';
import { ROSTER } from '../data/units';
import { FULL_CARD, FULL_COMMAND } from '../data/talents';
import { memoryStore, PlayerStore } from '../state/PlayerStore';
import type { ArenaId } from '../data/arenas';

export const emotes = ['为了部落！','为了联盟！','精彩交锋！','小心桥头！','旗鼓相当！','承让！'];
export interface Match {
  players: [PvpArmy,PvpArmy];
  instructor?: boolean;
  seed: number;
  rule: 'fair'|'free';
  arenaId: ArenaId;
  banners: boolean;
  sigils: boolean;
}
export interface Command {
  tick: number;
  side: Side;
  kind: 'deploy'|'banner'|'arrow'|'emote'|'surrender'|'timeout';
  id?: number;
  slot?: number;
  lane?: number;
  x?: number;
  z?: number;
}
export interface RecordData {
  match: Match;
  log: Command[];
  tick: number;
  hash: string;
}
export function army(a:PvpArmy, fair:boolean):PvpArmy {
  const valid=(n:number,max:number,min=0)=>Number.isInteger(n)&&n>=min&&n<=max;
  const list=(l:number[],max:number,min=0)=>Array.isArray(l)&&l.length===8&&l.every(n=>valid(n,max,min));
  if(!a || !['horde','alliance'].includes(a.faction) || !list(a.deck,999,1) ||
    new Set(a.deck).size!==8 || a.deck.some(id=>!ROSTER[a.faction].some(u=>u.id===id)) ||
    (!fair && (!list(a.levels,15,1)|| !list(a.masks,FULL_CARD)|| !valid(a.command,FULL_COMMAND))))
    throw Error('请检查八张上阵卡和阵营');
  const name=Array.from(String(a.name||'').replace(/[^\p{L}\p{N} _-]/gu,'').trim()).slice(0,10).join('')||'远征者';
  return {name, faction:a.faction, deck:[...a.deck], levels:fair?Array(8).fill(9):a.levels.slice(),
    masks:fair?Array(8).fill(FULL_CARD):a.masks.slice(), command:fair?FULL_COMMAND:a.command};
}

export function matchStore(a:PvpArmy) {
  const store=new PlayerStore(()=>'2000-01-01',memoryStore(),true);
  store.data.faction=a.faction;
  store.army.command=a.command;
  store.army.deck=a.deck.slice();
  a.deck.forEach((id,i)=>Object.assign(store.army.cards[id],{owned:true,level:a.levels[i],mask:a.masks[i]}));
  return store;
}

// A frame number counts completed steps. Orders tagged N run between steps N and N+1,
// in socket order. Only accepted orders enter the journal; clients never predict a hit.
export class Lockstep {
  readonly sim:CombatSim;
  readonly log:Command[]=[];
  tick=0;
  constructor(readonly match:Match) {
    this.sim=new CombatSim(matchStore(match.players[0]),{pvp:match,mode:'practice',stage:1,ai:false,
      seed:match.seed,arenaId:match.arenaId,banners:match.banners,sigils:match.sigils});
  }
  advance(to:number) {
    while(this.tick<to&&!this.sim.result){this.sim.tick(1/60); this.tick++;}
    return this.tick===to;
  }
  apply(c:Command) {
    const s=this.sim;
    if(c.tick!==this.tick || s.result) return false;
    switch(c.kind) {
      case 'deploy':
        if(s.queues[c.side][c.slot!]!==c.id || !s.deploy(c.slot!,c.x!,c.z!,c.side))return false;
        break;
      case 'banner': if(!s.useBanner(c.side,c.lane!))return false;break;
      case 'arrow': if(!s.fireSkyArrow(c.side))return false;break;
      case 'emote': if(!Number.isInteger(c.id)||!emotes[c.id!])return false;break;
      case 'surrender': case 'timeout': s.settle(c.side===1,c.kind==='timeout'?'断线超时':'认输');break;
      default:return false;
    }
    this.log.push(c);
    return true;
  }
  hash() {
    const s=this.sim;
    let h=2166136261;
    const add=(n:number)=>{h=Math.imul(h^n,16777619)};
    add(this.tick);
    for(const i of [0,1] as const) {
      add(Math.round(s.elixir[i]*1e6));add(s.crowns[i]);add(+s.usedArrow[i]);add(+s.emergencyFor(i));
      for(const id of s.queues[i])add(id);
      add(Math.round(s.banners[i].ready*60));add(s.sigils?.counts[i]??0);
    }
    for(const a of s.towers) add(Math.round(a.hp*1000));
    for(const a of s.units) {
      add(a.side);add(a.unit?.id??0);add(Math.round(a.hp*1000));
      add(Math.round(a.x*1e5));add(Math.round(a.z*1e5));add(Math.round(a.skillCD*60));
    }
    add(s.result? (s.result.victory?1:2):0);
    return (h>>>0).toString(36);
  }
  record():RecordData{return {match:this.match,log:this.log,tick:this.tick,hash:this.hash()}}
  static restore(r:RecordData) {
    const m=new Lockstep(r.match);
    for(const c of r.log)if(!m.advance(c.tick)||!m.apply(c))throw Error('指令流不一致');
    if(!m.advance(r.tick)||m.hash()!==r.hash)throw Error('战报校验不一致');
    return m;
  }
}
