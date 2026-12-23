import assert from 'node:assert/strict';
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {releaseContract, releaseFixture, source} from './v53-contract.mjs';

const out = join(process.env.AF_QA_OUT || 'artifacts/qa', 'v53');
mkdirSync(out, {recursive:true});
await releaseContract(await releaseFixture());
console.log('PASS V53 release contract');

const mutations = [];
for (const [id, original, replacement, expected] of [
  ['M1', 'time - lastCheckedAt < minIntervalMs', 'false', 'M1 premature wake'],
  ['M2', '!isIdle()', 'false', 'M2 battle'],
  ['M3', 'current !== latest', 'current === latest', 'M3 same hash'],
]) {
  assert.equal(source.split(original).length, 2, id + ' mutation target');
  const mutant = await releaseFixture(source.replace(original, replacement));
  await assert.rejects(releaseContract(mutant), error => {
    assert.equal(error.code, 'ERR_ASSERTION');
    assert(error.message.startsWith(expected), error.message);
    mutations.push({id, original, replacement, status:'KILLED', assertion:expected,
      actual:error.actual, expected:error.expected});
    return true;
  }, id + ' survived');
  console.log(id, 'KILLED', expected);
}
writeFileSync(join(out,'mutations.json'), JSON.stringify(mutations,null,2));
