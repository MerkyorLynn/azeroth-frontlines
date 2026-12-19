import { build } from 'esbuild';

const bundle = await build({
  stdin: { contents: `
    export { PlayerStore, memoryStore } from './src/state/PlayerStore';
    export { Lockstep, army } from './src/engine/PvpMatch';
    export { ARENAS } from './src/data/arenas';
    export { SoloCombatSim as CombatSim } from './src/engine/CombatSim';
    export { cardMask, commandMask, playerTalents, alliedStronghold, healthy } from './src/data/rivals';
    export { strongholdStats, FULL_CARD, FULL_COMMAND } from './src/data/talents';
    export { matchRewards } from './src/data/economy';
    export { choices, starterDeck, deckPlans } from './src/state/DeckPlanner';
    export { applyBond, undoBond } from './src/ui/BondLineup';
    export { formation } from './src/data/bonds';
    export { UNITS, FIRST_BATTLE_DECK } from './src/data/units';
  `, resolveDir: process.cwd() },
  bundle: true, write: false, platform: 'node', format: 'esm',
});
export const game = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
export function player(faction = 'alliance', taught = true, date = '2026-12-16') {
  const store = new game.PlayerStore(() => date, game.memoryStore(), true);
  store.switchFaction(faction);
  store.army.deck = [...game.FIRST_BATTLE_DECK[faction]];
  store.data.arrowTaught = taught;
  return store;
}
