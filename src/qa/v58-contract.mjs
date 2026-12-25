import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const ids = [136, 244, 144, 145, 151, 251];
const saveKey = 'azeroth.frontlines.v4';
export const pupils = {
  3136: [[494, 286], [588, 265]], 3244: [[583, 255], [663, 284]],
  3144: [[609, 258], [685, 272]], 3151: [[397, 333], [499, 343]],
  3251: [[577, 311], [662, 298]],
};

function dimensions(file) {
  const bytes = readFileSync(file);
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.readUInt32LE(4) + 8, bytes.length);
  assert.equal(bytes.toString('ascii', 8, 16), 'WEBPVP8 ');
  assert.equal(bytes.readUIntLE(23, 3), 0x2a019d);
  return [bytes.readUInt16LE(26) & 16383, bytes.readUInt16LE(28) & 16383];
}

// Run the real fresh-player render branch without mounting a browser or sound.
function landing(source) {
  const render = source.slice(source.indexOf('function render('), source.indexOf('function leaveBattle('));
  assert(render.includes('hall(store)'));
  return `
    import { PlayerStore, memoryStore } from './state/PlayerStore';
    import { hall } from './ui/Expedition';
    import { winterGift } from './ui/WinterVeil';
    export function fresh() {
      const store = new PlayerStore(() => '2026-12-25', memoryStore(), true);
      const data = store.data, inHall = true, calls = [];
      const root = { innerHTML: '', querySelector: () => null };
      const document = { documentElement: { dataset: {} } };
      const modal = (_, kind) => calls.push(kind);
      const queueMicrotask = () => {}, epochStyle = () => {}, stopArt = () => {};
      const sound = { playTrack() {} };
      ${render}
      render();
      return { calls, html: root.innerHTML, chosen: data.factionChosen };
    }`;
}

async function fixture(mutant) {
  let edits = 0;
  const { outputFiles } = await build({
    stdin: { resolveDir: process.cwd(), contents: `
      export * from './src/ui/Epoch';
      export { fresh } from './src/main';
    ` },
    bundle: true, write: false, platform: 'node', format: 'cjs', loader: { '.css': 'empty' },
    plugins: [{ name: 'winter', setup(api) {
      api.onLoad({ filter: /\/src\/(main|ui\/Epoch)\.ts$/ }, ({ path }) => {
        let source = readFileSync(path, 'utf8');
        if (mutant && path.endsWith('/' + mutant.file)) {
          assert.equal(source.split(mutant.from).length, 2, mutant.id + ' expected one mutation site');
          source = source.replace(mutant.from, mutant.to);
          edits++;
        }
        return { loader: 'ts', contents: path.endsWith('/main.ts') ? landing(source) : source };
      });
    } }],
  });
  assert.equal(edits, mutant ? 1 : 0);
  const load = new Function('module', 'localStorage', outputFiles[0].text + '\nreturn module.exports;');
  return storage => load({}, storage);
}

