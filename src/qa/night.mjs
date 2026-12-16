import assert from 'node:assert/strict';
import { build } from 'esbuild';
const code = (
  await build({
    stdin: {
      contents: `
  export {CombatSim} from './src/engine/CombatSim';
  export {PlayerStore,KEY,memoryStore} from './src/state/PlayerStore';
  export {UNITS,RAID_BOSSES,FIRST_BATTLE_DECK} from './src/data/units';
  export {verifyPowerCeiling,combatStats,FULL_CARD,FULL_COMMAND} from './src/data/talents';
  export {MAX_LEVEL,shardCost} from './src/data/economy';
`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
  })
).outputFiles[0].text;
const {
  CombatSim,
  PlayerStore,
  KEY,
  memoryStore,
  UNITS,
  RAID_BOSSES,
  FIRST_BATTLE_DECK,
  MAX_LEVEL,
  combatStats,
  verifyPowerCeiling,
  FULL_CARD,
  FULL_COMMAND,
  shardCost,
} = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const day = () => '2026-12-13',
  create = (storage = memoryStore(), all = true) => new PlayerStore(day, storage, all);
assert.equal(MAX_LEVEL, 15);
assert.equal(
  Array.from({ length: 14 }, (_, i) => shardCost(i + 1, 5)).reduce((x, y) => x + y),
  45,
);
for (let level = 1; level <= 30; level++) {
  const storage = memoryStore(),
    original = { owned: true, level, shards: 47, mask: 255 };
  storage.set(
    KEY,
    JSON.stringify({ horde: { cards: { 136: original, 144: original } }, alliance: { cards: { 244: original } } }),
  );
  const s = create(storage);
  assert.equal(s.level(136), Math.round(1 + ((level - 1) * 14) / 29));
  assert.ok(s.stats(136).levelMult + 1e-12 >= 1 + (level - 1) * 0.012);
  assert.equal(s.army.cards[136].shards, 47);
  s.save();
  const t = create(storage);
  assert.equal(t.data.levelScale, 15);
  assert.deepEqual(t.stats(136), s.stats(136));
  assert.equal(t.level(144), s.level(136));
  assert.equal(t.mask(144), 255);
}
for (const faction of ['horde', 'alliance']) {
  const storage = memoryStore(),
    s = create(storage);
  s.beginGuide(faction);
  s.acceptCommander();
  s.autoDeck();
  const deck = s.deck,
    red = s.commander.id;
  const trio = faction==='horde' ? [134,135,143] : [245,240,226];
  assert.deepEqual([deck[2],deck[4],deck[6]],trio);
  assert.equal(deck[3],red);
  assert.deepEqual(deck.slice(0,2).map(i=>UNITS[i].elixirCost),[2,2]);
  assert(deck.reduce((n,id)=>n+UNITS[id].elixirCost,0)<=3.85*8);
  const g = new CombatSim(s, { stage: 1, ai: false });
  assert(g.deploy(0, 4.2, 3));
  assert.equal(g.queue[0], trio[1]);
  s.army.cards[144].shards = 45;
  const changes = s.forge([...deck, 144]);
  assert.equal(changes.length, 5);
  assert.equal(changes.filter(x=>x.to===15 && x.cost===45).length,2);
  assert(changes.every(x=>x.hp>0 && x.atk>0));
  assert.deepEqual(s.forge(deck), []);
  assert.equal(s.level(red), 15);
  assert.equal(combatStats(UNITS[red], 15).levelMult, 1.348);
  for (const faction of ['alliance', 'horde']) {
    const c = create(storage).data[faction].cards[144];
    assert.equal(c.level, 15);
    assert.equal(c.shards, 0);
  }
  const locked = create(undefined, false);
  locked.beginGuide(faction);
  locked.acceptCommander();
  locked.autoDeck();
  assert(locked.deck.includes(red) && !locked.deck.includes(144) && !locked.deck.includes(145));
  locked.army.cards[145].owned = true;
  locked.autoDeck();
  assert.equal(locked.deck[4],trio[1]);
}
assert(verifyPowerCeiling().pass);
console.log('PASS migration 1..30, full/locked, dual draw, atomic upgrades, neutral persistence, power ceiling');
let tested = 0,
  paid = 0,
  max = 0,
  rescues = 0;
const stats = {};
for (const faction of ['horde', 'alliance'])
  for (const [i, bossId] of RAID_BOSSES[faction].entries())
    for (const [mode, stage] of [
      ['campaign', 5 * (i + 1)],
      ['boss_raid', 20],
      ['boss_raid', 21],
    ])
      for (const hz of [30, 60, 120])
        for (let seed = 0; seed < 12; seed++) {
          const s = create();
          s.switchFaction(faction);
          s.army.deck = (
            seed % 2
              ? FIRST_BATTLE_DECK[faction]
              : faction === 'horde'
                ? [107, 111, 136, 110, 119, 102, 101, 150]
                : [208, 214, 244, 215, 220, 202, 201, 246]
          ).slice();
          const full = seed >= 6;
          if (full) {
            s.army.command = FULL_COMMAND;
            for (const id of s.deck) {
              s.army.cards[id].mask = FULL_CARD;
              s.army.cards[id].level = MAX_LEVEL;
            }
          }
          s.save(); // Inventory debits refresh the deck from storage.
          const g = new CombatSim(s, { mode, stage, seed, ...(mode === 'boss_raid' ? { bossId } : {}) });
          assert.equal(g.bossId, bossId);
          assert(g.advanced);assert.equal(g.enemy.counter,mode==='boss_raid'||stage>=9);
          const deploy = g.deploy.bind(g);
          let receipts = 0,
            first = false,
            saves = 0;
          g.onMetric = (kind, id, side) => {
            if (kind === 'boss_spawn') {
              assert.equal(id, bossId);
              assert.equal(side, 1);
              receipts++;
            }
          };
          g.deploy = (slot, x, z, side = 0) => {
            const id = g.queues[side][slot],
              cost = UNITS[id].elixirCost,
              own = g.elixir[side],
              spent = g.spent[side],
              count = g.units.length;
            const ok = deploy(slot, x, z, side);
            if (ok && side) {
              assert.equal(g.elixir[side], own - cost);
              assert.equal(g.spent[side], spent + cost);
              assert(own >= cost);
              if (!first && id === bossId) {
                assert(g.units[count].boss && !g.units[count].reinforcement);
                first = true;
                paid++;
              }
              if (!first && g.elapsed >= 18) {
                assert(cost <= 3);
                assert(++saves <= 1);
              }
            }
            return ok;
          };
          let play = 0;
          for (let tick = 0; !g.result && tick < 181 * hz; tick++) {
            if (tick === 5 * hz && seed % 3 === 0) assert(g.fireSkyArrow(0));
            if (tick % Math.round(0.4 * hz) === 0) {
              const hand = g.queue.slice(0, 4);
              const k = [0, 1, 2, 3]
                .map((n) => (n + seed + play) % 4)
                .find((j) => UNITS[hand[j]].elixirCost <= g.energy);
              if (k !== undefined && g.deploy(k, seed % 3 === 1 ? 4.2 : -4.2, 2.4 + (play % 4) * 0.42)) play++;
            }
            g.tick(1 / hz);
          }
          const label = [mode, stage, bossId, hz, seed, g.elapsed].join('/');
          assert.ok(g.result, label);
          assert.ok(first, label);
          assert.equal(receipts, 1, label);
          max = Math.max(max, g.bossSpawnAt);
          rescues += saves;
          tested++;
          if (full && mode === 'campaign' && stage >= 25) {
            const item = (stats[bossId] ??= { wins: 0, plays: 0, seconds: 0 });
            item.plays++;
            item.wins += +g.result.victory;
            item.seconds += Math.round(g.elapsed);
          }
        }
console.log('PASS real debits', { tested, paid, latest: max, rescues, full: stats });

// Exercise one genuine emergency purchase, then disallow a second one.
// At exactly 18 s a 2-cost rescue still leaves 15 s to earn the 6-cost commander.
for (const f of ['alliance','horde']) {
  const s=create();s.switchFaction(f);
  const g=new CombatSim(s,{mode:'campaign',stage:5,seed:19});
  g.queues[1]=f==='alliance'?[101,103,136,104,110,108,114,122]:[201,204,244,206,215,207,203,247];
  const tower=g.towers[3];
  tower.hp=tower.maxHp*.24;
  const invader=g.spawn(0,s.deck[0],tower.x,tower.z+1);
  g.elapsed=18;g.elixir[1]=2;
  assert(g.reserveBoss([invader]));
  assert(g.bossRescueUsed);
  assert.equal(g.spent[1],2);
  g.elixir[1]=2;
  assert(g.reserveBoss([invader]));
  assert.equal(g.spent[1],2);
  g.elixir[1]=UNITS[g.bossId].elixirCost;
  g.nextAI=19;
  g.think();
  assert.equal(g.bossSpawnAt,18);
  assert.equal(g.elixir[1],0);
}
console.log('PASS emergency purchase cap, immediate funded deployment');
for (const kind of ['talent','shards']) {
  const cost = kind === 'talent' ? 60 : 75;
  for (const balance of [0, cost-1, cost, cost*5-1, cost*5, cost*23+1]) {
    for (const qty of [0, -1, 1.2, Infinity, NaN, 1, 5, Math.floor(balance/cost), Number.MAX_SAFE_INTEGER]) {
      const storage = memoryStore(), s = create(storage);
      s.data.arenaPoints = balance;
      const prev = s.data.talentPoints, neutral = s.army.cards[144].shards;
      const ok = Number.isSafeInteger(qty) && qty>0 && qty*cost<=balance;
      assert.equal(s.redeem(kind,kind==='talent'?0:144,qty),ok);
      const paid = ok ? qty : 0;
      assert.equal(s.data.arenaPoints,balance-paid*cost);
      assert.equal(s.data.talentPoints,prev+(kind==='talent'?paid*6:0));
      for (const side of ['horde','alliance']) {
        assert.equal(s.data[side].cards[144].shards,neutral+(kind==='shards'?paid*15:0));
        if (ok) assert.equal(create(storage).data[side].cards[144].shards,s.data[side].cards[144].shards);
      }
    }
  }
}
const lockedStore=create(memoryStore(),false);
lockedStore.data.arenaPoints=10000;
assert.equal(lockedStore.redeem('card',136,5),false);
assert.equal(lockedStore.data.arenaPoints,10000);
console.log('PASS bulk balances, invalid quantities, neutral cards and reload');
