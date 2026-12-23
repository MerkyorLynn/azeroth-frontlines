import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transform} from 'esbuild';

export const source = readFileSync(new URL('../platform/releaseCheck.ts', import.meta.url), 'utf8');
export async function releaseFixture(ts = source) {
  const {code} = await transform(ts, {loader:'ts', format:'esm'});
  return import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
}

const today = '2026-12-22', tomorrow = '2026-12-23', halfHour = 1_800_000;
const bootAsset = './assets/index-Old_1-A.js';
const entry = url => '<script type="module" crossorigin src="' + url + '"></script>';
const same = entry('/game/assets/index-Old_1-A.js?v=2');
const latest = entry('./assets/index-latest_b-7.js');

export async function releaseContract({extractEntryAsset, hasNewerRelease, createReleaseWatcher}) {
  assert.equal(extractEntryAsset(same), 'assets/index-Old_1-A.js');
  assert.equal(extractEntryAsset(bootAsset), 'assets/index-Old_1-A.js');
  assert.equal(hasNewerRelease(bootAsset, same), false, 'M3 same hash');
  assert.equal(hasNewerRelease(bootAsset, latest), true);
  const missing = ['', '/src/main.ts', '<script type="module">inline()</script>',
    'assets/index-.js', 'assets/index-x.css', 'assets/index-a.b.js', 'index-other.js'];
  for (const url of missing) {
    assert.equal(extractEntryAsset(url), '');
    assert.equal(hasNewerRelease(url, latest), false);
    assert.equal(hasNewerRelease(bootAsset, url), false);
  }

  let time = 123, idle = true, requests = 0, updates = 0, response = same;
  const opts = {
    bootAsset, bootDay:today, now:()=>time, isIdle:()=>idle, onUpdateReady:()=>updates++,
    fetcher:async url => { requests++; return response; },
  };
  const {maybeCheck} = createReleaseWatcher(opts);
  for (const url of missing) {
    await createReleaseWatcher({...opts, bootAsset:url}).maybeCheck(tomorrow, true);
  }
  assert.equal(requests, 0);
  for (const age of [0, 10, 500, halfHour-1]) {
    time = 123 + age;
    await maybeCheck(today);
    assert.equal(requests, 0, 'M1 premature wake');
  }
  time++;
  response = latest;
  idle = false;
  await maybeCheck(today);
  assert.deepEqual([requests,updates], [0,0], 'M2 battle');
  await maybeCheck(tomorrow, true);
  assert.deepEqual([requests,updates], [0,0], 'network queue');
  idle = true;
  const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    Object.defineProperty(globalThis, 'navigator', {configurable:true, value:{onLine:false}});
    assert.equal(await maybeCheck(today), false);
    assert.equal(requests, 0);
  } finally {
    if (before) Object.defineProperty(globalThis, 'navigator', before);
    else delete globalThis.navigator;
  }
  response = same;
  await maybeCheck(today);
  assert.deepEqual([requests,updates], [1,0]);
  await maybeCheck(today, true);
  assert.equal(requests, 1);
  response = latest;
  await maybeCheck(tomorrow, true);
  assert.deepEqual([requests,updates], [2,1]);
  time += halfHour;
  await maybeCheck(tomorrow);
  await maybeCheck('2026-12-24', true);
  assert.deepEqual([requests,updates], [2,1]);

  const urls = [];
  let finish;
  const retry = createReleaseWatcher({...opts, minIntervalMs:5, fetcher:url=>{
    urls.push(url);
    if (urls.length === 1) throw Error('unreachable');
    return new Promise(resolve=>{ finish=resolve; });
  }});
  time += 5;
  await retry.maybeCheck(today);
  await retry.maybeCheck(today);
  assert.deepEqual(urls, ['./']);
  time += 5;
  const pending = retry.maybeCheck(today);
  time += 5;
  const concurrent = retry.maybeCheck(tomorrow, true);
  assert.deepEqual(urls, ['./','./']);
  idle = false;
  finish(latest);
  await Promise.all([pending, concurrent]);
  assert.equal(updates, 1, 'response received during battle');
  idle = true;
  const next = retry.maybeCheck(tomorrow, true);
  finish(latest);
  await next;
  assert.equal(updates, 2);
}
