import assert from 'node:assert/strict';
import { game, player } from './v49-fixture.mjs';

export function dailyContract(mutate = () => {}) {
  let day = '2026-12-21';
  const s = player('horde', () => day);
  mutate(s);
  assert.equal(s.data.loginDays, 1);
  assert.equal(s.shouldAutoDispatch(), false, 'M1 first-day interruption');
  day = '2026-12-22';
  s.daily();
  assert.equal(s.data.loginDays, 2);
  s.data.firstStep = 'paused';
  assert.equal(s.shouldAutoDispatch(), false);
  s.data.firstStep = 'done';
  s.data.factionChosen = false;
  assert.equal(s.shouldAutoDispatch(), false);
  s.data.factionChosen = true;
  assert.equal(s.shouldAutoDispatch(), true);
  s.markDispatchSeen();
  assert.equal(s.shouldAutoDispatch(), false, 'M2 same-day repeat');
  s.refresh();
  assert.equal(s.data.dispatchSeenDate, day);
  assert.equal(s.shouldAutoDispatch(), false);
  const before = structuredClone(s.data);
  s.markDispatchSeen();
  assert.deepEqual(s.data, before);
  day = '2026-12-23';
  assert.equal(s.shouldAutoDispatch(), true);
}

export function switchContract(mutate = () => {}) {
  for (const faction of ['horde','alliance']) for (const all of [true,false]) {
    for (const [stage, start, target] of [[6,1,5],[12,4,5],[13,1,9],[15,4,9],[5,1,0],[13,5,0]]) {
      const s = player(faction, '2026-12-21', all);
      const other = faction === 'horde' ? 'alliance' : 'horde';
      s.army.stage = stage;
      s.data[other].stage = start;
      s.save();
      const main = structuredClone(s.army);
      const save = s.save.bind(s), writes = [];
      s.save = () => { save(); writes.push(structuredClone(s.data)); };
      mutate(s);
      assert.equal(s.canSwitchAndLeap, !!target);
      assert.equal(!!s.switchAndLeap(), !!target);
      assert.equal(s.faction, target ? other : faction);
      assert.equal(s.data[other].stage, target || start);
      assert.deepEqual(s.data[faction], main);
      if (target) {
        assert(s.army.starterBondGranted);
        const b = game.choices(s)[0];
        for (const id of [...b.ids,b.bonus[0]]) assert.equal(s.army.cards[id].shards, 15);
        assert(s.deck.length === 8 && s.deck.every(id => s.army.cards[id].owned));
      }
      const after = structuredClone(s.data);
      assert.deepEqual(writes, target ? [after] : []);
      s.switchAndLeap();
      assert.deepEqual(s.data, after, 'M3 duplicate grant or main army regression');
      s.refresh();
      assert.deepEqual(s.data, after);
      assert.equal(s.switchAndLeap(), '');
      assert.deepEqual(s.data, after);
      assert.equal(writes.length, Number(!!target));
    }
  }
}

export function legacyContract() {
  const old = player();
  old.data.championsCleared = 39;
  old.data.talentPoints = 125;
  old.data.alliance.stage = 14;
  const storage = game.memoryStore();
  const raw = JSON.parse(JSON.stringify(old.data));
  delete raw.dispatchSeenDate;
  storage.set('azeroth.frontlines.v4', JSON.stringify(raw));
  const s = new game.PlayerStore(old.today, storage, true);
  assert.deepEqual(s.data, old.data);
  s.save();
  s.refresh();
  assert.deepEqual(s.data, old.data);
  assert.equal(s.data.dispatchSeenDate, '');
}