export async function winterContract(mutant) {
  const load = await fixture(mutant);
  const original = JSON.stringify({ origins: [136, 144], firstStep: 'done', introMatches: 9 });
  const values = new Map([[saveKey, original]]);
  const storage = { getItem: k => values.get(k) ?? null, setItem: (k,v) => values.set(k,v) };
  const w = load(storage);
  assert.equal(w.WINTER_KEY, 'azeroth.frontlines.winter.v1');
  assert.deepEqual(w.myths, ids);
  assert.equal(w.winterTitles[151], '星穹冬宴');
  assert.deepEqual(w.rig[3145].slice(4,7), [.84, .24, 0x7eff63]);
  assert.deepEqual(w.rig[3151].slice(4,7), [.574, .855, 0xffcf66]);
  assert.deepEqual(w.rig[3251].slice(4,7), [.164, .174, 0xffd272]);
  assert(!w.isWinterGiftSeen());
  const fresh = w.fresh();
  assert(!fresh.chosen && fresh.html.includes('choose-faction'));
  assert.deepEqual(fresh.calls, [], 'fresh landing opened a modal');
  assert(!fresh.html.includes('winter-gift'));
  assert.equal(values.size, 1);
  for (const id of ids) {
    const key = id + 3000;
    const rig = w.rig[key];
    assert(rig && w.rigFor(id, 'winter') === rig, key + ' missing winter rig');
    if (id === 145) assert.deepEqual(rig.slice(0,4), [0,0,0,0]);
    else {
      assert(rig.slice(0,4).every(n => n > 0 && n < 1), key + ' invalid eye UV');
      const left = rig[9]?.leftWidth ?? 1, right = rig[8] ?? 1;
      assert([left, right].every(n => n > 0 && n <= 1), key + ' eye width');
      if (key === 3251) assert(left < right, 'far eye must be narrower');
      for (const [i,[x,y]] of pupils[key].entries())
        assert(Math.hypot(rig[i*2]*1024-x, rig[i*2+1]*1536-y) <= 3, key + ' pupil drift');
    }
    const path = 'assets/winter/' + id;
    assert.deepEqual(dimensions('public/' + path + '.webp'), [1024, 1536]);
    assert.deepEqual(dimensions('public/' + path + '-card.webp'), [512, 768]);
    assert(w.hasWinter(id) && w.winterTitles[id]);
    assert(!w.isWinterEquipped(id));
    assert.equal(values.get(saveKey), original, 'v4 changed while reading equipment');
    const base = w.art(id, true, true);
    const present = w.painting(id, 'present');
    w.setWinterEquipped(id, true);
    assert(w.isWinterEquipped(id));
    assert.equal(w.art(id, true, true), './' + path + '-card.webp?v=59');
    assert.equal(w.art(id, false), './' + path + '.webp?v=59');
    assert.equal(w.painting(id, 'winter'), w.art(id, false));
    assert.equal(w.painting(id, 'present'), present);
    assert.equal(w.art(id, true, true, true), base);
    w.setWinterEquipped(id, false);
    assert(!w.isWinterEquipped(id));
    assert.equal(w.art(id, true, true), base);
  }
  assert(!w.hasWinter(152));
  w.setWinterEquipped(152, true);
  w.markWinterGiftSeen();
  w.toggleWinterSet();
  assert.deepEqual(JSON.parse(values.get(w.WINTER_KEY)), { seen: true, equipped: ids });
  const again = load(storage);
  assert(again.isWinterGiftSeen() && ids.every(again.isWinterEquipped));
  again.toggleWinterSet();
  assert(ids.every(id => !again.isWinterEquipped(id)));
  assert.equal(values.get(saveKey), original, 'winter change wrote to v4');
  assert.deepEqual([...values.keys()], [saveKey, w.WINTER_KEY]);
  for (const bad of [{ getItem: () => '{', setItem() {} }, {
    getItem() { throw Error('denied'); }, setItem() { throw Error('full'); },
  }]) {
    const offline = load(bad);
    assert(!offline.isWinterGiftSeen());
    offline.setWinterEquipped(136, true);
    assert(offline.isWinterEquipped(136));
  }
  const denied = new RegExp(['tap'.repeat(2), 'gg' + 'games'].join('|'), 'i');
  for (const file of ['CHANGELOG.md', 'package.json', 'package-lock.json', 'src/main.ts',
    ...['ArtRenderer','BattleCues','Epoch','Expedition','Gallery','Lineup','WinterVeil','common'].map(s => 'src/ui/' + s + '.ts'),
    'src/styles/winter.css','src/styles/gallery.css','src/qa/gallery.cjs','src/qa/invariants.mjs',
    'src/qa/v57-contract.mjs','src/qa/v57-ui.cjs','src/qa/blink-probe.cjs',
    'src/qa/v58-contract.mjs','src/qa/v58-winter.mjs','src/qa/v58-ui.cjs'])
    assert.doesNotMatch(readFileSync(file, 'utf8'), denied, file);
}
