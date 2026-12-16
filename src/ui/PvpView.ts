import {Actor, CombatSim, other, type Side} from '../engine/CombatSim';
import {BridgeSigils} from '../engine/Sigils';
import type {Point} from '../engine/geometry';
import {matchStore} from '../engine/PvpMatch';

class ReflectedSeals extends BridgeSigils {
  override get pair():[NonNullable<BridgeSigils['pair']>[0],NonNullable<BridgeSigils['pair']>[1]] {
    const pair=super.pair;
    return pair && [pair[1],pair[0]];
  }
}

// Only the view is reversed. Never reorder any array used by collision resolution.
export class PvpView {
  readonly sim:CombatSim;
  private actors=new WeakMap<Actor,Actor>();
  constructor(private source:CombatSim,readonly side:Side){
    if(!side){this.sim=source;return}
    const p=source.opts.pvp!.players[1];
    const v:CombatSim=Object.create(source);
    Object.assign(v,{
      store:matchStore(p),deck:p.deck,command:p.command,units:[],
      factions:[source.factions[1],source.factions[0]],queues:[source.queues[1],source.queues[0]],
      towers:[4,3,5,1,0,2].map(i=>this.actor(source.towers[i])),
      keeps:source.keeps.map(a=>this.actor(a)).reverse(),
      banners:[{},{}],sigils:source.sigils?new ReflectedSeals():undefined,
      elixir:[0,0],crowns:[0,0],spent:[0,0],usedArrow:[false,false],
      emergencyFor:(side:Side)=>source.emergencyFor(other(side)),
      onFx:undefined,onRiverImpact:undefined,
    });
    this.sim=v;
    this.update();
    source.onFx=e=>{
      const text=e.kind==='flare'&&e.text
        ? e.text.startsWith('敌方援军')?e.text.replace('敌方援军 · ',''):'敌方援军 · '+e.text
        : e.text;
      v.onFx?.({...e,text,from:this.point(e.from),to:e.to&&this.point(e.to)});
    };
    source.onRiverImpact=(kind,a)=>v.onRiverImpact?.(kind,this.point(a));
  }
  private point(p:Point) {return p instanceof Actor?this.actor(p):{x:-p.x,z:-p.z}}
  private actor(a:Actor){
    let v=this.actors.get(a);
    if(!v){v=Object.create(a) as Actor;this.actors.set(a,v)}
    v.side=other(a.side);v.x=-a.x;v.z=-a.z;
    v.vx=-a.vx;v.vz=-a.vz;v.lane=-a.lane;v.crossing=-a.crossing;
    v.hitX=-a.hitX;v.hitZ=-a.hitZ;v.lungeX=-a.lungeX;v.lungeZ=-a.lungeZ;
    v.right=!a.right;
    return v;
  }
  update(){
    if(!this.side)return;
    const s=this.source,v=this.sim;
    v.units.length=s.units.length;
    for(let i=0;i<s.units.length;i++)v.units[i]=this.actor(s.units[i]);
    for(const i of [0,1] as const) {
      const j=other(i);
      v.elixir[i]=s.elixir[j];v.crowns[i]=s.crowns[j];v.usedArrow[i]=s.usedArrow[j];v.spent[i]=s.spent[j];
      Object.assign(v.banners[i],s.banners[j],{lane:-s.banners[j].lane});
      if(v.sigils&&s.sigils){
        v.sigils.round=s.sigils.round;
        v.sigils.counts[i]=s.sigils.counts[j];
        const c=s.sigils.claimed[j];
        v.sigils.claimed[i]=c===null?null:other(c);
      }
    }
  }
}
