import { names, type BattleOptions } from '../engine/CombatSim';
import { findArena } from '../data/arenas';
import type { BattleMode } from '../types';
import type { PlayerStore } from '../state/PlayerStore';

export const playable = (mode: string): mode is BattleMode =>
  Object.prototype.hasOwnProperty.call(names, mode);

// Compute the route once. Mutating the save stays in the app's boot sequence.
export function launchRoute(store: PlayerStore, search = location.search) {
  const params = new URLSearchParams(search);
  const mode = params.get('mode') ?? 'campaign';
  const battle: BattleOptions | undefined = params.get('autostart') === '1' && playable(mode)
    ? {
        mode,
        stage: Number(params.get('stage') || 1),
        arenaId: params.has('arena') ? findArena(params.get('arena')!).id : undefined,
      }
    : undefined;
  const direct = battle || params.has('faction') || params.has('motion');
  return {
    rapid: store.unlockAll && params.get('pace') === 'quick',
    inHall: !direct && (store.data.firstStep === 'choose' || (params.get('hall') === '1' && store.canSwitch)),
    faction: params.get('faction'),
    showcase: params.get('showcase'),
    motion: params.get('motion'),
    battle,
  };
}

export function clearHallLink() {
  const url = new URL(location.href);
  if (url.searchParams.get('hall') !== '1') return;
  url.searchParams.delete('hall');
  history.replaceState(null, '', url);
}
