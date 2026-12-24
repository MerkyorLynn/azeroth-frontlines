import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {momentumContract,momentumFixture} from './v56-contract.mjs';

const out = join(process.env.AF_QA_OUT || 'artifacts/qa','v56');
mkdirSync(out,{recursive:true});
const game = await momentumFixture();
momentumContract(game);
writeFileSync(join(out,'attempts.json'),JSON.stringify(game.attemptRows(),null,2));
console.log('PASS V56 momentum contract');

const mutants = [
  {id:'M1',file:'BattleView.ts',from:' && store.army.stage === r.stageNumber + 1',to:'',
    expected:'M1 replay at frontier 9'},
  {id:'M2',file:'EarlyDrop.ts',from:'sim.stage > 3 ||',to:'',expected:'M2 stage 4 and later'},
  {id:'M3',file:'EarlyDrop.ts',from:'const lane = Math.sign(',to:'const lane = -Math.sign(',expected:'M3 same lane'},
];
for (const m of mutants) {
  let edits = 0;
  const mutant = await momentumFixture([{name:'v56-'+m.id,setup(api) {
    api.onLoad({filter:/\/ui\/(BattleView|EarlyDrop)\.ts$/},({path})=>{
      if (!path.endsWith('/'+m.file)) return;
      const source = readFileSync(path,'utf8');
      assert.equal(source.split(m.from).length,2,m.id+' must match exactly once');
      edits++;
      return {contents:source.replace(m.from,m.to),loader:'ts'};
    });
  }}]);
  assert.equal(edits,1);
  assert.throws(()=>momentumContract(mutant),
    e=>e.code==='ERR_ASSERTION' && e.message.startsWith(m.expected),
    m.id+' survived or missed the intended assertion');
  m.status = 'KILLED';
  console.log(m.status,m.expected);
}
writeFileSync(join(out,'mutations.json'),JSON.stringify(mutants,null,2));
