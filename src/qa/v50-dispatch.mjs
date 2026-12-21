import assert from 'node:assert/strict';
import { dailyContract, switchContract, legacyContract } from './dispatch-contract.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

dailyContract();
switchContract();
legacyContract();
const killed = [];
function check(id, contract, mutate) {
  assert.throws(() => contract(mutate), e => {
    if (e.code !== 'ERR_ASSERTION' || !e.message.startsWith(id+' ')) return false;
    const record = { id, result:'KILLED', reason:e.message.split('\n')[0] };
    console.log(id, record.result, record.reason);
    killed.push(record);
    return true;
  }, id+' survived');
}
check('M1', dailyContract, s => {
  s.shouldAutoDispatch = () => s.introduced && s.data.factionChosen && s.data.dispatchSeenDate !== s.bountyDate();
});
check('M2', dailyContract, s => { s.markDispatchSeen = () => {}; });
check('M3', switchContract, s => {
  const leap = s.switchAndLeap.bind(s);
  let granted = false;
  s.switchAndLeap = () => {
    const result = leap();
    if (granted) s.army.cards[s.deck[0]].shards += 15;
    granted ||= !!result;
    return result;
  };
});
const out = join(process.env.AF_QA_OUT || 'artifacts/qa','v50');
mkdirSync(out,{recursive:true});
writeFileSync(join(out,'mutations.json'),JSON.stringify(killed,null,2));
