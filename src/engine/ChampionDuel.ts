import { Instructor } from './PvpInstructors';
import { army, Lockstep } from './PvpMatch';
import { CHAMPION_GHOSTS } from '../data/champions';
import type { PlayerStore } from '../state/PlayerStore';
import { ARENAS } from '../data/arenas';

// A private fair match. No socket commands, saved arrows or ladder receipts.
export function championDuel(store:PlayerStore,index:number) {
  const ghost=CHAMPION_GHOSTS[index];
  const fair={levels:[],masks:[],command:0};
  const game=new Lockstep({
    players:[army({...fair,name:'远征者',faction:store.faction,deck:store.deck},true),
      army({...fair,...ghost,deck:[...ghost.deck]},true)],
    seed:Date.now()>>>0,rule:'fair',arenaId:ARENAS[index].id,banners:false,sigils:false,
  });
  // The fair simulation owns an in-memory roster, separate from the save.
  game.sim.store.data.deployTaught=true;
  game.sim.store.data.arrowTaught=true;
  const driver=new Instructor(game);
  let lastEmote=-240;
  return {
    name:ghost.name,index,sim:game.sim,
    step() {
      const cmd=driver.next(lastEmote);
      if(cmd && game.apply(cmd) && cmd.kind==='emote') lastEmote=game.tick;
      game.advance(game.tick+1);
    },
  };
}
export type Challenge = ReturnType<typeof championDuel>;
export type ChallengeSelection = {index:number; create:(store:PlayerStore,index:number)=>Challenge};
